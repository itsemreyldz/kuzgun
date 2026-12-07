//! Power tools: bookmark import, QR bridge, OCR, forced dark mode, hardware
//! profile, game mode and the network switch. Each one runs only when called.

use crate::{gamer, ocr, panes, AppState, CmdError, CmdResult, VaultView};
use core_vault::{
    identity::{self, HardwareProfile},
    import::{self, ImportReport, Imported},
};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, State};

const EVT_GAME: &str = "kuzgun://game";
pub const MAX_CLIPBOARD_CHARS: usize = 100_000;
const MAX_QR_BYTES: usize = 2000;
#[cfg(windows)]
const ENGINE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

// ───────────────────────────── bookmark import ─────────────────────────────

/// `(id, name, profile folder below %LOCALAPPDATA%)`.
const BROWSERS: [(&str, &str, &[&str]); 3] = [
    ("chrome", "Chrome", &["Google", "Chrome", "User Data"]),
    ("edge", "Edge", &["Microsoft", "Edge", "User Data"]),
    ("brave", "Brave", &["BraveSoftware", "Brave-Browser", "User Data"]),
];

#[derive(Debug, Serialize)]
pub struct ImportSource {
    id: &'static str,
    name: &'static str,
    bookmarks: usize,
}

// Test builds only ever see fixtures, never the real browsers on this PC.
#[cfg(feature = "e2e")]
fn local_app_data() -> Option<PathBuf> {
    std::env::var_os("KUZGUN_E2E_IMPORT_ROOT").map(PathBuf::from)
}

#[cfg(not(feature = "e2e"))]
fn local_app_data() -> Option<PathBuf> {
    if cfg!(windows) {
        std::env::var_os("LOCALAPPDATA").map(PathBuf::from)
    } else {
        None
    }
}

/// Every bookmark of every profile of one browser. Only the bookmark files are opened.
fn read_browser(base: &Path, folder: &[&str]) -> Vec<Imported> {
    let user_data = folder.iter().fold(base.to_path_buf(), |p, part| p.join(part));
    let Ok(entries) = std::fs::read_dir(&user_data) else { return Vec::new() };
    let mut profiles: Vec<PathBuf> = entries
        .flatten()
        .filter(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            name == "Default" || name.starts_with("Profile ")
        })
        .map(|e| e.path())
        .collect();
    profiles.sort();
    profiles
        .iter()
        .flat_map(|p| [p.join("Bookmarks"), p.join("AccountBookmarks")])
        .filter(|f| f.metadata().is_ok_and(|m| m.is_file() && m.len() <= import::MAX_FILE_BYTES))
        .filter_map(|f| std::fs::read(f).ok())
        .filter_map(|bytes| import::parse_chromium(&bytes).ok())
        .flatten()
        .collect()
}

#[tauri::command]
pub async fn import_sources() -> CmdResult<Vec<ImportSource>> {
    let Some(base) = local_app_data() else { return Ok(Vec::new()) };
    Ok(BROWSERS
        .iter()
        .map(|(id, name, folder)| {
            // Only web addresses can be imported, so only they are counted.
            let web = |i: &Imported| i.url.starts_with("https://") || i.url.starts_with("http://");
            ImportSource { id, name, bookmarks: read_browser(&base, folder).iter().filter(|i| web(i)).count() }
        })
        .filter(|s| s.bookmarks > 0)
        .collect())
}

#[derive(Serialize)]
pub struct ImportResult {
    report: ImportReport,
    view: VaultView,
}

#[tauri::command]
pub async fn import_bookmarks(state: State<'_, AppState>, sources: Vec<String>) -> CmdResult<ImportResult> {
    let base = local_app_data().ok_or_else(|| CmdError::new("not_found", "no browser data"))?;
    let found: Vec<(&str, Vec<Imported>)> = BROWSERS
        .iter()
        .filter(|(id, ..)| sources.iter().any(|s| s == id))
        .map(|(_, name, folder)| (*name, read_browser(&base, folder)))
        .collect();
    let (report, view) = state.edit(|data| {
        let mut total = ImportReport::default();
        for (name, items) in &found {
            total.absorb(import::merge(data, name, items, crate::now_ms()));
        }
        Ok(total)
    })?;
    Ok(ImportResult { report, view })
}

