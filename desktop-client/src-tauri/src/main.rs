//! KUZGUN desktop shell (Tauri v2).
//!
//! Binds `core-vault` to the UI through `#[tauri::command]`s. Nothing here
//! talks to a server we operate: updates come from static, signed manifests.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use core_vault::{
    filter_cache::{load_persisted_filters, persist_filters},
    library,
    memory::SecureBytes,
    migrator::{DecoyKind, HistoryEntry, SessionTab, Settings, Theme, VaultData},
    shield::{ReloadReport, Request, ResourceType, ShieldEvent, Stats, Verdict},
    summarize::{fetch_summary, PageSummary},
    updater::{pubkey_from_b64, HttpFetcher, Updater, UpdaterConfig, CORE_UPDATE_PUBKEY_B64},
    Error as CoreError, Shield, Vault,
};
use parking_lot::Mutex;
use serde::Serialize;
use std::{
    net::ToSocketAddrs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State, Url, WebviewWindowBuilder};
use tauri_plugin_updater::UpdaterExt;

mod backup;
mod bag;
mod daily;
mod documents;
mod downloads;
mod extensions;
mod gamer;
mod guards;
mod hello;
mod local_ai;
mod media;
mod station;
mod ocr;
mod pagetools;
mod pairing;
mod containers;
mod home;
mod mini;
mod nearby;
mod network;
mod moving;
mod panes;
mod passwords;
mod phone;
mod proxy;
mod shelf;
mod shortcuts;
mod tools;
mod vault_records;
mod usbkey;
mod watcher;
#[cfg(windows)]
mod webview2;

#[cfg(feature = "e2e")]
mod e2e;

use downloads::{DownloadItem, DownloadState, Downloads};

const FIRST_CHECK_DELAY: Duration = Duration::from_secs(20);
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);
const EVT_UPDATE_READY: &str = "kuzgun://update-ready";
const EVT_UPDATE_PROGRESS: &str = "kuzgun://update-progress";
const EVT_FILTERS_UPDATED: &str = "kuzgun://filters-updated";
const EVT_SHIELD: &str = "kuzgun://shield";
const EVT_DOWNLOADS: &str = "kuzgun://downloads";
/// Bursts of changes within this window reach the UI as one event.
const COALESCE: Duration = Duration::from_millis(200);

/// Wry's default browser switches (which setting any switch replaces).
const BASE_BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";
const BLOCK_3P_COOKIES_ARG: &str = "--test-third-party-cookie-phaseout";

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
    /// The open vault is the second, decoy one.
    decoy_session: AtomicBool,
    watch: watcher::WatchState,
    /// Blocked requests already written to the vault's daily totals.
    counted: std::sync::atomic::AtomicU64,
    /// Desktop notifications are held back (ambient mode or digital sunset).
    quiet_notices: std::sync::atomic::AtomicBool,
    shield: Arc<Shield>,
    filter_serial: AtomicU64,
    pending_update: Mutex<Option<(tauri_plugin_updater::Update, Vec<u8>)>>,
    /// Native child webviews that host the websites (see `panes.rs`).
    panes: panes::Panes,
    downloads: Arc<Downloads>,
    /// One set of switches for every webview: WebView2 refuses a second
    /// environment with different options on the same profile.
    browser_args: String,
    /// Game mode switches, shared with the download throttle.
    pulse: Arc<gamer::Pulse>,
    /// Full-screen game detector; exists only while wanted.
    #[cfg(windows)]
    watcher: Mutex<Option<gamer::Watcher>>,
    /// Port of the DoH / fragmentation proxy, if this run uses it.
    dpi_port: Option<u16>,
    /// Page picture waiting for its OCR selection (RAM only).
    capture: Mutex<Option<Vec<u8>>>,
    /// The secret last copied, so it can be taken off the clipboard.
    copied: Arc<passwords::CopiedSecret>,
    /// A login read from a page, waiting for the user's yes.
    pending_login: Mutex<Option<passwords::PendingLogin>>,
    /// Open pairing window for device sync.
    sync_host: Mutex<Option<pairing::Host>>,
    extensions: extensions::Store,
    /// This run loads extensions (and keeps the UI in its own engine profile).
    extensions_on: bool,
    /// Half-written form text, in memory only.
    forms: pagetools::Forms,
}

impl AppState {
    fn vault_dir(&self) -> PathBuf {
        self.data_dir.join("vault")
    }

