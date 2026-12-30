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
    summarize::{fetch_summary, summarize_extract, Extract, PageSummary, EXTRACT_JS},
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

mod addons;
mod appearance;
mod autolock;
mod agent;
mod alias;
mod backup;
mod bag;
mod daily;
mod devtools_desk;
mod documents;
mod downloads;
mod drawing;
mod extensions;
mod fetching;
mod gamer;
mod governor;
mod guards;
mod guest;
mod health;
mod hello;
mod holding;
#[cfg(windows)]
#[cfg_attr(feature = "e2e", allow(dead_code))]
mod biometric;
mod launcher;
mod local_ai;
mod last_run;
mod local_files;
mod media;
mod station;
mod studio;
#[cfg(windows)]
mod system_log;
#[cfg(windows)]
mod last_words;
mod ocr;
mod pagetools;
mod pairing;
mod containers;
mod home;
mod identity;
mod mesh;
mod mini;
mod model_hub;
mod nearby;
mod network;
mod notices;
mod moving;
mod panes;
mod passkeys;
mod recall;
mod research;
mod passwords;
mod popup;
mod phone;
mod proof;
mod proxy;
mod sandbox;
mod sdk;
mod shares;
mod shelf;
mod shell_icons;
mod shortcuts;
mod shred;
mod site_control;
mod small;
mod tint;
mod tools;
mod trail;
mod tray;
mod vault_records;
mod usage;
mod usbkey;
mod wall;
mod capsules;
mod clipboard;
mod closing;
mod comeback;
mod everyday;
mod wallpaper;
mod watcher;
#[cfg(windows)]
mod webview2;

#[cfg(feature = "e2e")]
mod e2e;

use downloads::{sha256_of, DownloadItem, DownloadState, Downloads};

mod page_commands;
mod updates;
mod vault_commands;
use {page_commands::*, updates::*, vault_commands::*};
mod window;
use window::*;
mod registry;
mod rescue;
use registry::*;

const FIRST_CHECK_DELAY: Duration = Duration::from_secs(20);
const BETA_MARKER: &str = "beta.on";
/// Which version ran before this one (`core_vault::rollback`).
const VERSIONS_FILE: &str = "versions.json";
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
        match &e {
            CoreError::Json(_) | CoreError::Migration(_) => Self::new(e.code(), "invalid stored data"),
            CoreError::Io(_) => Self::new(e.code(), "storage operation failed"),
            _ => Self::new(e.code(), e.to_string()),
        }
    }
}

// ───────────────────────────── state ─────────────────────────────

struct AppState {
    data_dir: PathBuf,
    /// Where KUZGUN's lasting data is; the same folder, except for a guest.
    home_dir: PathBuf,
    portable: bool,
    /// A temporary session apart from the vault (`guest.rs`).
    guest: bool,
    vault: Mutex<Option<Vault>>,
    vault_epoch: AtomicU64,
    transitioning: AtomicBool,
    /// The open vault is the second, decoy one.
    decoy_session: AtomicBool,
    watch: watcher::WatchState,
    research: research::ResearchState,
    /// Blocked requests already written to the vault's daily totals.
    counted: std::sync::atomic::AtomicU64,
    /// Desktop notifications are held back (ambient mode or digital sunset).
    quiet_notices: std::sync::atomic::AtomicBool,
    shield: Arc<Shield>,
    filter_serial: AtomicU64,
    updates: updates::center::Center,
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
    /// The engine keeps its files beside ours instead of in Windows' usual place.
    fn own_engine_folder(&self) -> bool {
        self.portable || self.guest
    }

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
        self.downloads.set_limit(u64::from(s.download_limit_kbps) * 1024);
        self.shield.set_enabled(s.shield_enabled);
        shortcuts::choose(&s.shortcuts);
        self.panes.guards.set(s.strip_tracking, s.lookalike_warning);
        self.panes.guards.set_public_shield(s.public_wifi_shield);
        self.panes.guards.set_rules(s.site_rules.clone());
        set_marker(&self.data_dir.join("auto_update.off"), !s.auto_update);
        set_marker(&self.data_dir.join(BETA_MARKER), s.beta_channel);
        updates::center::mirror(&self.data_dir, s);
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

    /// A change meant to remove traces: older copies of the vault must not keep them.
    fn erase(&self, f: impl FnOnce(&mut VaultData)) -> CmdResult<VaultView> {
        self.with_vault(|v| {
            f(v.data_mut());
            v.forget_older_copies()?;
            Ok(view(v))
        })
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
        // The engine ignores Chrome's `--force-` spelling of this switch (see zn-tunnel).
        args.push_str(" --webrtc-ip-handling-policy=default_public_interface_only");
    }
    // Test builds record from a synthetic microphone, never the real one, and a
    // screen capture gets KUZGUN's own test window, never the real screen.
    #[cfg(feature = "e2e")]
    {
        args.push_str(" --use-fake-device-for-media-stream=display-media-type=browser");
        if std::env::var_os("KUZGUN_E2E_CHECK_PERMISSIONS").is_none() {
            args.push_str(" --use-fake-ui-for-media-stream");
        }
    }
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
    holding::sweep_soon(app);
    emit_coalesced(app, &PENDING, EVT_DOWNLOADS);
}

#[derive(Serialize)]
struct VaultView {
    data: VaultData,
    generation: u64,
    recovered: bool,
    /// Set when neither slot could be read and a snapshot from this moment was used.
    restored_from: Option<u64>,
    migrated_from: Option<u32>,
    key_locked: bool,
}