// ───────────────────────────── QR bridge ─────────────────────────────

#[derive(Debug, Serialize)]
pub struct QrMatrix {
    size: usize,
    /// One string of `0` / `1` per row.
    rows: Vec<String>,
}

pub fn qr_matrix(text: &str) -> Result<QrMatrix, &'static str> {
    if text.is_empty() {
        return Err("nothing to encode");
    }
    if text.len() > MAX_QR_BYTES {
        return Err("text is too long for a QR code");
    }
    let code = qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::M)
        .map_err(|_| "text is too long for a QR code")?;
    let size = code.width();
    let rows = code
        .to_colors()
        .chunks(size)
        .map(|row| row.iter().map(|c| if *c == qrcode::Color::Dark { '1' } else { '0' }).collect())
        .collect();
    Ok(QrMatrix { size, rows })
}

/// Encoded on the device; the text is not sent anywhere.
#[tauri::command]
pub fn qr_code(text: String) -> CmdResult<QrMatrix> {
    qr_matrix(&text).map_err(|m| CmdError::new("invalid_input", m))
}

// ───────────────────────────── clipboard ─────────────────────────────

/// Test builds keep what would go to the clipboard in memory, so a test run never
/// overwrites the user's clipboard.
#[cfg(feature = "e2e")]
use arboard as _;
#[cfg(feature = "e2e")]
pub static TEST_CLIPBOARD: parking_lot::Mutex<String> = parking_lot::Mutex::new(String::new());

/// Lets a test read the clipboard after the process that wrote it has ended.
#[cfg(feature = "e2e")]
fn mirror_test_clipboard(text: &str) {
    if let Some(path) = std::env::var_os("KUZGUN_E2E_CLIPBOARD_FILE") {
        let _ = std::fs::write(path, text);
    }
}

pub fn clipboard_set(text: &str) -> CmdResult<()> {
    #[cfg(feature = "e2e")]
    {
        *TEST_CLIPBOARD.lock() = text.to_string();
        mirror_test_clipboard(text);
        Ok(())
    }
    #[cfg(not(feature = "e2e"))]
    {
        arboard::Clipboard::new()
            .and_then(|mut c| c.set_text(text))
            .map_err(|e| CmdError::new("io", e.to_string()))
    }
}

/// A password or one-time code: kept out of Windows' clipboard history and cloud clipboard.
pub fn clipboard_secret(text: &str) -> CmdResult<()> {
    #[cfg(all(windows, not(feature = "e2e")))]
    {
        use arboard::SetExtWindows;
        arboard::Clipboard::new()
            .and_then(|mut c| c.set().exclude_from_history().exclude_from_cloud().text(text))
            .map_err(|e| CmdError::new("io", e.to_string()))
    }
    #[cfg(not(all(windows, not(feature = "e2e"))))]
    {
        clipboard_set(text)
    }
}

pub fn clipboard_text() -> Option<String> {
    #[cfg(feature = "e2e")]
    {
        Some(TEST_CLIPBOARD.lock().clone())
    }
    #[cfg(not(feature = "e2e"))]
    {
        arboard::Clipboard::new().and_then(|mut c| c.get_text()).ok()
    }
}

pub fn clipboard_clear() {
    #[cfg(feature = "e2e")]
    {
        TEST_CLIPBOARD.lock().clear();
        mirror_test_clipboard("");
    }
    #[cfg(not(feature = "e2e"))]
    if let Ok(mut clipboard) = arboard::Clipboard::new() {
        let _ = clipboard.clear();
    }
}

#[tauri::command]
pub async fn clipboard_write(app: AppHandle, text: String) -> CmdResult<()> {
    if text.chars().count() > MAX_CLIPBOARD_CHARS {
        return Err(CmdError::new("invalid_input", "text too long"));
    }
    clipboard_set(&text)?;
    crate::pagetools::own_copy(&app, &text);
    Ok(())
}

// ───────────────────────────── page helpers ─────────────────────────────

fn page(app: &AppHandle, id: &str) -> CmdResult<tauri::Webview> {
    panes::webview(app, id).ok_or_else(|| CmdError::new("not_found", "the page is not open"))
}