    fn decoy_dir(&self) -> PathBuf {
        self.data_dir.join("vault-2")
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
        self.panes.guards.set(s.strip_tracking, s.lookalike_warning);
        self.panes.guards.set_public_shield(s.public_wifi_shield);
        set_marker(&self.data_dir.join("auto_update.off"), !s.auto_update);
        // Read when the browser engine starts, before the vault is unlocked.
        set_marker(&self.data_dir.join("cookies.allow"), !s.block_third_party_cookies);
        set_marker(&self.data_dir.join("dpi.on"), s.dpi_optimize);
        set_marker(&self.data_dir.join("extensions.on"), s.extensions_enabled);
        set_marker(&self.data_dir.join("webrtc.open"), !s.webrtc_guard);
    }

    /// Requests blocked since the count was last written to the vault.
    fn take_blocked(&self) -> u64 {
        let total = self.shield.stats().blocked_total;
        unwritten(total, self.counted.swap(total, Ordering::SeqCst))
    }

    /// Write that count down before the vault closes.
    fn keep_blocked_count(&self) {
        let blocked = self.take_blocked();
        if blocked > 0 {
            // A locked vault has nowhere to keep it; the number is only a summary.
            let _ = self.edit(|d| {
                library::count_blocked(d, today(), blocked);
                Ok(())
            });
        }
    }

    /// Change the vault and persist it; returns what the change produced.
    fn edit<T>(&self, f: impl FnOnce(&mut VaultData) -> Result<T, CoreError>) -> CmdResult<(T, VaultView)> {
        self.with_vault(|v| {
            let out = f(v.data_mut())?;
            v.save()?;
            Ok((out, view(v)))
        })
    }
}

fn set_marker(path: &Path, present: bool) {
    if present {
        let _ = std::fs::write(path, b"1");
    } else {
        let _ = std::fs::remove_file(path);
    }
}

fn browser_args(data_dir: &Path, dpi_port: Option<u16>) -> String {
    let mut args = String::from(BASE_BROWSER_ARGS);
    if let Some(port) = dpi_port {
        // Only KUZGUN's webviews use the proxy. QUIC (UDP) would bypass it.
        args.push_str(&format!(" --proxy-server=http://127.0.0.1:{port} --disable-quic"));
        // Test builds send the local test site through the proxy too.
        #[cfg(feature = "e2e")]
        args.push_str(" --proxy-bypass-list=<-loopback>");
    }
    if !data_dir.join("cookies.allow").exists() {
        args.push(' ');
        args.push_str(BLOCK_3P_COOKIES_ARG);
    }
    if !data_dir.join("webrtc.open").exists() {
        // Video calls keep working, but never learn the addresses of the local network.
        args.push_str(" --force-webrtc-ip-handling-policy=default_public_interface_only");
    }
    // Test builds record from a synthetic microphone, never the real one.
    #[cfg(feature = "e2e")]
    args.push_str(" --use-fake-device-for-media-stream");
    // WebView2 ignores WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS once the app sets its own switches,
    // so test builds hand msedgedriver's `--remote-debugging-port` over explicitly.
    #[cfg(feature = "e2e")]
    if let Ok(extra) = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
        args.push(' ');
        args.push_str(&extra);
    }
    args
}

fn emit_coalesced(app: &AppHandle, pending: &'static AtomicBool, event: &'static str) {
    if pending.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(COALESCE);
        pending.store(false, Ordering::SeqCst);
        let _ = app.emit(event, ());
    });
}

/// Tell the UI the X-Ray log grew (nothing polls while the browser is idle).
fn shield_changed(app: &AppHandle) {
    static PENDING: AtomicBool = AtomicBool::new(false);
    emit_coalesced(app, &PENDING, EVT_SHIELD);
}

fn downloads_changed(app: &AppHandle) {
    static PENDING: AtomicBool = AtomicBool::new(false);
    emit_coalesced(app, &PENDING, EVT_DOWNLOADS);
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
        // Saved logins stay in Rust.
        data: v.data().public_view(),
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
    /// Interface language code.
    lang: &'static str,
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
        lang: core_vault::lang::current(),
    }
}

/// Kept outside the vault so the first-run and lock screens use it too.
const LANGUAGE_FILE: &str = "language.txt";

#[tauri::command]
fn lang_set(state: State<'_, AppState>, lang: String) -> CmdResult<()> {
    if !core_vault::lang::set(&lang) {
        return Err(CmdError::new("invalid_input", "unknown language"));
    }
    std::fs::write(state.data_dir.join(LANGUAGE_FILE), lang).map_err(CmdError::internal)
}

#[tauri::command]
fn vault_exists(state: State<'_, AppState>) -> bool {
    Vault::exists(state.vault_dir())
}