fn view(v: &Vault) -> VaultView {
    VaultView {
        // Saved logins stay in Rust.
        data: v.data().public_view(),
        generation: v.generation(),
        recovered: v.recovered(),
        restored_from: v.restored_from(),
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
fn navigation_allowed(url: &Url, dev: bool) -> bool {
    if !url.username().is_empty() || url.password().is_some() || !matches!(url.path(), "/" | "/index.html") {
        return false;
    }
    match (url.scheme(), url.host_str(), url.port()) {
        ("http", Some("localhost"), Some(5173)) => dev,
        ("http", Some("tauri.localhost"), None) if cfg!(windows) => !dev,
        ("tauri", Some("localhost"), None) if !cfg!(windows) => !dev,
        _ => false,
    }
}

// ───────────────────────────── app / vault commands ─────────────────────────────

fn shell_command(from: &str, command: &str) -> bool {
    from == "main"
        || (from == launcher::LABEL && matches!(command,
            "spotlight_context" | "spotlight_search" | "spotlight_open" | "spotlight_notes"
            | "spotlight_run" | "spotlight_copy" | "spotlight_ai" | "spotlight_fit" | "spotlight_close"))
        || (from == popup::LABEL && popup::may_call(command))
        || (from == small::LABEL && small::may_call(command))
}

/// Commands are for the shell UI. Page and extension webviews already have no
/// capability; this refuses them again at the door.
fn only_the_shell(
    handler: impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    move |invoke| {
        let from = invoke.message.webview_ref().label();
        // The launcher and popup windows may call their own commands and nothing else, and a guest
        // nothing that belongs to the owner.
        if !shell_command(from, invoke.message.command()) || (guest::requested() && !guest::may_call(invoke.message.command())) {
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
    // A guest runs beside the owner's window.
    if guest::requested() {
        return builder;
    }
    builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
        if local_files::received_while_running(app, args, Path::new(&cwd)) {
            launcher::show_main(app);
        }
    }))
}

fn main() {
    if shell_icons::asked() || guest::cleaned() {
        return;
    }
    local_files::receive(std::env::args_os().map(|a| a.to_string_lossy().into_owned()), &std::env::current_dir().unwrap_or_default());
    single_instance(tauri::Builder::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(notices::init())
        .setup(|app| {
            let (home_dir, portable) = resolve_data_dir(app.handle())?;
            std::fs::create_dir_all(&home_dir)?;
            let guest = guest::requested();
            let guests = if portable { home_dir.clone() } else { app.path().app_local_data_dir()? };
            let data_dir = if guest { guest::begin(&guests, &home_dir)? } else { home_dir.clone() };
            std::thread::spawn(move || guest::tidy(&guests));
            daily::recover_decoy_swap(&data_dir)?;
            drawing::apply(&data_dir);
            identity::begin(&data_dir, portable);
            health::watch_for_crashes(data_dir.clone());
            updates::note_version(&data_dir);
            shell_icons::after_update(&data_dir, portable || guest);
            containers::tidy_at_start(&data_dir);
            if let Ok(code) = std::fs::read_to_string(data_dir.join(LANGUAGE_FILE)) {
                core_vault::lang::set(code.trim());
            }
            let shield = Arc::new(Shield::with_defaults());
            let serial = load_persisted_filters(&shield, &home_dir);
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
                downloads: Arc::new(Downloads::for_profile(&data_dir)),
                browser_args: browser_args(&data_dir, dpi_port),
                pulse: Arc::default(),
                #[cfg(windows)]
                watcher: Mutex::new(None),
                dpi_port,
                capture: Mutex::new(None),
                data_dir,
                home_dir,
                portable,
                guest,
                vault: Mutex::new(None),
                vault_epoch: AtomicU64::new(0),
                transitioning: AtomicBool::new(false),
                decoy_session: AtomicBool::new(false),
                watch: Default::default(),
                research: Default::default(),
                counted: Default::default(),
                quiet_notices: Default::default(),
                shield,
                filter_serial: AtomicU64::new(serial),
                updates: Default::default(),
                panes: panes::Panes::default(),
            };
            build_main_window(app.handle(), &state)?;
            app.manage(state);
            network::start(app.handle());
            governor::start(app.handle());
            if guest {
                return Ok(());
            }
            // A desktop without a notification area still gets its browser.
            if let Err(e) = tray::start(app.handle()) {
                eprintln!("no tray icon: {e}");
            }
            usbkey::start(app.handle());
            updates::center::spawn_background_updates(app.handle().clone());
            Ok(())
        })
        .invoke_handler(only_the_shell(handlers()))
        .build(tauri::generate_context!())
        .expect("KUZGUN failed to start")
        .run(|app, event| match event {
            // An extension window must not keep KUZGUN running once its own window is gone.
            tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } if label == panes::MAIN_LABEL => {
                extensions::close_popup(app);
                launcher::close(app);
                popup::end(app);
                small::close(app);
            }
            tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Focused(true), .. } if label == panes::MAIN_LABEL => drawing::came_forward(app),
            tauri::RunEvent::Exit => leaving(app),
            _ => {}
        });
}

/// Unsaved downloads and copied secrets do not outlive the session. Installing an update
/// ends the process without an exit event, so the updater calls this too.
fn leaving(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        state.keep_blocked_count();
        last_run::end(&state.data_dir);
        state.copied.wipe();
        model_hub::stop();
        state.downloads.wipe();
        guest::end(&state);
    }
}

#[cfg(test)]
mod tests;