/// Run `start` on the engine thread and wait for what it sends back.
#[cfg(windows)]
fn ask_engine<T: Send + 'static>(
    wv: &tauri::Webview,
    start: impl FnOnce(tauri::webview::PlatformWebview, std::sync::mpsc::Sender<T>) + Send + 'static,
) -> CmdResult<T> {
    let (tx, rx) = std::sync::mpsc::channel();
    wv.with_webview(move |platform| start(platform, tx)).map_err(CmdError::internal)?;
    rx.recv_timeout(ENGINE_TIMEOUT).map_err(|_| CmdError::new("engine", "the page did not answer"))
}

#[cfg(not(windows))]
fn windows_only<T>() -> CmdResult<T> {
    Err(CmdError::new("unsupported", "this tool is only available on Windows"))
}

/// The JSON result of a script run in a page's top document.
pub fn evaluate(wv: &tauri::Webview, script: String) -> CmdResult<String> {
    #[cfg(windows)]
    {
        ask_engine(wv, move |platform, tx| crate::webview2::evaluate(&platform, &script, tx))
    }
    #[cfg(not(windows))]
    {
        let _ = (wv, script);
        windows_only()
    }
}

/// One DevTools protocol call on a page; the JSON reply.
pub fn devtools(wv: &tauri::Webview, method: &'static str, params: String) -> CmdResult<String> {
    #[cfg(windows)]
    {
        ask_engine(wv, move |platform, tx| crate::webview2::devtools(&platform, method, &params, tx))?
            .map_err(|e| CmdError::new("engine", e))
    }
    #[cfg(not(windows))]
    {
        let _ = (wv, method, params);
        windows_only()
    }
}

// `ExecuteScript` counts as the user touching the page, which would let it open
// windows on its own. Anything KUZGUN runs by itself goes through the DevTools
// protocol instead, which grants nothing unless asked to.

fn runtime_params(script: &str, gesture: bool) -> String {
    serde_json::json!({ "expression": script, "returnByValue": true, "userGesture": gesture }).to_string()
}

/// The value of a script in a page's top document. `gesture` only for things the
/// user just asked for that the engine otherwise refuses.
pub fn evaluate_quietly(wv: &tauri::Webview, script: &str, gesture: bool) -> CmdResult<serde_json::Value> {
    let reply = devtools(wv, "Runtime.evaluate", runtime_params(script, gesture))?;
    let reply: serde_json::Value = serde_json::from_str(&reply).map_err(CmdError::internal)?;
    if !reply["exceptionDetails"].is_null() {
        return Err(CmdError::new("engine", "the page tool failed"));
    }
    Ok(reply["result"]["value"].clone())
}

/// Run a script without waiting; safe to call from an engine callback.
pub fn run_quietly(wv: &tauri::Webview, script: String) {
    #[cfg(windows)]
    {
        let params = runtime_params(&script, false);
        let _ = wv.with_webview(move |platform| {
            // Nobody waits for the answer.
            let (tx, _) = std::sync::mpsc::channel();
            crate::webview2::devtools(&platform, "Runtime.evaluate", &params, tx);
        });
    }
    #[cfg(not(windows))]
    {
        let _ = wv.eval(script);
    }
}