async fn open_vault<F>(app: &AppHandle, state: &AppState, op: F) -> CmdResult<VaultView>
where
    F: FnOnce(PathBuf) -> Result<Vault, CoreError> + Send + 'static,
{
    let dir = state.vault_dir();
    // Argon2id takes a few hundred ms: keep it off the IPC thread.
    let mut vault = tauri::async_runtime::spawn_blocking(move || op(dir))
        .await
        .map_err(CmdError::internal)??;
    if vault.data().hardware_seed == 0 {
        vault.data_mut().hardware_seed = core_vault::identity::random_seed()?;
        vault.save()?;
    }
    tools::watch_games(app, state, vault.data().settings.game_mode_auto);
    state.filter_serial.fetch_max(vault.data().filter_serial, Ordering::SeqCst);
    state.mirror_settings(&vault.data().settings);
    state.shield.set_exceptions(vault.data().shield_exceptions.iter().cloned());
    let out = view(&vault);
    *state.vault.lock() = Some(vault);
    watcher::refresh(app, state);
    Ok(out)
}

#[tauri::command]
async fn vault_create(app: AppHandle, state: State<'_, AppState>, password: String) -> CmdResult<VaultView> {
    let pw = SecureBytes::from_string(password);
    state.decoy_session.store(false, Ordering::SeqCst);
    open_vault(&app, &state, move |dir| Vault::create(dir, pw.expose())).await
}

#[tauri::command]
async fn vault_unlock(app: AppHandle, state: State<'_, AppState>, password: String) -> CmdResult<VaultView> {
    let pw = SecureBytes::from_string(password);
    let decoy = state.decoy_dir();
    let used_decoy = Arc::new(AtomicBool::new(false));
    let flag = used_decoy.clone();
    let out = open_vault(&app, &state, move |dir| match Vault::unlock(dir, pw.expose()) {
        Err(CoreError::Decrypt) if Vault::exists(&decoy) => {
            let vault = Vault::unlock(decoy, pw.expose())?;
            flag.store(true, Ordering::SeqCst);
            Ok(vault)
        }
        other => other,
    })
    .await?;
    state.decoy_session.store(used_decoy.load(Ordering::SeqCst), Ordering::SeqCst);
    Ok(out)
}

#[tauri::command]
fn vault_lock(app: AppHandle, state: State<'_, AppState>) {
    // Dropping the Vault zeroizes and unlocks its key.
    state.keep_blocked_count();
    state.watch.stop();
    *state.vault.lock() = None;
    *state.capture.lock() = None;
    *state.pending_login.lock() = None;
    state.copied.wipe();
    pairing::stop_host(&state);
    phone::stop();
    extensions::close_popup(&app);
    state.pulse.set_manual(false);
    tools::watch_games(&app, &state, false);
    // The site list is vault data too.
    state.shield.set_exceptions(Vec::new());
    state.decoy_session.store(false, Ordering::SeqCst);
    state.panes.guards.forget();
    state.forms.clear();
    media::forget();
    state.panes.guards.set(true, true);
    state.panes.guards.set_public_shield(true);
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
fn vault_update_settings(app: AppHandle, state: State<'_, AppState>, settings: Settings) -> CmdResult<VaultView> {
    let out = state.with_vault(|v| {
        library::apply_settings(v.data_mut(), settings.clone(), now_ms());
        v.save()?;
        Ok(view(v))
    })?;
    state.mirror_settings(&settings);
    tools::watch_games(&app, &state, settings.game_mode_auto);
    tools::pulse_changed(&app);
    Ok(out)
}

#[tauri::command]
fn vault_update_theme(state: State<'_, AppState>, theme: Theme) -> CmdResult<VaultView> {
    let theme = theme.validated()?;
    state.with_vault(|v| {
        library::apply_theme(v.data_mut(), theme, now_ms());
        v.save()?;
        Ok(view(v))
    })
}

#[tauri::command]
fn vault_set_ghost_decoy(state: State<'_, AppState>, decoy: DecoyKind) -> CmdResult<VaultView> {
    state.with_vault(|v| {
        let mut settings = v.data().settings.clone();
        settings.ghost_decoy = decoy;
        library::apply_settings(v.data_mut(), settings, now_ms());
        v.save()?;
        Ok(view(v))
    })
}

// ───────────────────────────── library: bookmarks, history, session ─────────────────────────────
// `async` keeps the fsync of a vault write off the UI thread.

#[tauri::command]
async fn vault_add_bookmark(
    state: State<'_, AppState>,
    title: String,
    url: String,
    folder: Option<String>,
) -> CmdResult<VaultView> {
    let folder = folder.unwrap_or_default();
    Ok(state.edit(|d| library::add_bookmark(d, &title, &url, &folder, now_ms()))?.1)
}

#[tauri::command]
async fn vault_update_bookmark(
    state: State<'_, AppState>,
    id: String,
    title: String,
    url: String,
    folder: String,
) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::update_bookmark(d, &id, &title, &url, &folder, now_ms()))?.1)
}

