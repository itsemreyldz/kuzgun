//! Browser extensions (Manifest V3): reading what they ask for, unpacking and
//! keeping KUZGUN's own copy of each one. Running them is the engine's job
//! (`webview2.rs`); nothing in this module executes extension code.
//!
//! An extension never gets near the vault: it runs in the page profile of the
//! browser engine, which has no IPC to the shell, and the shell's own UI lives
//! in a separate profile whenever extensions are on.

use crate::{panes, tools, AppState, CmdError, CmdResult};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::Arc,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
const MAX_ARCHIVE_BYTES: u64 = 50 * 1024 * 1024;
const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 100 * 1024 * 1024;
const MAX_FILES: usize = 5_000;
const MAX_DEPTH: usize = 20;
const MAX_LIST: usize = 100;
/// These reach outside the browser (programs on the PC, the debugger protocol).
const FORBIDDEN: [&str; 2] = ["nativeMessaging", "debugger"];

fn manifest_error(message: &str) -> CmdError {
    CmdError::new("ext_manifest", message)
}

fn archive_error(message: impl ToString) -> CmdError {
    CmdError::new("ext_archive", message.to_string())
}

fn too_large() -> CmdError {
    CmdError::new("ext_too_large", "the extension is too large")
}

fn io_error(e: std::io::Error) -> CmdError {
    CmdError::new("io", e.to_string())
}

// ───────────────────────────── manifest ─────────────────────────────