/// Save the page as a PDF at `path`.
pub fn print_pdf(wv: &tauri::Webview, path: &std::path::Path) -> CmdResult<()> {
    #[cfg(windows)]
    {
        let path = path.to_string_lossy().into_owned();
        let (tx, rx) = std::sync::mpsc::channel();
        wv.with_webview(move |platform| crate::webview2::print_pdf(&platform, &path, tx)).map_err(CmdError::internal)?;
        // A long article takes a while to lay out.
        match rx.recv_timeout(std::time::Duration::from_secs(60)) {
            Ok(true) => Ok(()),
            _ => Err(CmdError::new("engine", "the PDF could not be written")),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (wv, path);
        windows_only()
    }
}

/// The text selected in the page (empty if none).
#[tauri::command]
pub async fn pane_selection(app: AppHandle, id: String) -> CmdResult<String> {
    let wv = page(&app, &id)?;
    #[cfg(windows)]
    {
        let json = ask_engine(&wv, |platform, tx| {
            crate::webview2::evaluate(&platform, "String(window.getSelection?.() ?? '').slice(0, 2000)", tx);
        })?;
        Ok(serde_json::from_str(&json).unwrap_or_default())
    }
    #[cfg(not(windows))]
    {
        let _ = wv;
        windows_only()
    }
}

/// Switch forced dark mode for one tab. Answers `on`, `off` or `dark` (the page
/// already was dark).
#[tauri::command]
pub async fn pane_force_dark(app: AppHandle, state: State<'_, AppState>, id: String, on: bool) -> CmdResult<String> {
    state.panes.set_dark(&id, on)?;
    // A sleeping tab has no page yet; it is applied when the page is created.
    let Some(wv) = panes::webview(&app, &id) else { return Ok(if on { "on" } else { "off" }.into()) };
    #[cfg(windows)]
    {
        let pane = id.clone();
        let json = ask_engine(&wv, move |platform, tx| crate::webview2::set_force_dark(&platform, &pane, on, tx))?;
        Ok(serde_json::from_str(&json).unwrap_or_else(|_| "off".into()))
    }
    #[cfg(not(windows))]
    {
        wv.eval(core_vault::page_scripts::force_dark(on)).map_err(CmdError::internal)?;
        Ok(if on { "on" } else { "off" }.into())
    }
}

// ───────────────────────────── OCR ─────────────────────────────

/// Take a picture of the page (kept in RAM) and hand it to the selection screen.
#[tauri::command]
pub async fn ocr_capture(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<String> {
    let wv = page(&app, &id)?;
    #[cfg(windows)]
    {
        use base64::Engine;
        let png = ask_engine(&wv, |platform, tx| crate::webview2::capture_png(&platform, tx))?
            .map_err(|e| CmdError::new("engine", e))?;
        let url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png));
        *state.capture.lock() = Some(png);
        Ok(url)
    }
    #[cfg(not(windows))]
    {
        let _ = (wv, state);
        windows_only()
    }
}

/// Recognise the selected part, copy it to the clipboard and forget the picture.
#[tauri::command]
pub async fn ocr_read(state: State<'_, AppState>, region: ocr::Region, copy: Option<bool>) -> CmdResult<String> {
    let png = state.capture.lock().take().ok_or_else(|| CmdError::new("not_found", "no picture to read"))?;
    let text = tauri::async_runtime::spawn_blocking(move || ocr::read_text(&png, region))
        .await
        .map_err(CmdError::internal)?
        .map_err(|e| match e.as_str() {
            "no_ocr_language" => CmdError::new("no_ocr_language", e),
            _ => CmdError::new("ocr", e),
        })?;
    // The magic lens only translates; it leaves the clipboard alone.
    if copy.unwrap_or(true) && !text.trim().is_empty() {
        clipboard_set(&text)?;
    }
    Ok(text)
}

#[tauri::command]
pub fn ocr_discard(state: State<'_, AppState>) {
    *state.capture.lock() = None;
}

// ───────────────────────────── file windows ─────────────────────────────
// Test builds never open a system window: they take the path from
// `KUZGUN_E2E_PICK_DIR/pick.txt` (open) or write into that folder (save).

#[cfg(feature = "e2e")]
fn test_dir() -> Option<PathBuf> {
    std::env::var_os("KUZGUN_E2E_PICK_DIR").map(PathBuf::from)
}

#[cfg(feature = "e2e")]
fn test_pick() -> Option<PathBuf> {
    let text = std::fs::read_to_string(test_dir()?.join("pick.txt")).ok()?;
    Some(PathBuf::from(text.trim()))
}

#[cfg(not(feature = "e2e"))]
fn dialog(app: &AppHandle, title: &str) -> rfd::AsyncFileDialog {
    let dialog = rfd::AsyncFileDialog::new().set_title(title);
    match app.get_window("main") {
        Some(window) => dialog.set_parent(&window),
        None => dialog,
    }
}

pub async fn pick_file(app: &AppHandle, kind: &str, extensions: &[&str]) -> Option<PathBuf> {
    #[cfg(feature = "e2e")]
    {
        let _ = (app, kind, extensions);
        test_pick()
    }
    #[cfg(not(feature = "e2e"))]
    {
        dialog(app, kind).add_filter(kind, extensions).pick_file().await.map(|f| f.path().to_path_buf())
    }
}