#[tauri::command]
async fn vault_remove_bookmark(state: State<'_, AppState>, id: String) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            library::remove_bookmark(d, &id, now_ms());
            Ok(())
        })?
        .1)
}

#[tauri::command]
async fn vault_create_folder(state: State<'_, AppState>, name: String) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::create_folder(d, &name, now_ms()))?.1)
}

#[tauri::command]
async fn vault_rename_folder(state: State<'_, AppState>, from: String, to: String) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::rename_folder(d, &from, &to, now_ms()))?.1)
}

#[tauri::command]
async fn vault_remove_folder(state: State<'_, AppState>, name: String) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            library::remove_folder(d, &name, now_ms());
            Ok(())
        })?
        .1)
}

/// Returns only the touched entry: this runs on every page load.
#[tauri::command]
async fn history_record(state: State<'_, AppState>, url: String, title: String) -> CmdResult<Option<HistoryEntry>> {
    state.with_vault(|v| {
        let entry = library::record_visit(v.data_mut(), &url, &title, now_ms());
        if entry.is_some() {
            v.save()?;
        }
        Ok(entry)
    })
}

#[tauri::command]
async fn history_remove(state: State<'_, AppState>, url: String) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            library::remove_history(d, &url);
            Ok(())
        })?
        .1)
}

#[tauri::command]
async fn history_clear(state: State<'_, AppState>) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            d.history.clear();
            d.seen.clear();
            Ok(())
        })?
        .1)
}

#[tauri::command]
async fn session_save(state: State<'_, AppState>, tabs: Vec<SessionTab>) -> CmdResult<()> {
    let blocked = state.take_blocked();
    state.edit(|d| {
        library::set_session(d, tabs);
        library::count_blocked(d, today(), blocked);
        Ok(())
    })?;
    Ok(())
}

#[tauri::command]
async fn vault_describe_bookmark(
    state: State<'_, AppState>,
    id: String,
    note: String,
    cover: String,
) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::describe_bookmark(d, &id, &note, &cover, now_ms()))?.1)
}

#[tauri::command]
async fn dock_add(state: State<'_, AppState>, title: String, url: String) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::dock_add(d, &title, &url))?.1)
}

#[tauri::command]
async fn dock_remove(state: State<'_, AppState>, url: String) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            library::dock_remove(d, &url);
            Ok(())
        })?
        .1)
}

#[derive(Serialize)]
struct PrivacySummary {
    today: u64,
    week: u64,
}

/// Requests blocked today and in the last seven days, counted on this computer only.
#[tauri::command]
async fn privacy_summary(state: State<'_, AppState>) -> CmdResult<PrivacySummary> {
    let pending = unwritten(state.shield.stats().blocked_total, state.counted.load(Ordering::SeqCst));
    state.with_vault(|v| {
        let since = |day| library::blocked_since(v.data(), day) + pending;
        Ok(PrivacySummary { today: since(today()), week: since(today().saturating_sub(6)) })
    })
}

fn today() -> u32 {
    (now_ms() / 86_400_000) as u32
}

/// What the running total has gained since `written`; a smaller total means the
/// shield started counting again (the session was cleared).
fn unwritten(total: u64, written: u64) -> u64 {
    if total >= written {
        total - written
    } else {
        total
    }
}

/// Switch the shield off (or on again) for the site of `url`.
#[tauri::command]
async fn shield_set_site(state: State<'_, AppState>, url: String, enabled: bool) -> CmdResult<VaultView> {
    let (_, out) = state.edit(|d| library::set_site_shield(d, &url, enabled, now_ms()))?;
    state.shield.set_exceptions(out.data.shield_exceptions.iter().cloned());
    Ok(out)
}

// ───────────────────────────── downloads ─────────────────────────────

#[tauri::command]
fn downloads_list(state: State<'_, AppState>) -> Vec<DownloadItem> {
    state.downloads.list()
}

fn stop_download(app: &AppHandle, state: &AppState, id: u64) {
    if state.downloads.finish(id, DownloadState::Cancelled) {
        #[cfg(windows)]
        let _ = app.run_on_main_thread(move || webview2::cancel_download(id));
        downloads_changed(app);
    }
}

#[tauri::command]
fn download_cancel(app: AppHandle, state: State<'_, AppState>, id: u64) {
    stop_download(&app, &state, id);
}

#[tauri::command]
fn download_remove(app: AppHandle, state: State<'_, AppState>, id: u64) {
    stop_download(&app, &state, id);
    state.downloads.remove(id);
    downloads_changed(&app);
}