#[derive(Debug, Clone, PartialEq)]
pub struct Manifest {
    pub name: String,
    pub version: String,
    pub description: String,
    pub permissions: Vec<String>,
    /// Sites it can read and change: host permissions and content-script matches.
    pub hosts: Vec<String>,
    pub all_sites: bool,
    pub popup: Option<String>,
    pub options: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawManifest {
    manifest_version: u32,
    name: String,
    version: String,
    description: String,
    default_locale: String,
    permissions: Vec<serde_json::Value>,
    optional_permissions: Vec<serde_json::Value>,
    host_permissions: Vec<String>,
    optional_host_permissions: Vec<String>,
    content_scripts: Vec<RawContentScript>,
    action: RawAction,
    options_page: String,
    options_ui: RawOptions,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawContentScript {
    matches: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawAction {
    default_popup: String,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawOptions {
    page: String,
}

fn read_limited(path: &Path, limit: u64) -> Option<Vec<u8>> {
    let file = fs::File::open(path).ok()?;
    let mut out = Vec::new();
    file.take(limit + 1).read_to_end(&mut out).ok()?;
    (out.len() as u64 <= limit).then_some(out)
}

/// `__MSG_key__` looked up in the extension's own translations.
fn translate(dir: &Path, default_locale: &str, text: &str) -> String {
    let Some(key) = text.strip_prefix("__MSG_").and_then(|t| t.strip_suffix("__")) else { return text.to_string() };
    ["tr", default_locale, "en"]
        .iter()
        .filter(|l| !l.is_empty() && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
        .filter_map(|l| read_limited(&dir.join("_locales").join(l).join("messages.json"), MAX_MANIFEST_BYTES))
        .filter_map(|bytes| serde_json::from_slice::<serde_json::Map<String, serde_json::Value>>(&bytes).ok())
        .find_map(|messages| {
            messages
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case(key))
                .and_then(|(_, v)| v.get("message")?.as_str().map(str::to_string))
        })
        .unwrap_or_default()
}

/// A page inside the extension folder, or nothing.
fn page_in(dir: &Path, relative: &str) -> Option<String> {
    let path = relative.trim_start_matches('/');
    let file = path.split(['?', '#']).next()?;
    let inside = !file.is_empty() && !file.contains(['\\', ':']) && file.split('/').all(|part| part != ".." && !part.is_empty());
    (inside && dir.join(file).is_file()).then(|| path.to_string())
}

fn clip(text: &str, max: usize) -> String {
    text.trim().chars().take(max).collect()
}

fn covers_every_site(pattern: &str) -> bool {
    pattern == "<all_urls>" || pattern.split_once("://").is_some_and(|(_, rest)| rest == "*" || rest.starts_with("*/"))
}

pub fn read_manifest(dir: &Path) -> CmdResult<Manifest> {
    let bytes = read_limited(&dir.join("manifest.json"), MAX_MANIFEST_BYTES)
        .ok_or_else(|| manifest_error("manifest.json is missing or too large"))?;
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes);
    let raw: RawManifest = serde_json::from_slice(bytes).map_err(|_| manifest_error("manifest.json cannot be read"))?;
    if raw.manifest_version != 3 {
        return Err(CmdError::new("ext_version", "only Manifest V3 extensions are supported"));
    }
    let strings = |list: &[serde_json::Value]| -> Vec<String> {
        list.iter().filter_map(|v| v.as_str()).take(MAX_LIST).map(|s| clip(s, 200)).collect()
    };
    let permissions = strings(&raw.permissions);
    if permissions.iter().chain(&strings(&raw.optional_permissions)).any(|p| FORBIDDEN.contains(&p.as_str())) {
        return Err(CmdError::new("ext_forbidden", "the extension asks to reach outside the browser"));
    }
    let name = clip(&translate(dir, &raw.default_locale, &raw.name), 80);
    if name.is_empty() {
        return Err(manifest_error("the extension has no name"));
    }
    let parts: Vec<&str> = raw.version.split('.').collect();
    if parts.len() > 4 || !parts.iter().all(|p| !p.is_empty() && p.len() <= 9 && p.bytes().all(|b| b.is_ascii_digit())) {
        return Err(manifest_error("the version number is not valid"));
    }
    let hosts: BTreeSet<String> = raw
        .host_permissions
        .iter()
        .chain(&raw.optional_host_permissions)
        .chain(raw.content_scripts.iter().flat_map(|c| &c.matches))
        .take(MAX_LIST)
        .map(|h| clip(h, 200))
        .collect();
    let options = if raw.options_ui.page.is_empty() { &raw.options_page } else { &raw.options_ui.page };
    Ok(Manifest {
        name,
        description: clip(&translate(dir, &raw.default_locale, &raw.description), 300),
        popup: page_in(dir, &raw.action.default_popup),
        options: page_in(dir, options),
        version: raw.version,
        permissions,
        all_sites: hosts.iter().any(|h| covers_every_site(h)),
        hosts: hosts.into_iter().collect(),
    })
}

// ───────────────────────────── unpacking ─────────────────────────────

/// Running totals shared by folder copies and archive extraction.
#[derive(Default)]
struct Budget {
    files: usize,
    bytes: u64,
}

impl Budget {
    fn write(&mut self, source: &mut impl Read, target: &Path) -> CmdResult<()> {
        self.files += 1;
        if self.files > MAX_FILES {
            return Err(too_large());
        }
        let mut out = Vec::new();
        source.take(MAX_FILE_BYTES + 1).read_to_end(&mut out).map_err(archive_error)?;
        self.bytes += out.len() as u64;
        if out.len() as u64 > MAX_FILE_BYTES || self.bytes > MAX_TOTAL_BYTES {
            return Err(too_large());
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(io_error)?;
        }
        fs::write(target, out).map_err(io_error)
    }
}

fn copy_folder(from: &Path, to: &Path, budget: &mut Budget, depth: usize) -> CmdResult<()> {
    if depth > MAX_DEPTH {
        return Err(too_large());
    }
    fs::create_dir_all(to).map_err(io_error)?;
    for entry in fs::read_dir(from).map_err(io_error)? {
        let entry = entry.map_err(io_error)?;
        let kind = entry.file_type().map_err(io_error)?;
        let name = entry.file_name();
        // Version-control folders are not part of the extension.
        if name == ".git" {
            continue;
        }
        if kind.is_symlink() {
            return Err(archive_error("links are not allowed in an extension folder"));
        }
        if kind.is_dir() {
            copy_folder(&entry.path(), &to.join(&name), budget, depth + 1)?;
        } else {
            budget.write(&mut fs::File::open(entry.path()).map_err(io_error)?, &to.join(&name))?;
        }
    }
    Ok(())
}

/// Where the zip data of a `.zip` or `.crx` starts. CRX signatures are not checked.
fn zip_start(bytes: &[u8]) -> CmdResult<usize> {
    if !bytes.starts_with(b"Cr24") {
        return Ok(0);
    }
    let word = |at: usize| -> CmdResult<usize> {
        let four = bytes.get(at..at + 4).ok_or_else(|| archive_error("truncated CRX"))?;
        Ok(u32::from_le_bytes([four[0], four[1], four[2], four[3]]) as usize)
    };
    let start = match word(4)? {
        3 => 12usize.saturating_add(word(8)?),
        2 => 16usize.saturating_add(word(8)?).saturating_add(word(12)?),
        _ => return Err(archive_error("unknown CRX version")),
    };
    if start >= bytes.len() {
        return Err(archive_error("truncated CRX"));
    }
    Ok(start)
}

fn unpack(archive: &Path, to: &Path) -> CmdResult<()> {
    let size = fs::metadata(archive).map_err(archive_error)?.len();
    if size > MAX_ARCHIVE_BYTES {
        return Err(too_large());
    }
    let bytes = fs::read(archive).map_err(archive_error)?;
    let start = zip_start(&bytes)?;
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(&bytes[start..])).map_err(archive_error)?;
    if zip.len() > MAX_FILES {
        return Err(too_large());
    }
    let mut budget = Budget::default();
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(archive_error)?;
        let name = entry.name().map_err(archive_error)?.replace('\\', "/");
        let name = name.trim_end_matches('/');
        // Plain relative paths only: no climbing, no drives, no absolute names.
        let safe = !name.is_empty()
            && !name.contains(':')
            && name.split('/').all(|part| !part.is_empty() && part != "." && part != "..")
            && name.split('/').count() <= MAX_DEPTH;
        if !safe || entry.is_symlink() {
            return Err(archive_error("the archive contains an unsafe path"));
        }
        let target = name.split('/').fold(to.to_path_buf(), |path, part| path.join(part));
        if entry.is_dir() {
            fs::create_dir_all(target).map_err(io_error)?;
        } else {
            budget.write(&mut entry, &target)?;
        }
    }
    Ok(())
}

/// Archives often wrap everything in one folder; lift it.
fn flatten(dir: &Path) -> CmdResult<()> {
    if dir.join("manifest.json").is_file() {
        return Ok(());
    }
    let entries: Vec<PathBuf> = fs::read_dir(dir).map_err(io_error)?.flatten().map(|e| e.path()).collect();
    if let [only] = entries.as_slice() {
        if only.join("manifest.json").is_file() {
            let aside = dir.with_extension("inner");
            fs::rename(only, &aside).map_err(io_error)?;
            fs::remove_dir(dir).map_err(io_error)?;
            fs::rename(aside, dir).map_err(io_error)?;
        }
    }
    Ok(())
}

// ───────────────────────────── the installed set ─────────────────────────────

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExtensionInfo {
    /// KUZGUN's id (the folder name of our copy).
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub permissions: Vec<String>,
    pub hosts: Vec<String>,
    pub all_sites: bool,
    pub popup: Option<String>,
    pub options: Option<String>,
    pub enabled: bool,
    /// The engine's id (`chrome-extension://<id>/`), known once it has loaded.
    #[serde(default)]
    pub engine_id: Option<String>,
}

fn info(id: String, m: Manifest, enabled: bool) -> ExtensionInfo {
    ExtensionInfo {
        id,
        name: m.name,
        version: m.version,
        description: m.description,
        permissions: m.permissions,
        hosts: m.hosts,
        all_sites: m.all_sites,
        popup: m.popup,
        options: m.options,
        enabled,
        engine_id: None,
    }
}

/// What the engine should hold.
pub struct Wanted {
    pub id: String,
    pub path: PathBuf,
    pub enabled: bool,
    pub engine_id: Option<String>,
}

pub struct EngineSet {
    pub wanted: Vec<Wanted>,
    /// Engine ids of extensions the user removed.
    pub retired: Vec<String>,
}

/// What the engine did.
#[derive(Default)]
pub struct Synced {
    /// `(our id, engine id)` of every extension the engine holds.
    pub loaded: Vec<(String, String)>,
    pub removed: Vec<String>,
}

/// `<data dir>/extensions`: `registry.json`, `installed/<id>` and one staging slot.
pub struct Store {
    root: PathBuf,
    lock: Mutex<()>,
}

impl Store {
    pub fn new(data_dir: &Path) -> Self {
        Self { root: data_dir.join("extensions"), lock: Mutex::new(()) }
    }