pub async fn pick_folder(app: &AppHandle, title: &str) -> Option<PathBuf> {
    #[cfg(feature = "e2e")]
    {
        let _ = (app, title);
        test_pick()
    }
    #[cfg(not(feature = "e2e"))]
    {
        dialog(app, title).pick_folder().await.map(|f| f.path().to_path_buf())
    }
}

pub async fn pick_save(app: &AppHandle, name: &str, kind: &str, extension: &str) -> Option<PathBuf> {
    #[cfg(feature = "e2e")]
    {
        let _ = (app, kind, extension);
        test_dir().map(|d| d.join(name))
    }
    #[cfg(not(feature = "e2e"))]
    {
        dialog(app, kind).set_file_name(name).add_filter(kind, &[extension]).save_file().await.map(|f| f.path().to_path_buf())
    }
}

// ───────────────────────────── sharing ─────────────────────────────

const MAX_PICTURE_BYTES: usize = 40 * 1024 * 1024;
/// A page screenshot stops here; taller pages are cut.
const MAX_SHOT_HEIGHT: f64 = 16_000.0;

fn picture_kind(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some("jpg")
    } else if bytes.len() > 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

/// The visible part of a page, or all of it, as a PNG without any metadata.
#[tauri::command]
pub async fn pane_screenshot(app: AppHandle, id: String, full: bool) -> CmdResult<String> {
    let wv = page(&app, &id)?;
    let mut params = serde_json::json!({ "format": "png" });
    if full {
        let metrics: serde_json::Value =
            serde_json::from_str(&devtools(&wv, "Page.getLayoutMetrics", "{}".into())?).map_err(CmdError::internal)?;
        let size = &metrics["cssContentSize"];
        let width = size["width"].as_f64().unwrap_or(0.0);
        let height = size["height"].as_f64().unwrap_or(0.0).min(MAX_SHOT_HEIGHT);
        if width >= 1.0 && height >= 1.0 {
            params["captureBeyondViewport"] = true.into();
            params["clip"] = serde_json::json!({ "x": 0, "y": 0, "width": width, "height": height, "scale": 1 });
        }
    }
    let reply: serde_json::Value =
        serde_json::from_str(&devtools(&wv, "Page.captureScreenshot", params.to_string())?).map_err(CmdError::internal)?;
    reply["data"].as_str().map(str::to_string).ok_or_else(|| CmdError::new("engine", "no picture was taken"))
}

/// The address without its tracking identifiers.
#[tauri::command]
pub fn clean_link(url: String) -> String {
    core_vault::protect::clean_url(&url).unwrap_or(url)
}

/// Save a picture made by the UI; nothing, if the user closed the window.
#[tauri::command]
pub async fn save_image(app: AppHandle, name: String, data: String) -> CmdResult<Option<String>> {
    use base64::Engine;
    let invalid = || CmdError::new("invalid_input", "not a picture");
    if data.len() > MAX_PICTURE_BYTES / 3 * 4 {
        return Err(invalid());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| invalid())?;
    let kind = picture_kind(&bytes).ok_or_else(invalid)?;
    let name = safe_name(&name, kind);
    let Some(path) = pick_save(&app, &name, "Görsel", kind).await else { return Ok(None) };
    std::fs::write(&path, bytes).map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(Some(path.display().to_string()))
}

/// A file name made of the readable part of `name`.
pub fn safe_name(name: &str, extension: &str) -> String {
    let stem: String = name.chars().filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_')).take(80).collect();
    let stem = stem.trim();
    format!("{}.{extension}", if stem.is_empty() { "kuzgun" } else { stem })
}

// ───────────────────────────── hardware profile ─────────────────────────────

#[tauri::command]
pub fn identity_get(state: State<'_, AppState>) -> CmdResult<HardwareProfile> {
    state.with_vault(|v| Ok(HardwareProfile::from_seed(v.data().hardware_seed)))
}

/// A new profile is only worth something without the old cookies, so cookies,
/// storage and caches are cleared and every page is reopened.
#[tauri::command]
pub async fn identity_rotate(app: AppHandle, state: State<'_, AppState>) -> CmdResult<HardwareProfile> {
    let seed = identity::random_seed()?;
    state.edit(|d| {
        d.hardware_seed = seed;
        Ok(())
    })?;
    panes::clear_all_data(&app);
    panes::reset(&app, &state, None)?;
    Ok(HardwareProfile::from_seed(seed))
}

