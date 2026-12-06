//! KUZGUN desktop shell (Tauri v2).
//!
//! Binds `core-vault` to the UI through `#[tauri::command]`s. Nothing here
//! talks to a server we operate: updates come from static, signed manifests.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use core_vault::{
    filter_cache::{load_persisted_filters, persist_filters},
    memory::SecureBytes,
    migrator::{Bookmark, DecoyKind, Settings, Theme, VaultData},
    shield::{ReloadReport, Request, ResourceType, ShieldEvent, Stats, Verdict},
    summarize::{fetch_summary, PageSummary},
    updater::{pubkey_from_b64, HttpFetcher, Updater, UpdaterConfig, CORE_UPDATE_PUBKEY_B64},
    Error as CoreError, Shield, Vault,
};
use parking_lot::Mutex;
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State, Url, WebviewWindowBuilder};
use tauri_plugin_updater::UpdaterExt;

mod panes;

#[cfg(feature = "e2e")]
mod e2e;

const FIRST_CHECK_DELAY: Duration = Duration::from_secs(20);
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);
const EVT_UPDATE_READY: &str = "kuzgun://update-ready";
const EVT_UPDATE_PROGRESS: &str = "kuzgun://update-progress";
const EVT_FILTERS_UPDATED: &str = "kuzgun://filters-updated";

// ───────────────────────────── errors ─────────────────────────────

/// Error shape the UI receives: a stable `code` plus a human message.
#[derive(Debug, Serialize)]
struct CmdError {
    code: &'static str,
    message: String,
}

type CmdResult<T> = Result<T, CmdError>;

impl CmdError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self { code, message: message.into() }
    }
    fn locked() -> Self {
        Self::new("locked", "vault is locked")
    }
    fn internal(message: impl ToString) -> Self {
        Self::new("internal", message.to_string())
    }
}

impl From<CoreError> for CmdError {
    fn from(e: CoreError) -> Self {
        Self::new(e.code(), e.to_string())
    }
}

// ───────────────────────────── state ─────────────────────────────

struct AppState {
    data_dir: PathBuf,
    portable: bool,
    vault: Mutex<Option<Vault>>,
    shield: Arc<Shield>,
    filter_serial: AtomicU64,
    pending_update: Mutex<Option<(tauri_plugin_updater::Update, Vec<u8>)>>,
    /// Native child webviews that host the websites (see `panes.rs`).
    panes: panes::Panes,
}

impl AppState {
    fn vault_dir(&self) -> PathBuf {
        self.data_dir.join("vault")
    }

    fn with_vault<T>(&self, f: impl FnOnce(&mut Vault) -> CmdResult<T>) -> CmdResult<T> {
        let mut guard = self.vault.lock();
        f(guard.as_mut().ok_or_else(CmdError::locked)?)
    }

    /// Auto-update preference mirrored outside the vault so the background
    /// updater can honour it while the vault is still locked.
    fn auto_update_enabled(&self) -> bool {
        !self.data_dir.join("auto_update.off").exists()
    }

    fn mirror_settings(&self, s: &Settings) {
        self.shield.set_enabled(s.shield_enabled);
        let marker = self.data_dir.join("auto_update.off");
        if s.auto_update {
            let _ = std::fs::remove_file(marker);
        } else {
            let _ = std::fs::write(marker, b"1");
        }
    }
}

#[derive(Serialize)]
struct VaultView {
    data: VaultData,
    generation: u64,
    recovered: bool,
    migrated_from: Option<u32>,
    key_locked: bool,
}

