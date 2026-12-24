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

mod crx;
mod package;
use package::*;
pub use package::{Manifest, read_manifest};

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
            "about" => url.as_str() == "about:blank",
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
                if crate::webview2::permissions(&core, false, None).is_err() { return; }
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
mod tests;