/// Close the native pages of `ids` (all if `None`); the next sync recreates them
/// with the current settings.
#[tauri::command]
pub async fn panes_reset(app: AppHandle, state: State<'_, AppState>, ids: Option<Vec<String>>) -> CmdResult<()> {
    panes::reset(&app, &state, ids)
}

// ───────────────────────────── game mode ─────────────────────────────

/// Tell the UI, and let paused downloads run again once the mode ends.
pub fn pulse_changed(app: &AppHandle) {
    let status = app.state::<AppState>().pulse.status();
    #[cfg(windows)]
    if !status.active {
        let _ = app.run_on_main_thread(crate::webview2::resume_all_downloads);
    }
    let _ = app.emit(EVT_GAME, status);
}

/// Run the full-screen watcher only while someone wants it.
pub fn watch_games(app: &AppHandle, state: &AppState, on: bool) {
    state.pulse.set_auto(on);
    #[cfg(windows)]
    {
        let mut watcher = state.watcher.lock();
        if !on {
            *watcher = None;
            state.pulse.set_detected(false);
        } else if watcher.is_none() {
            let app = app.clone();
            *watcher = gamer::Watcher::start(move |playing| {
                app.state::<AppState>().pulse.set_detected(playing);
                pulse_changed(&app);
            });
        }
    }
}

#[tauri::command]
pub fn game_status(state: State<'_, AppState>) -> gamer::PulseStatus {
    state.pulse.status()
}

#[tauri::command]
pub fn game_set_manual(app: AppHandle, state: State<'_, AppState>, on: bool) -> gamer::PulseStatus {
    state.pulse.set_manual(on);
    pulse_changed(&app);
    state.pulse.status()
}

// ───────────────────────────── network optimisation ─────────────────────────────

/// Whether the local proxy is in use by this run (a change needs a restart).
#[tauri::command]
pub fn dpi_running(state: State<'_, AppState>) -> bool {
    state.dpi_port.is_some()
}

#[tauri::command]
pub fn app_relaunch(app: AppHandle) {
    // Not `restart()`: called on the main thread it skips the exit event, and a copied
    // password would stay on the clipboard.
    app.request_restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_every_profile_of_a_browser_and_nothing_else() {
        let base = std::env::temp_dir().join(format!("kuzgun-import-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let user_data = base.join("Google").join("Chrome").join("User Data");
        let file = |url: &str| {
            format!(r#"{{"roots":{{"bookmark_bar":{{"type":"folder","children":[{{"type":"url","name":"n","url":"{url}"}}]}}}}}}"#)
        };
        for (profile, url) in [("Default", "https://a.example/"), ("Profile 2", "https://b.example/"), ("Guest Profile", "https://no.example/")] {
            std::fs::create_dir_all(user_data.join(profile)).unwrap();
            std::fs::write(user_data.join(profile).join("Bookmarks"), file(url)).unwrap();
        }
        std::fs::write(user_data.join("Default").join("AccountBookmarks"), file("https://c.example/")).unwrap();
        std::fs::write(user_data.join("Profile 2").join("AccountBookmarks"), "broken").unwrap();

        let urls: Vec<String> = read_browser(&base, BROWSERS[0].2).into_iter().map(|i| i.url).collect();
        assert_eq!(urls, ["https://a.example/", "https://c.example/", "https://b.example/"]);
        assert!(read_browser(&base, BROWSERS[1].2).is_empty(), "Edge is not installed here");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn qr_matrix_is_square_with_finder_patterns() {
        let qr = qr_matrix("https://kuzgun.invalid/").unwrap();
        assert_eq!(qr.rows.len(), qr.size);
        assert!(qr.rows.iter().all(|r| r.len() == qr.size));
        // The three finder squares start with seven dark modules.
        assert!(qr.rows[0].starts_with("1111111") && qr.rows[0].ends_with("1111111"));
        assert!(qr.rows[qr.size - 1].starts_with("1111111"));
        assert!(qr_matrix("").is_err());
        assert!(qr_matrix(&"x".repeat(MAX_QR_BYTES + 1)).is_err());
        assert!(qr_matrix(&"ş".repeat(500)).is_ok(), "Turkish text encodes as UTF-8");
    }
}