fn view(v: &Vault) -> VaultView {
    VaultView {
        data: v.data().clone(),
        generation: v.generation(),
        recovered: v.recovered(),
        migrated_from: v.migrated_from(),
        key_locked: v.key_is_locked(),
    }
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

// ───────────────────────────── paths / portable mode ─────────────────────────────

/// Decide where user data lives. Portable mode (a `portable.flag` file next to
/// the executable, or `KUZGUN_PORTABLE` in the environment) keeps *everything*
/// beside the executable so the app can run from a USB stick and leave no
/// trace on the host.
fn choose_data_dir(
    exe_dir: Option<&Path>,
    env_portable: bool,
    flag_file_exists: bool,
    app_data: PathBuf,
) -> (PathBuf, bool) {
    match exe_dir {
        Some(dir) if env_portable || flag_file_exists => (dir.join("KuzgunData"), true),
        _ => (app_data, false),
    }
}

fn resolve_data_dir(app: &AppHandle) -> Result<(PathBuf, bool), Box<dyn std::error::Error>> {
    let exe_dir = std::env::current_exe()?.parent().map(Path::to_path_buf);
    let flag = exe_dir.as_ref().is_some_and(|d| d.join("portable.flag").exists());
    let env = std::env::var_os("KUZGUN_PORTABLE").is_some();
    Ok(choose_data_dir(exe_dir.as_deref(), env, flag, app.path().app_data_dir()?))
}

// ───────────────────────────── navigation policy ─────────────────────────────

/// Gate for top-level navigations of the shell window.
fn navigation_allowed(url: &Url, dev: bool, shield: &Shield) -> bool {
    match url.scheme() {
        "tauri" | "about" | "blob" => true,
        "http" | "https" => {
            let host = url.host_str().unwrap_or_default();
            if host == "tauri.localhost" || host == "ipc.localhost" || (dev && host == "localhost") {
                return true;
            }
            !shield
                .check(&Request {
                    url: url.as_str(),
                    source_url: None,
                    resource_type: ResourceType::Document,
                })
                .is_blocked()
        }
        _ => false,
    }
}

// ───────────────────────────── app / vault commands ─────────────────────────────

#[derive(Serialize)]
struct AppInfo {
    name: &'static str,
    version: &'static str,
    portable: bool,
    data_dir: String,
    target: String,
    vault_exists: bool,
    unlocked: bool,
}

#[tauri::command]
fn app_info(state: State<'_, AppState>) -> AppInfo {
    AppInfo {
        name: "KUZGUN",
        version: env!("CARGO_PKG_VERSION"),
        portable: state.portable,
        data_dir: state.data_dir.display().to_string(),
        target: core_vault::updater::current_target(),
        vault_exists: Vault::exists(state.vault_dir()),
        unlocked: state.vault.lock().is_some(),
    }
}

#[tauri::command]
fn vault_exists(state: State<'_, AppState>) -> bool {
    Vault::exists(state.vault_dir())
}

async fn open_vault<F>(state: &AppState, op: F) -> CmdResult<VaultView>
where
    F: FnOnce(PathBuf) -> Result<Vault, CoreError> + Send + 'static,
{
    let dir = state.vault_dir();
    // Argon2id takes a few hundred ms: keep it off the IPC thread.
    let vault = tauri::async_runtime::spawn_blocking(move || op(dir))
        .await
        .map_err(CmdError::internal)??;
    state.filter_serial.fetch_max(vault.data().filter_serial, Ordering::SeqCst);
    state.mirror_settings(&vault.data().settings);
    let out = view(&vault);
    *state.vault.lock() = Some(vault);
    Ok(out)
}

#[tauri::command]
async fn vault_create(state: State<'_, AppState>, password: String) -> CmdResult<VaultView> {
    let pw = SecureBytes::from_string(password);
    open_vault(&state, move |dir| Vault::create(dir, pw.expose())).await
}

#[tauri::command]
async fn vault_unlock(state: State<'_, AppState>, password: String) -> CmdResult<VaultView> {
    let pw = SecureBytes::from_string(password);
    open_vault(&state, move |dir| Vault::unlock(dir, pw.expose())).await
}

#[tauri::command]
fn vault_lock(state: State<'_, AppState>) {
    // Dropping the Vault zeroizes and unlocks its key.
    *state.vault.lock() = None;
}

#[tauri::command]
fn vault_snapshot(state: State<'_, AppState>) -> Option<VaultView> {
    state.vault.lock().as_ref().map(view)
}

#[tauri::command]
async fn vault_change_password(state: State<'_, AppState>, new_password: String) -> CmdResult<VaultView> {
    let pw = SecureBytes::from_string(new_password);
    // Take the vault out so the slow KDF does not hold the state lock.
    let mut vault = state.vault.lock().take().ok_or_else(CmdError::locked)?;
    let (vault, res) = tauri::async_runtime::spawn_blocking(move || {
        let r = vault.change_password(pw.expose());
        (vault, r)
    })
    .await
    .map_err(CmdError::internal)?;
    let out = view(&vault);
    *state.vault.lock() = Some(vault);
    res?;
    Ok(out)
}

#[tauri::command]
fn vault_update_settings(state: State<'_, AppState>, settings: Settings) -> CmdResult<VaultView> {
    let out = state.with_vault(|v| {
        v.data_mut().settings = settings.clone();
        v.save()?;
        Ok(view(v))
    })?;
    state.mirror_settings(&settings);
    Ok(out)
}

#[tauri::command]
fn vault_update_theme(state: State<'_, AppState>, theme: Theme) -> CmdResult<VaultView> {
    let theme = theme.validated()?;
    state.with_vault(|v| {
        v.data_mut().theme = theme;
        v.save()?;
        Ok(view(v))
    })
}

#[tauri::command]
fn vault_set_ghost_decoy(state: State<'_, AppState>, decoy: DecoyKind) -> CmdResult<VaultView> {
    state.with_vault(|v| {
        v.data_mut().settings.ghost_decoy = decoy;
        v.save()?;
        Ok(view(v))
    })
}

#[tauri::command]
fn vault_add_bookmark(state: State<'_, AppState>, title: String, url: String) -> CmdResult<VaultView> {
    let bookmark = Bookmark::checked(&title, &url, now_ms())?;
    state.with_vault(|v| {
        v.data_mut().bookmarks.push(bookmark);
        v.save()?;
        Ok(view(v))
    })
}

#[tauri::command]
fn vault_remove_bookmark(state: State<'_, AppState>, id: String) -> CmdResult<VaultView> {
    state.with_vault(|v| {
        v.data_mut().bookmarks.retain(|b| b.id != id);
        v.save()?;
        Ok(view(v))
    })
}

// ───────────────────────────── shield commands ─────────────────────────────

#[tauri::command]
fn shield_check(
    state: State<'_, AppState>,
    url: String,
    source_url: Option<String>,
    resource_type: Option<ResourceType>,
) -> Verdict {
    state.shield.check(&Request {
        url: &url,
        source_url: source_url.as_deref(),
        resource_type: resource_type.unwrap_or(ResourceType::Other),
    })
}

#[tauri::command]
fn shield_check_cookie(state: State<'_, AppState>, page_url: String, cookie_domain: String) -> bool {
    state.shield.check_cookie(&page_url, &cookie_domain)
}

#[tauri::command]
fn shield_report_fingerprint(state: State<'_, AppState>, source: String, api: String) {
    state.shield.report_fingerprint(&source, &api);
}

#[tauri::command]
fn shield_stats(state: State<'_, AppState>) -> Stats {
    state.shield.stats()
}

#[tauri::command]
fn shield_events_since(state: State<'_, AppState>, after: u64) -> Vec<ShieldEvent> {
    state.shield.events_since(after)
}

#[tauri::command]
fn shield_recent_events(state: State<'_, AppState>, limit: usize) -> Vec<ShieldEvent> {
    state.shield.recent_events(limit.min(512))
}

#[tauri::command]
fn shield_set_enabled(state: State<'_, AppState>, enabled: bool) -> CmdResult<()> {
    state.shield.set_enabled(enabled);
    // Persist the choice if the vault is open; a locked vault keeps it for the session.
    if let Some(v) = state.vault.lock().as_mut() {
        v.data_mut().settings.shield_enabled = enabled;
        v.save()?;
    }
    Ok(())
}

#[tauri::command]
fn shield_fingerprint_script(state: State<'_, AppState>) -> &'static str {
    state.shield.fingerprint_guard_script()
}

// ───────────────────────────── page summary ─────────────────────────────

const SUMMARY_SENTENCES: usize = 5;

/// "Sayfayı Özetle": fetch the page directly from the device (https only,
/// shield-checked) and summarise it locally. No third-party service is used.
#[tauri::command]
async fn page_summary(state: State<'_, AppState>, url: String) -> CmdResult<PageSummary> {
    let shield = state.shield.clone();
    let summary = tauri::async_runtime::spawn_blocking(move || fetch_summary(&url, &shield, SUMMARY_SENTENCES))
        .await
        .map_err(CmdError::internal)??;
    Ok(summary)
}

// ───────────────────────────── ghost mode ─────────────────────────────

/// "RAM burn": forget X-Ray telemetry and wipe the webview's cookies, caches
/// and storage. With `lock_vault` the vault key is wiped from RAM as well.
#[tauri::command]
fn ghost_burn(app: AppHandle, state: State<'_, AppState>, lock_vault: bool) {
    state.shield.burn();
    panes::clear_all_data(&app);
    if lock_vault {
        *state.vault.lock() = None;
    }
}

// ───────────────────────────── page panes ─────────────────────────────

/// Create / move / show / hide / navigate / close the native page webviews so
/// they match what the UI wants. Idempotent. `async` on purpose: creating a
/// webview waits for the main thread, which a synchronous command would block.
#[tauri::command]
async fn panes_sync(app: AppHandle, state: State<'_, AppState>, panes: Vec<panes::PaneSpec>) -> CmdResult<()> {
    panes::sync(&app, &state, panes)
}

/// History navigation of one page (the cockpit's back / forward / reload buttons).
#[tauri::command]
async fn pane_history(app: AppHandle, id: String, action: String) -> CmdResult<()> {
    panes::history(&app, &id, &action)
}

// ───────────────────────────── updates ─────────────────────────────

#[derive(Serialize, Clone)]
struct FilterRefreshView {
    serial: u64,
    version: Option<String>,
    rules: usize,
    exceptions: usize,
    skipped: usize,
}

fn filter_view(serial: u64, r: &ReloadReport) -> FilterRefreshView {
    FilterRefreshView {
        serial,
        version: r.version.clone(),
        rules: r.rules,
        exceptions: r.exceptions,
        skipped: r.skipped,
    }
}

async fn refresh_filters(state: &AppState) -> CmdResult<Option<FilterRefreshView>> {
    let shield = state.shield.clone();
    let installed = state.filter_serial.load(Ordering::SeqCst);
    let dir = state.data_dir.clone();
    let update = tauri::async_runtime::spawn_blocking(move || -> Result<_, CoreError> {
        let key = pubkey_from_b64(CORE_UPDATE_PUBKEY_B64)?;
        let cfg = UpdaterConfig::new(key, env!("CARGO_PKG_VERSION"));
        let found = Updater::new(cfg, HttpFetcher::new()).refresh_filters(&shield, installed)?;
        if let Some(u) = &found {
            persist_filters(&dir, &u.text, u.serial)?;
        }
        Ok(found)
    })
    .await
    .map_err(CmdError::internal)??;

    let Some(u) = update else { return Ok(None) };
    state.filter_serial.fetch_max(u.serial, Ordering::SeqCst);
    if let Some(v) = state.vault.lock().as_mut() {
        v.data_mut().filter_serial = u.serial;
        v.save()?;
    }
    Ok(Some(filter_view(u.serial, &u.report)))
}

#[tauri::command]
async fn updater_refresh_filters(state: State<'_, AppState>) -> CmdResult<Option<FilterRefreshView>> {
    refresh_filters(&state).await
}

#[derive(Serialize, Clone)]
struct AppUpdateView {
    version: String,
    current_version: String,
    notes: Option<String>,
    date: Option<String>,
    downloaded: bool,
}

fn update_error(e: tauri_plugin_updater::Error) -> CmdError {
    CmdError::new("update", e.to_string())
}

/// Look for an app update; with `download` the package is fetched (and its
/// signature verified by the Tauri updater) but *not* installed.
async fn check_app_update(app: &AppHandle, state: &AppState, download: bool) -> CmdResult<Option<AppUpdateView>> {
    let updater = app.updater().map_err(update_error)?;
    let Some(update) = updater.check().await.map_err(update_error)? else {
        return Ok(None);
    };
    let mut view = AppUpdateView {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        notes: update.body.clone(),
        date: update.date.map(|d| d.to_string()),
        downloaded: false,
    };
    if download {
        let handle = app.clone();
        let mut received = 0u64;
        let bytes = update
            .download(
                move |chunk, total| {
                    received += chunk as u64;
                    let _ = handle.emit(EVT_UPDATE_PROGRESS, (received, total));
                },
                || {},
            )
            .await
            .map_err(update_error)?;
        *state.pending_update.lock() = Some((update, bytes));
        view.downloaded = true;
    }
    Ok(Some(view))
}

#[tauri::command]
async fn app_update_check(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Option<AppUpdateView>> {
    check_app_update(&app, &state, false).await
}

/// Install the downloaded update (downloading it first if needed) and restart.
#[tauri::command]
async fn app_update_install(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    let pending = state.pending_update.lock().take();
    let (update, bytes) = match pending {
        Some(p) => p,
        None => {
            check_app_update(&app, &state, true).await?.ok_or_else(|| CmdError::new("no_update", "already up to date"))?;
            state.pending_update.lock().take().ok_or_else(|| CmdError::internal("update vanished"))?
        }
    };
    update.install(bytes).map_err(update_error)?;
    app.restart()
}

/// Background loop: first check shortly after launch, then every 6 hours.
/// Honours the auto-update preference; app packages are downloaded and
/// verified but only installed when the user confirms.
fn spawn_background_updates(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK_DELAY);
        loop {
            let state = app.state::<AppState>();
            if state.auto_update_enabled() {
                tauri::async_runtime::block_on(async {
                    if let Ok(Some(f)) = refresh_filters(&state).await {
                        let _ = app.emit(EVT_FILTERS_UPDATED, f);
                    }
                    if let Ok(Some(u)) = check_app_update(&app, &state, true).await {
                        let _ = app.emit(EVT_UPDATE_READY, u);
                    }
                });
            }
            std::thread::sleep(CHECK_INTERVAL);
        }
    });
}