/// Keep a finished download: move it out of the session cache.
#[tauri::command]
async fn download_save(app: AppHandle, state: State<'_, AppState>, id: u64) -> CmdResult<String> {
    // Portable mode leaves nothing on the host machine.
    let folder = if state.portable {
        state.data_dir.join("Downloads")
    } else {
        app.path().download_dir().map_err(CmdError::internal)?
    };
    let path = state.downloads.save(id, &folder).map_err(|e| CmdError::new("io", e.to_string()))?;
    downloads_changed(&app);
    Ok(path.display().to_string())
}

/// Show a saved download in the system file manager.
#[tauri::command]
fn download_reveal(state: State<'_, AppState>, id: u64) -> CmdResult<()> {
    let item = state
        .downloads
        .get(id)
        .filter(|i| i.state == DownloadState::Saved)
        .ok_or_else(|| CmdError::new("not_found", "download has not been saved"))?;
    reveal_in_file_manager(&item.path).map_err(|e| CmdError::new("io", e.to_string()))
}

fn reveal_in_file_manager(path: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Windows file names cannot contain quotes, so this cannot be escaped from.
        std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{}\"", path.display())).spawn()?;
    }
    #[cfg(target_os = "macos")]
    std::process::Command::new("open").arg("-R").arg(path).spawn()?;
    #[cfg(all(unix, not(target_os = "macos")))]
    std::process::Command::new("xdg-open").arg(path.parent().unwrap_or(path)).spawn()?;
    Ok(())
}

// ───────────────────────────── network warm-up ─────────────────────────────

/// The host worth resolving ahead of time: a public domain name over http(s).
fn prefetch_target(url: &str) -> Option<(String, u16)> {
    let url = Url::parse(url).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let host = url.domain()?; // `None` for IP literals
    if !host.contains('.') || host.ends_with('.') || host.ends_with(".localhost") || host.ends_with(".local") {
        return None;
    }
    Some((host.to_string(), url.port_or_known_default()?))
}

/// Resolve a host while the user is still typing, warming the system DNS cache.
#[tauri::command]
async fn net_prefetch(state: State<'_, AppState>, url: String) -> CmdResult<bool> {
    let allowed = state.vault.lock().as_ref().is_some_and(|v| v.data().settings.preconnect);
    let Some(target) = prefetch_target(&url).filter(|_| allowed) else { return Ok(false) };
    tauri::async_runtime::spawn_blocking(move || target.to_socket_addrs().is_ok())
        .await
        .map_err(CmdError::internal)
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
        let mut settings = v.data().settings.clone();
        settings.shield_enabled = enabled;
        library::apply_settings(v.data_mut(), settings, now_ms());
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

/// Forget everything this session produced outside the vault: X-Ray telemetry,
/// cookies, caches, storage and downloads that were not saved.
fn burn_traces(app: &AppHandle, state: &AppState) {
    state.shield.burn();
    state.panes.guards.forget();
    state.forms.clear();
    media::forget();
    phone::stop();
    state.copied.wipe();
    extensions::close_popup(app);
    panes::clear_all_data(app);
    state.downloads.wipe();
    // Stop transfers, then delete whatever they still held open.
    #[cfg(windows)]
    {
        let downloads = state.downloads.clone();
        let _ = app.run_on_main_thread(move || {
            webview2::cancel_all_downloads();
            downloads.wipe();
        });
    }
    shield_changed(app);
    downloads_changed(app);
}

/// "RAM burn" (panic mode). With `lock_vault` the vault key is wiped as well.
#[tauri::command]
fn ghost_burn(app: AppHandle, state: State<'_, AppState>, lock_vault: bool) {
    burn_traces(&app, &state);
    *state.capture.lock() = None;
    if lock_vault {
        vault_lock(app, state);
    }
}

/// "Oturumu Temizle": burn the traces and forget the saved session (and, if
/// asked, the browsing history).
#[tauri::command]
async fn session_clear(app: AppHandle, state: State<'_, AppState>, clear_history: bool) -> CmdResult<VaultView> {
    burn_traces(&app, &state);
    Ok(state
        .edit(|d| {
            d.session.clear();
            if clear_history {
                d.history.clear();
                d.seen.clear();
            }
            Ok(())
        })?
        .1)
}

// ───────────────────────────── page panes ─────────────────────────────

/// Create / move / show / hide / navigate / close the native page webviews so
/// they match what the UI wants. Idempotent. `async` on purpose: creating a
/// webview waits for the main thread, which a synchronous command would block.
#[tauri::command]
async fn panes_sync(app: AppHandle, state: State<'_, AppState>, panes: Vec<panes::PaneSpec>) -> CmdResult<()> {
    panes::sync(&app, &state, panes)
}

/// History navigation of one page (the back / forward / reload buttons).
#[tauri::command]
async fn pane_history(app: AppHandle, id: String, action: String) -> CmdResult<()> {
    panes::history(&app, &id, &action)
}

/// Tabs playing sound; the memory saver leaves them awake.
#[tauri::command]
async fn panes_audible(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    Ok(panes::audible(&app, &state))
}

/// Freeze the page of a tab that has been out of sight for a while.
#[tauri::command]
async fn pane_suspend(app: AppHandle, id: String) -> bool {
    panes::suspend(&app, &id)
}

/// Bytes of memory a tab's page uses, if the engine can tell.
#[tauri::command]
async fn pane_memory(app: AppHandle, id: String) -> Option<u64> {
    panes::memory(&app, &id)
}

/// Is Ctrl physically down? (A shortcut pressed inside a page may be released
/// before the interface gets the keyboard.)
#[tauri::command]
fn control_held() -> bool {
    // Test builds press keys inside the engine, which the system never sees.
    #[cfg(all(windows, not(feature = "e2e")))]
    {
        // SAFETY: reads the keyboard state; no pointers involved.
        unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(0x11) < 0 }
    }
    #[cfg(any(not(windows), feature = "e2e"))]
    {
        true
    }
}