    fn registry(&self) -> PathBuf {
        self.root.join("registry.json")
    }

    fn staging(&self) -> PathBuf {
        self.root.join("staging")
    }

    pub fn files(&self, id: &str) -> PathBuf {
        self.root.join("installed").join(id)
    }

    pub fn list(&self) -> Vec<ExtensionInfo> {
        read_limited(&self.registry(), MAX_MANIFEST_BYTES)
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    fn save(&self, list: &[ExtensionInfo]) -> CmdResult<()> {
        fs::create_dir_all(&self.root).map_err(io_error)?;
        let next = self.registry().with_extension("tmp");
        fs::write(&next, serde_json::to_vec_pretty(list).map_err(CmdError::internal)?).map_err(io_error)?;
        fs::rename(next, self.registry()).map_err(io_error)
    }

    /// Copy (or unpack) `source` aside and report what it asks for.
    pub fn stage(&self, source: &Path) -> CmdResult<ExtensionInfo> {
        let _guard = self.lock.lock();
        let _ = fs::remove_dir_all(self.staging());
        let id: String = {
            let mut bytes = [0u8; 8];
            getrandom::fill(&mut bytes).map_err(CmdError::internal)?;
            bytes.iter().map(|b| format!("{b:02x}")).collect()
        };
        let target = self.staging().join(&id);
        fs::create_dir_all(&target).map_err(io_error)?;
        let result = if source.is_dir() {
            copy_folder(source, &target, &mut Budget::default(), 0)
        } else {
            unpack(source, &target)
        }
        .and_then(|()| flatten(&target))
        .and_then(|()| read_manifest(&target));
        match result {
            Ok(manifest) => Ok(info(id, manifest, false)),
            Err(e) => {
                let _ = fs::remove_dir_all(self.staging());
                Err(e)
            }
        }
    }

    pub fn discard_staged(&self) {
        let _guard = self.lock.lock();
        let _ = fs::remove_dir_all(self.staging());
    }

    /// The user accepted the staged extension.
    pub fn install(&self, id: &str) -> CmdResult<ExtensionInfo> {
        let _guard = self.lock.lock();
        let staged = self.staging().join(checked_id(id)?);
        if !staged.is_dir() {
            return Err(CmdError::new("not_found", "nothing is waiting to be installed"));
        }
        let manifest = read_manifest(&staged)?;
        let target = self.files(id);
        fs::create_dir_all(self.root.join("installed")).map_err(io_error)?;
        fs::rename(&staged, &target).map_err(io_error)?;
        let entry = info(id.to_string(), manifest, true);
        let mut list = self.list();
        list.push(entry.clone());
        self.save(&list)?;
        Ok(entry)
    }

    fn change(&self, id: &str, f: impl FnOnce(&mut ExtensionInfo)) -> CmdResult<()> {
        let _guard = self.lock.lock();
        let mut list = self.list();
        let entry = list.iter_mut().find(|e| e.id == id).ok_or_else(|| CmdError::new("not_found", "no such extension"))?;
        f(entry);
        self.save(&list)
    }

    pub fn set_enabled(&self, id: &str, enabled: bool) -> CmdResult<()> {
        self.change(id, |e| e.enabled = enabled)
    }

    pub fn set_engine_id(&self, id: &str, engine_id: &str) {
        let _ = self.change(id, |e| e.engine_id = Some(engine_id.to_string()));
    }

    pub fn remove(&self, id: &str) -> CmdResult<()> {
        let _guard = self.lock.lock();
        let id = checked_id(id)?;
        let mut list = self.list();
        let before = list.len();
        list.retain(|e| e.id != id);
        if list.len() == before {
            return Err(CmdError::new("not_found", "no such extension"));
        }
        let engine_id = self.list().into_iter().find(|e| e.id == id).and_then(|e| e.engine_id);
        self.save(&list)?;
        if let Some(engine_id) = engine_id {
            // The engine keeps its own record until it is told, at the next page.
            let mut retired = self.retired();
            retired.push(engine_id);
            self.save_retired(&retired)?;
        }
        let _ = fs::remove_dir_all(self.files(id));
        Ok(())
    }

    fn retired(&self) -> Vec<String> {
        read_limited(&self.root.join("retired.json"), MAX_MANIFEST_BYTES)
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    fn save_retired(&self, ids: &[String]) -> CmdResult<()> {
        fs::write(self.root.join("retired.json"), serde_json::to_vec(ids).map_err(CmdError::internal)?).map_err(io_error)
    }

    pub fn engine_set(&self) -> EngineSet {
        EngineSet {
            wanted: self
                .list()
                .into_iter()
                .map(|e| Wanted { path: self.files(&e.id), id: e.id, enabled: e.enabled, engine_id: e.engine_id })
                .collect(),
            retired: self.retired(),
        }
    }

    pub fn engine_synced(&self, synced: &Synced) {
        for (id, engine_id) in &synced.loaded {
            self.set_engine_id(id, engine_id);
        }
        if !synced.removed.is_empty() {
            let _guard = self.lock.lock();
            let mut retired = self.retired();
            retired.retain(|id| !synced.removed.contains(id));
            let _ = self.save_retired(&retired);
        }
    }
}

// ───────────────────────────── commands ─────────────────────────────

const POPUP: &str = "ext-popup";
/// The UI opens these in a tab: links leaving an extension window.
const EVT_OPEN_URL: &str = "kuzgun://open-url";

#[derive(Serialize)]
pub struct Installed {
    /// Whether this run loads extensions (the switch takes effect on restart).
    running: bool,
    items: Vec<ExtensionInfo>,
}

fn installed(state: &AppState) -> Installed {
    Installed { running: state.extensions_on, items: state.extensions.list() }
}

/// Tell the engine now if a page is open; otherwise the next page does it.
fn apply_now(app: &AppHandle, state: &AppState) {
    #[cfg(windows)]
    if state.extensions_on {
        if let Some(wv) = panes::public_page(app, state) {
            let set = state.extensions.engine_set();
            let handle = app.clone();
            let _ = wv.with_webview(move |platform| {
                // SAFETY: `with_webview` runs on the thread that owns the controller.
                if let Ok(core) = unsafe { platform.controller().CoreWebView2() } {
                    crate::webview2::sync_extensions(&core, set, move |synced| {
                        handle.state::<AppState>().extensions.engine_synced(&synced);
                    });
                }
            });
        }
    }
    #[cfg(not(windows))]
    let _ = (app, state, panes::public_page);
}

#[tauri::command]
pub fn extensions_list(state: State<'_, AppState>) -> CmdResult<Installed> {
    state.with_vault(|_| Ok(()))?;
    Ok(installed(&state))
}

/// Pick a folder or archive and show what it asks for; nothing is installed yet.
#[tauri::command]
pub async fn extensions_pick(app: AppHandle, state: State<'_, AppState>, kind: String) -> CmdResult<Option<ExtensionInfo>> {
    state.with_vault(|_| Ok(()))?;
    if !cfg!(windows) {
        return Err(CmdError::new("unsupported", "extensions are only available on Windows"));
    }
    let source = match kind.as_str() {
        "folder" => tools::pick_folder(&app, core_vault::lang::tr("Paketlenmemiş eklenti klasörü")).await,
        _ => tools::pick_file(&app, core_vault::lang::tr("Eklenti arşivi"), &["zip", "crx"]).await,
    };
    source.map(|path| state.extensions.stage(&path)).transpose()
}

#[tauri::command]
pub async fn extensions_install(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Installed> {
    state.with_vault(|_| Ok(()))?;
    state.extensions.install(&id)?;
    apply_now(&app, &state);
    Ok(installed(&state))
}

#[tauri::command]
pub fn extensions_discard(state: State<'_, AppState>) {
    state.extensions.discard_staged();
}

#[tauri::command]
pub async fn extensions_set_enabled(app: AppHandle, state: State<'_, AppState>, id: String, enabled: bool) -> CmdResult<Installed> {
    state.with_vault(|_| Ok(()))?;
    state.extensions.set_enabled(&id, enabled)?;
    if !enabled {
        close_popup(&app);
    }
    apply_now(&app, &state);
    Ok(installed(&state))
}

#[tauri::command]
pub async fn extensions_remove(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Installed> {
    state.with_vault(|_| Ok(()))?;
    close_popup(&app);
    state.extensions.remove(&id)?;
    apply_now(&app, &state);
    Ok(installed(&state))
}

pub fn close_popup(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(POPUP) {
        let _ = window.close();
    }
}

/// Show an extension's popup or options page in its own small window. The window
/// belongs to the page profile and has no way to talk to the shell.
#[tauri::command]
pub async fn extensions_open(app: AppHandle, state: State<'_, AppState>, id: String, page: String) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    if !state.extensions_on {
        return Err(CmdError::new("ext_restart", "restart KUZGUN to load extensions"));
    }
    let missing = || CmdError::new("not_found", "the extension has no such page");
    let entry = state.extensions.list().into_iter().find(|e| e.id == id && e.enabled).ok_or_else(missing)?;
    let path = match page.as_str() {
        "popup" => entry.popup.clone(),
        "options" => entry.options.clone(),
        _ => None,
    }
    .ok_or_else(missing)?;
    close_popup(&app);

    // The only extension address the window may visit, known once the engine has loaded it.
    let origin: Arc<Mutex<Option<String>>> = Arc::default();
    let gate = origin.clone();
    let link = |app: &AppHandle| {
        let app = app.clone();
        move |url: &tauri::Url| {
            if matches!(url.scheme(), "http" | "https") {
                let _ = app.emit_to("main", EVT_OPEN_URL, url.to_string());
            }
        }
    };
    let (follow, popup_link) = (link(&app), link(&app));
    let blank = tauri::Url::parse("about:blank").map_err(CmdError::internal)?;
    let mut builder = WebviewWindowBuilder::new(&app, POPUP, WebviewUrl::External(blank))
        .title(format!("{} · {}", entry.name, core_vault::lang::tr("KUZGUN eklentisi")))
        .inner_size(400.0, 600.0)
        .center()
        .additional_browser_args(&state.browser_args)
        .browser_extensions_enabled(true)
        .on_navigation(move |url| match url.scheme() {
            "about" => true,
            "chrome-extension" => gate.lock().as_deref() == url.host_str(),
            _ => {
                follow(url);
                false
            }
        })
        .on_new_window(move |url, _| {
            popup_link(&url);
            tauri::webview::NewWindowResponse::Deny
        });
    if state.portable {
        builder = builder.data_directory(state.data_dir.join("webview"));
    }
    let window = builder.build().map_err(CmdError::internal)?;
    #[cfg(windows)]
    {
        let set = state.extensions.engine_set();
        let handle = app.clone();
        window
            .with_webview(move |platform| {
                // SAFETY: `with_webview` runs on the thread that owns the controller.
                let Ok(core) = (unsafe { platform.controller().CoreWebView2() }) else { return };
                let next = core.clone();
                crate::webview2::sync_extensions(&core, set, move |synced| {
                    handle.state::<AppState>().extensions.engine_synced(&synced);
                    if let Some((_, engine)) = synced.loaded.iter().find(|(ours, _)| *ours == id) {
                        *origin.lock() = Some(engine.clone());
                        let url = windows_core::HSTRING::from(format!("chrome-extension://{engine}/{path}"));
                        // SAFETY: still on the owning thread.
                        let _ = unsafe { next.Navigate(&url) };
                    }
                });
            })
            .map_err(CmdError::internal)?;
    }
    #[cfg(not(windows))]
    let _ = (window, path, origin, id);
    Ok(())
}

/// Ids become folder names, so only what [`Store::stage`] produces is accepted.
fn checked_id(id: &str) -> CmdResult<&str> {
    if id.len() == 16 && id.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(id)
    } else {
        Err(CmdError::new("invalid_input", "invalid extension id"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    const MANIFEST: &str = r#"{
        "manifest_version": 3, "name": "Not Defteri", "version": "1.2.0", "description": "d",
        "permissions": ["storage", "scripting"],
        "host_permissions": ["https://*.example.com/*"],
        "content_scripts": [{ "matches": ["<all_urls>"], "js": ["c.js"] }],
        "action": { "default_popup": "popup.html" },
        "options_ui": { "page": "../outside.html" }
    }"#;

    fn folder(manifest: &str) -> tempfile::TempDir {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("manifest.json"), manifest).unwrap();
        fs::write(d.path().join("popup.html"), "<p>hi</p>").unwrap();
        fs::write(d.path().join("c.js"), "1").unwrap();
        d
    }

    fn zip_of(path: &Path, entries: &[(&str, &[u8])], prefix: &[u8]) {
        let mut buffer = std::io::Cursor::new(Vec::new());
        let mut zip = zip::ZipWriter::new(&mut buffer);
        for (name, body) in entries {
            zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(body).unwrap();
        }
        zip.finish().unwrap();
        let mut bytes = prefix.to_vec();
        bytes.extend(buffer.into_inner());
        fs::write(path, bytes).unwrap();
    }

    fn code<T: std::fmt::Debug>(r: CmdResult<T>) -> &'static str {
        r.unwrap_err().code
    }

    #[test]
    fn the_manifest_says_what_the_extension_may_do() {
        let m = read_manifest(folder(MANIFEST).path()).unwrap();
        assert_eq!((m.name.as_str(), m.version.as_str()), ("Not Defteri", "1.2.0"));
        assert_eq!(m.permissions, ["storage", "scripting"]);
        assert_eq!(m.hosts, ["<all_urls>", "https://*.example.com/*"]);
        assert!(m.all_sites);
        assert_eq!(m.popup.as_deref(), Some("popup.html"));
        assert_eq!(m.options, None, "a page outside the folder is not a page");
        let narrow = r#"{"manifest_version":3,"name":"n","version":"1","host_permissions":["https://a.example/*"]}"#;
        assert!(!read_manifest(folder(narrow).path()).unwrap().all_sites);
        for wide in ["*://*/*", "https://*/*", "http://*/*"] {
            let m = format!(r#"{{"manifest_version":3,"name":"n","version":"1","host_permissions":["{wide}"]}}"#);
            assert!(read_manifest(folder(&m).path()).unwrap().all_sites, "{wide}");
        }
    }

    #[test]
    fn unsupported_or_dangerous_manifests_are_refused() {
        let check = |manifest: &str| code(read_manifest(folder(manifest).path()));
        assert_eq!(check(r#"{"manifest_version":2,"name":"n","version":"1"}"#), "ext_version");
        for permission in ["nativeMessaging", "debugger"] {
            let m = format!(r#"{{"manifest_version":3,"name":"n","version":"1","permissions":["{permission}"]}}"#);
            assert_eq!(check(&m), "ext_forbidden");
            let optional = format!(r#"{{"manifest_version":3,"name":"n","version":"1","optional_permissions":["{permission}"]}}"#);
            assert_eq!(check(&optional), "ext_forbidden");
        }
        for bad in ["{", r#"{"manifest_version":3,"version":"1"}"#, r#"{"manifest_version":3,"name":" ","version":"1"}"#, r#"{"manifest_version":3,"name":"n","version":"x"}"#] {
            assert_eq!(check(bad), "ext_manifest", "{bad}");
        }
        assert_eq!(code(read_manifest(tempfile::tempdir().unwrap().path())), "ext_manifest");
    }

    #[test]
    fn translated_names_are_looked_up() {
        let d = folder(r#"{"manifest_version":3,"name":"__MSG_appName__","version":"1","default_locale":"en"}"#);
        let put = |locale: &str, text: &str| {
            let dir = d.path().join("_locales").join(locale);
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join("messages.json"), format!(r#"{{"APPNAME":{{"message":"{text}"}}}}"#)).unwrap();
        };
        put("en", "Notes");
        assert_eq!(read_manifest(d.path()).unwrap().name, "Notes");
        put("tr", "Notlar");
        assert_eq!(read_manifest(d.path()).unwrap().name, "Notlar", "Turkish is preferred");
    }

    #[test]
    fn nothing_is_installed_until_confirmed_and_the_copy_is_our_own() {
        let data = tempfile::tempdir().unwrap();
        let store = Store::new(data.path());
        let source = folder(MANIFEST);
        let staged = store.stage(source.path()).unwrap();
        assert!(store.list().is_empty());
        let installed = store.install(&staged.id).unwrap();
        assert!(installed.enabled && installed.engine_id.is_none());
        fs::write(source.path().join("c.js"), "changed").unwrap();
        assert_eq!(fs::read_to_string(store.files(&staged.id).join("c.js")).unwrap(), "1");

        store.set_enabled(&staged.id, false).unwrap();
        store.set_engine_id(&staged.id, "abcdef");
        let again = Store::new(data.path()).list();
        assert_eq!((again.len(), again[0].enabled, again[0].engine_id.as_deref()), (1, false, Some("abcdef")));

        store.remove(&staged.id).unwrap();
        assert!(store.list().is_empty() && !store.files(&staged.id).exists());
        assert!(store.install(&staged.id).is_err(), "a staged copy is used once");
        for id in ["..", "a/b", "", "../registry.json"] {
            assert!(store.remove(id).is_err(), "{id}");
        }
    }

    #[test]
    fn removed_extensions_are_retired_until_the_engine_forgets_them() {
        let data = tempfile::tempdir().unwrap();
        let store = Store::new(data.path());
        let staged = store.stage(folder(MANIFEST).path()).unwrap();
        store.install(&staged.id).unwrap();
        store.engine_synced(&Synced { loaded: vec![(staged.id.clone(), "engine-1".into())], removed: vec![] });
        assert_eq!(store.engine_set().wanted[0].engine_id.as_deref(), Some("engine-1"));
        store.remove(&staged.id).unwrap();
        assert_eq!(store.engine_set().retired, ["engine-1"]);
        store.engine_synced(&Synced { loaded: vec![], removed: vec!["engine-1".into()] });
        assert!(store.engine_set().retired.is_empty());
    }

    #[test]
    fn archives_are_unpacked_including_crx_and_one_wrapping_folder() {
        let data = tempfile::tempdir().unwrap();
        let store = Store::new(data.path());
        let d = tempfile::tempdir().unwrap();
        let manifest = br#"{"manifest_version":3,"name":"Zipli","version":"1"}"#;
        let plain = d.path().join("a.zip");
        zip_of(&plain, &[("manifest.json", manifest), ("js/c.js", b"1")], b"");
        assert_eq!(store.stage(&plain).unwrap().name, "Zipli");
        // CRX3: "Cr24", version 3, header length, header, then the zip.
        let crx = d.path().join("b.crx");
        zip_of(&crx, &[("pkg/manifest.json", manifest), ("pkg/c.js", b"1")], b"Cr24\x03\x00\x00\x00\x04\x00\x00\x00HEAD");
        let staged = store.stage(&crx).unwrap();
        store.install(&staged.id).unwrap();
        assert!(store.files(&staged.id).join("c.js").exists());
        assert_eq!(code(store.stage(&d.path().join("missing.zip"))), "ext_archive");
        fs::write(d.path().join("junk.zip"), b"not a zip").unwrap();
        assert_eq!(code(store.stage(&d.path().join("junk.zip"))), "ext_archive");
    }

    #[test]
    fn archives_cannot_write_outside_or_fill_the_disk() {
        let data = tempfile::tempdir().unwrap();
        let store = Store::new(data.path());
        let d = tempfile::tempdir().unwrap();
        let manifest = br#"{"manifest_version":3,"name":"x","version":"1"}"#;
        for evil in ["../evil.txt", "a/../../evil.txt", "/abs.txt"] {
            let path = d.path().join("evil.zip");
            zip_of(&path, &[("manifest.json", manifest), (evil, b"x")], b"");
            assert_eq!(code(store.stage(&path)), "ext_archive", "{evil}");
        }
        assert!(!data.path().join("evil.txt").exists() && !data.path().join("extensions/evil.txt").exists());
        let big = d.path().join("big.zip");
        zip_of(&big, &[("manifest.json", manifest), ("big.bin", &vec![0u8; MAX_FILE_BYTES as usize + 1])], b"");
        assert_eq!(code(store.stage(&big)), "ext_too_large");
    }
}