// ───────────────────────────── bootstrap ─────────────────────────────

/// WebView2 ignores WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS once the app sets its own browser arguments
/// (wry always does), so msedgedriver's `--remote-debugging-port` would never arrive. Test builds hand it
/// over explicitly, next to wry's defaults. Every webview of one profile must use the *same* arguments
/// (WebView2 refuses a second environment with different options), so the page panes call this too.
#[cfg(feature = "e2e")]
pub(crate) fn e2e_browser_args() -> Option<String> {
    let extra = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").ok()?;
    Some(format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection {extra}"))
}

fn build_main_window(app: &AppHandle, state: &AppState) -> tauri::Result<()> {
    let shield = state.shield.clone();
    let dev = cfg!(debug_assertions);
    // The frameless "Liquid Obsidian HUD" cockpit: geometry, `decorations: false` and `create: false`
    // live in tauri.conf.json (`app.windows[0]`); the shell builds it here so the page-security
    // hooks below are attached before the webview exists.
    let cfg = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .ok_or(tauri::Error::WindowNotFound)?;
    let mut builder = WebviewWindowBuilder::from_config(app, cfg)?
        .background_color(tauri::window::Color(0, 0, 0, 255))
        .initialization_script_for_all_frames(shield.fingerprint_guard_script())
        .on_navigation(move |url| navigation_allowed(url, dev, &shield));
    if state.portable {
        builder = builder.data_directory(state.data_dir.join("webview"));
    }
    #[cfg(feature = "e2e")]
    if let Some(args) = e2e_browser_args() {
        builder = builder.additional_browser_args(&args);
    }
    builder.build()?;
    Ok(())
}

/// The command list; `--features e2e` appends the test-only introspection commands.
#[cfg(not(feature = "e2e"))]
macro_rules! app_handlers {
    () => {
        tauri::generate_handler![
            app_info,
            vault_exists,
            vault_create,
            vault_unlock,
            vault_lock,
            vault_snapshot,
            vault_change_password,
            vault_update_settings,
            vault_update_theme,
            vault_set_ghost_decoy,
            vault_add_bookmark,
            vault_remove_bookmark,
            shield_check,
            shield_check_cookie,
            shield_report_fingerprint,
            shield_stats,
            shield_events_since,
            shield_recent_events,
            shield_set_enabled,
            shield_fingerprint_script,
            ghost_burn,
            panes_sync,
            pane_history,
            page_summary,
            updater_refresh_filters,
            app_update_check,
            app_update_install,
]
    };
}
#[cfg(feature = "e2e")]
macro_rules! app_handlers {
    () => {
        tauri::generate_handler![
            app_info,
            vault_exists,
            vault_create,
            vault_unlock,
            vault_lock,
            vault_snapshot,
            vault_change_password,
            vault_update_settings,
            vault_update_theme,
            vault_set_ghost_decoy,
            vault_add_bookmark,
            vault_remove_bookmark,
            shield_check,
            shield_check_cookie,
            shield_report_fingerprint,
            shield_stats,
            shield_events_since,
            shield_recent_events,
            shield_set_enabled,
            shield_fingerprint_script,
            ghost_burn,
            panes_sync,
            pane_history,
            page_summary,
            updater_refresh_filters,
            app_update_check,
            app_update_install,
            e2e::e2e_views,
            e2e::e2e_pane_eval,
        ]
    };
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let (data_dir, portable) = resolve_data_dir(app.handle())?;
            std::fs::create_dir_all(&data_dir)?;
            let shield = Arc::new(Shield::with_defaults());
            let serial = load_persisted_filters(&shield, &data_dir);
            let state = AppState {
                data_dir,
                portable,
                vault: Mutex::new(None),
                shield,
                filter_serial: AtomicU64::new(serial),
                pending_update: Mutex::new(None),
                panes: panes::Panes::default(),
            };
            build_main_window(app.handle(), &state)?;
            app.manage(state);
            spawn_background_updates(app.handle().clone());
            Ok(())
        })
        .invoke_handler(app_handlers!())
        .run(tauri::generate_context!())
        .expect("KUZGUN failed to start");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn portable_mode_is_chosen_by_flag_file_or_env() {
        let exe = Path::new("/apps/kuzgun");
        let appdata = PathBuf::from("/home/u/.local/share/com.kuzgun.browser");
        let (dir, p) = choose_data_dir(Some(exe), false, true, appdata.clone());
        assert!(p && dir == exe.join("KuzgunData"));
        let (dir, p) = choose_data_dir(Some(exe), true, false, appdata.clone());
        assert!(p && dir == exe.join("KuzgunData"));
        let (dir, p) = choose_data_dir(Some(exe), false, false, appdata.clone());
        assert!(!p && dir == appdata);
        let (dir, p) = choose_data_dir(None, true, true, appdata.clone());
        assert!(!p && dir == appdata, "no exe dir: cannot be portable");
    }

    #[test]
    fn navigation_policy() {
        let shield = Shield::with_defaults();
        assert!(navigation_allowed(&url("tauri://localhost/index.html"), false, &shield));
        assert!(navigation_allowed(&url("http://tauri.localhost/"), false, &shield));
        assert!(navigation_allowed(&url("https://example.org/"), false, &shield));
        assert!(!navigation_allowed(&url("file:///C:/Windows/win.ini"), false, &shield));
        assert!(!navigation_allowed(&url("javascript:alert(1)"), false, &shield));
        // the dev server is exempt from blocking rules in debug builds only
        let block_localhost = Shield::new_empty();
        block_localhost.hot_reload(":5173/$document").unwrap();
        assert!(!navigation_allowed(&url("http://localhost:5173/"), false, &block_localhost));
        assert!(navigation_allowed(&url("http://localhost:5173/"), true, &block_localhost));
        let strict = Shield::new_empty();
        strict.hot_reload("||bad.example^$document").unwrap();
        assert!(!navigation_allowed(&url("https://www.bad.example/x"), false, &strict));
        assert!(navigation_allowed(&url("https://good.example/x"), false, &strict));
    }

    #[test]
    fn core_errors_map_to_stable_codes() {
        let code = |e: CoreError| CmdError::from(e).code;
        assert_eq!(code(CoreError::Decrypt), "wrong_password");
        assert_eq!(code(CoreError::NoVault), "no_vault");
        assert_eq!(code(CoreError::AlreadyExists), "already_exists");
        assert_eq!(code(CoreError::EmptyPassword), "empty_password");
        assert_eq!(code(CoreError::Corrupted("x")), "corrupted");
        assert_eq!(code(CoreError::Signature), "signature");
        assert_eq!(code(CoreError::Net("x".into())), "network");
        let json = serde_json::to_string(&CmdError::locked()).unwrap();
        assert_eq!(json, r#"{"code":"locked","message":"vault is locked"}"#);
    }

    #[test]
    fn default_core_pubkey_is_well_formed() {
        assert!(pubkey_from_b64(CORE_UPDATE_PUBKEY_B64).is_ok());
    }
}