/// Hold back desktop notifications (ambient modes and the digital sunset).
#[tauri::command]
fn notices_quiet(state: State<'_, AppState>, on: bool) {
    state.quiet_notices.store(on, std::sync::atomic::Ordering::Relaxed);
}

/// Give the keyboard back to the browser UI (after a shortcut from a page).
#[tauri::command]
fn shell_focus(app: AppHandle) {
    if let Some(wv) = app.get_webview("main") {
        let _ = wv.set_focus();
    }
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
    // A portable copy only announces the new version: the package is an installer.
    let download = download && !state.portable;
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
    if state.portable {
        return Err(CmdError::new("portable", "a portable copy is updated by replacing its folder"));
    }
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

fn build_main_window(app: &AppHandle, state: &AppState) -> tauri::Result<()> {
    let shield = state.shield.clone();
    let dev = cfg!(debug_assertions);
    // The frameless cockpit: geometry, `decorations: false` and `create: false`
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
        .background_color(tauri::window::Color(9, 9, 11, 255))
        .additional_browser_args(&state.browser_args)
        // Hardens the shell's own UI only. Tauri's `freezePrototype` setting would freeze every
        // website too, which breaks ordinary page code (Google's search ends in a 404).
        .initialization_script("Object.freeze(Object.prototype);")
        .initialization_script_for_all_frames(shield.fingerprint_guard_script())
        .on_navigation(move |url| navigation_allowed(url, dev, &shield));
    if state.extensions_on {
        // Extensions run on pages; they must not share a profile with this UI.
        let base = if state.portable { state.data_dir.clone() } else { app.path().app_local_data_dir()? };
        builder = builder.data_directory(base.join("webview-ui"));
    } else if state.portable {
        builder = builder.data_directory(state.data_dir.join("webview"));
    }
    let window = builder.build()?;
    #[cfg(windows)]
    window.with_webview(|platform| webview2::allow_own_microphone(&platform))?;
    #[cfg(not(windows))]
    let _ = window;
    Ok(())
}

/// The command list; `--features e2e` appends the test-only introspection commands.
macro_rules! app_handlers {
    ($($extra:tt)*) => {
        tauri::generate_handler![
            app_info,
            lang_set,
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
            vault_update_bookmark,
            vault_remove_bookmark,
            vault_describe_bookmark,
            dock_add,
            dock_remove,
            privacy_summary,
            home::pins_set,
            home::feed_add,
            home::feed_remove,
            home::feed_news,
            vault_create_folder,
            vault_rename_folder,
            vault_remove_folder,
            history_record,
            history_remove,
            history_clear,
            session_save,
            session_clear,
            shield_check,
            shield_check_cookie,
            shield_report_fingerprint,
            shield_stats,
            shield_events_since,
            shield_recent_events,
            shield_set_enabled,
            shield_set_site,
            shield_fingerprint_script,
            ghost_burn,
            downloads_list,
            download_cancel,
            download_remove,
            download_save,
            download_reveal,
            bag::bag_save,
            bag::bag_list,
            bag::bag_read,
            bag::bag_remove,
            watcher::watch_target,
            watcher::watchers_list,
            watcher::watchers_add,
            watcher::watchers_remove,
            watcher::watchers_check,
            watcher::macro_save,
            watcher::macro_remove,
            watcher::window_place,
            watcher::window_screens,
            backup::recovery_save,
            backup::recovery_hide,
            backup::recovery_pick,
            backup::recovery_restore,
            shelf::shelf_add,
            shelf::shelf_upload,
            shelf::shelf_drag,
            net_prefetch,
            panes_sync,
            panes_audible,
            pane_suspend,
            pane_memory,
            control_held,
            mini::mini_mode,
            notices_quiet,
            pane_history,
            shell_focus,
            page_summary,
            updater_refresh_filters,
            app_update_check,
            app_update_install,
            moving::import_sources,
            moving::import_bookmarks,
            moving::import_tabs,
            moving::import_passwords_csv,
            moving::import_delete_csv,
            tools::qr_code,
            tools::clipboard_write,
            tools::pane_selection,
            tools::pane_force_dark,
            tools::ocr_capture,
            tools::ocr_read,
            tools::ocr_discard,
            tools::identity_get,
            tools::identity_rotate,
            tools::panes_reset,
            tools::game_status,
            tools::game_set_manual,
            tools::dpi_running,
            tools::app_relaunch,
            passwords::passwords_list,
            passwords::passwords_for_url,
            passwords::passwords_add,
            passwords::passwords_update,
            passwords::passwords_remove,
            passwords::passwords_reveal,
            passwords::passwords_copy,
            passwords::passwords_copy_text,
            passwords::passwords_generate,
            passwords::passwords_fill,
            passwords::passwords_capture,
            passwords::passwords_capture_save,
            passwords::passwords_capture_discard,
            pairing::sync_host_start,
            pairing::sync_host_stop,
            pairing::sync_discover,
            pairing::sync_connect,
            pairing::sync_export,
            pairing::sync_pick_package,
            pairing::sync_import,
            extensions::extensions_list,
            extensions::extensions_pick,
            extensions::extensions_install,
            extensions::extensions_discard,
            extensions::extensions_set_enabled,
            extensions::extensions_remove,
            extensions::extensions_open,
            daily::pane_set_audio,
            daily::lookalike_allow,
            daily::insecure_allow,
            network::network_open,
            usbkey::usb_drives,
            usbkey::usb_key_status,
            usbkey::usb_key_set,
            daily::window_capture_guard,
            daily::clipboard_read,
            daily::exchange_rates,
            daily::decoy_status,
            daily::decoy_set,
            daily::decoy_remove,
            vault_records::passwords_health,
            vault_records::notes_list,
            vault_records::notes_get,
            vault_records::notes_save,
            vault_records::notes_remove,
            vault_records::cards_list,
            vault_records::cards_add,
            vault_records::cards_remove,
            vault_records::cards_copy,
            vault_records::cards_fill,
            vault_records::snooze_tab,
            vault_records::snooze_wake_due,
            vault_records::snooze_remove,
            vault_records::notes_add_page,
            vault_records::persona_fill,
            vault_records::account_closing_page,
            passwords::passwords_fill_code,
            hello::hello_status,
            hello::hello_enable,
            hello::hello_disable,
            hello::hello_unlock,
            documents::documents_list,
            documents::documents_add,
            documents::documents_open,
            documents::documents_export,
            documents::documents_remove,
            tools::clean_link,
            tools::save_image,
            tools::pane_screenshot,
            media::media_streams,
            media::media_download,
            media::ffmpeg_ready,
            media::ffmpeg_pick,
            media::convert_media,
            station::pdf_pages,
            station::pdf_merge,
            station::pdf_extract,
            local_ai::subtitle_file,
            local_ai::local_config_set,
            local_ai::ai_models,
            local_ai::ai_chat,
            local_ai::ai_transcribe,
            pagetools::pane_tool,
            pagetools::compare_pages,
            phone::phone_pick,
            phone::phone_drop,
            phone::phone_text,
            phone::phone_stop,
            pagetools::pane_form_restore,
            pagetools::site_prefs,
            pagetools::site_prefs_set,
            pagetools::link_preview,
            pagetools::page_changes,
            pagetools::pane_save_pdf,
            $($extra)*
        ]
    };
}

#[cfg(not(feature = "e2e"))]
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    app_handlers!()
}

#[cfg(feature = "e2e")]
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    app_handlers!(e2e::e2e_views, e2e::e2e_pane_eval, e2e::e2e_pane_key, e2e::e2e_pane_read, e2e::e2e_clipboard, e2e::e2e_capture_affinity, e2e::e2e_pane_muted, e2e::e2e_set_clipboard, e2e::e2e_pane_cdp, e2e::e2e_menu, e2e::e2e_menu_pick, e2e::e2e_network, e2e::e2e_usb_changed,)
}

/// Commands are for the shell UI. Page and extension webviews already have no
/// capability; this refuses them again at the door.
fn only_the_shell(
    handler: impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    move |invoke| {
        if invoke.message.webview_ref().label() != "main" {
            invoke.resolver.reject("forbidden");
            return true;
        }
        handler(invoke)
    }
}

/// A second launch only brings the running window forward.
fn single_instance(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    // The end-to-end suite runs a second copy, with its own data folder, beside the first.
    #[cfg(feature = "e2e")]
    if std::env::var_os("KUZGUN_E2E_SECOND_INSTANCE").is_some() {
        return builder;
    }
    builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }))
}

fn main() {
    single_instance(tauri::Builder::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let (data_dir, portable) = resolve_data_dir(app.handle())?;
            std::fs::create_dir_all(&data_dir)?;
            containers::tidy_at_start(&data_dir);
            if let Ok(code) = std::fs::read_to_string(data_dir.join(LANGUAGE_FILE)) {
                core_vault::lang::set(code.trim());
            }
            let shield = Arc::new(Shield::with_defaults());
            let serial = load_persisted_filters(&shield, &data_dir);
            // Off by default: nothing listens unless the user switched it on.
            let dpi_port = data_dir.join("dpi.on").exists().then(proxy::bind).and_then(Result::ok).map(|(listener, port)| {
                tauri::async_runtime::spawn(proxy::serve(listener, Arc::new(proxy::DohResolver::new())));
                port
            });
            let state = AppState {
                copied: Arc::default(),
                pending_login: Mutex::new(None),
                sync_host: Mutex::new(None),
                extensions: extensions::Store::new(&data_dir),
                extensions_on: cfg!(windows) && data_dir.join("extensions.on").exists(),
                forms: Default::default(),
                downloads: Arc::new(Downloads::new(data_dir.join("downloads-cache"))),
                browser_args: browser_args(&data_dir, dpi_port),
                pulse: Arc::default(),
                #[cfg(windows)]
                watcher: Mutex::new(None),
                dpi_port,
                capture: Mutex::new(None),
                data_dir,
                portable,
                vault: Mutex::new(None),
                decoy_session: AtomicBool::new(false),
                watch: Default::default(),
                counted: Default::default(),
                quiet_notices: Default::default(),
                shield,
                filter_serial: AtomicU64::new(serial),
                pending_update: Mutex::new(None),
                panes: panes::Panes::default(),
            };
            build_main_window(app.handle(), &state)?;
            app.manage(state);
            network::start(app.handle());
            usbkey::start(app.handle());
            spawn_background_updates(app.handle().clone());
            Ok(())
        })
        .invoke_handler(only_the_shell(handlers()))
        .build(tauri::generate_context!())
        .expect("KUZGUN failed to start")
        .run(|app, event| match event {
            // An extension window must not keep KUZGUN running once its own window is gone.
            tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } if label == panes::MAIN_LABEL => {
                extensions::close_popup(app);
            }
            // Unsaved downloads and copied secrets do not outlive the session.
            tauri::RunEvent::Exit => {
                if let Some(state) = app.try_state::<AppState>() {
                    state.keep_blocked_count();
                    state.copied.wipe();
                    state.downloads.wipe();
                }
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_new_blocks_are_added_to_the_day() {
        assert_eq!(unwritten(10, 4), 6);
        assert_eq!(unwritten(4, 4), 0);
        // The counters were cleared in between.
        assert_eq!(unwritten(3, 40), 3);
    }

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
    fn prefetch_only_resolves_public_domain_names() {
        assert_eq!(prefetch_target("https://www.example.org/a?b"), Some(("www.example.org".into(), 443)));
        assert_eq!(prefetch_target("http://example.org:8080/"), Some(("example.org".into(), 8080)));
        for bad in ["https://localhost/", "https://127.0.0.1/", "https://[::1]/", "https://intranet/", "https://nas.local/", "file:///x", "ftp://a.com/", "nope"] {
            assert_eq!(prefetch_target(bad), None, "{bad}");
        }
    }

    #[test]
    fn third_party_cookies_are_blocked_unless_the_user_allowed_them() {
        let dir = std::env::temp_dir().join(format!("kuzgun-args-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        set_marker(&dir.join("cookies.allow"), false);
        assert!(browser_args(&dir, None).contains(BLOCK_3P_COOKIES_ARG));
        set_marker(&dir.join("cookies.allow"), true);
        assert!(!browser_args(&dir, None).contains(BLOCK_3P_COOKIES_ARG));
        assert!(browser_args(&dir, None).starts_with(BASE_BROWSER_ARGS));
        assert!(!browser_args(&dir, None).contains("proxy"), "no proxy unless switched on");
        let proxied = browser_args(&dir, Some(5151));
        assert!(proxied.contains("--proxy-server=http://127.0.0.1:5151") && proxied.contains("--disable-quic"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn default_core_pubkey_is_well_formed() {
        assert!(pubkey_from_b64(CORE_UPDATE_PUBKEY_B64).is_ok());
    }
}
