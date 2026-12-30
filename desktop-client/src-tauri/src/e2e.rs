//! Test-only introspection, compiled in only with `--features e2e`.
//!
//! WebDriver can drive just the main webview, so the end-to-end suite asks the
//! shell what the *native* page webviews really look like: WebView2's own
//! `IsVisible`, `Bounds`, `Source` and `DocumentTitle`, not what we asked for.
//! Release builds do not contain any of this.

use crate::{CmdError, CmdResult};
use serde::Serialize;
use std::{sync::mpsc, time::Duration};
use tauri::{AppHandle, Manager};
use webview2_com::{
    CallDevToolsProtocolMethodCompletedHandler,
    Microsoft::Web::WebView2::Win32::{ICoreWebView2, ICoreWebView2_8},
};
use windows_core::{Interface, HSTRING};

// A page pane lives in its own container window inside the main window; WebView2's controller
// bounds are relative to that container (always 0,0), so position and visibility come from the
// container's real window state.
#[repr(C)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}
#[repr(C)]
struct Point {
    x: i32,
    y: i32,
}
#[link(name = "user32")]
extern "system" {
    fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
    fn IsWindowVisible(hwnd: isize) -> i32;
    fn GetParent(hwnd: isize) -> isize;
    fn ScreenToClient(hwnd: isize, point: *mut Point) -> i32;
    fn GetWindowDisplayAffinity(hwnd: isize, affinity: *mut u32) -> i32;
}

#[derive(Debug, Serialize)]
pub struct NativeView {
    pub label: String,
    pub visible: bool,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub url: String,
    pub title: String,
}

fn read_view(label: &str, wv: &tauri::Webview) -> Result<NativeView, String> {
    let (tx, rx) = mpsc::channel();
    let label_owned = label.to_string();
    wv.with_webview(move |platform| {
        let result = (|| -> Result<NativeView, String> {
            let controller = platform.controller();
            let mut controller_visible = Default::default();
            let mut container = Default::default();
            let core: ICoreWebView2 = unsafe {
                controller.IsVisible(&mut controller_visible).map_err(|e| e.to_string())?;
                controller.ParentWindow(&mut container).map_err(|e| e.to_string())?;
                controller.CoreWebView2().map_err(|e| e.to_string())?
            };
            let hwnd = container.0 as isize;
            let mut rect = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            let (origin, window_visible) = unsafe {
                if GetWindowRect(hwnd, &mut rect) == 0 {
                    return Err("GetWindowRect failed".into());
                }
                let mut origin = Point { x: rect.left, y: rect.top };
                ScreenToClient(GetParent(hwnd), &mut origin);
                (origin, IsWindowVisible(hwnd) != 0)
            };
            let mut src = Default::default();
            let mut title = Default::default();
            unsafe {
                core.Source(&mut src).map_err(|e| e.to_string())?;
                core.DocumentTitle(&mut title).map_err(|e| e.to_string())?;
            }
            Ok(NativeView {
                label: label_owned,
                // Visible only if both the container window and the WebView2 controller are shown.
                visible: window_visible && controller_visible.as_bool(),
                x: origin.x,
                y: origin.y,
                w: rect.right - rect.left,
                h: rect.bottom - rect.top,
                url: webview2_com::take_pwstr(src),
                title: webview2_com::take_pwstr(title),
            })
        })();
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(5)).map_err(|_| "webview did not answer".to_string())?
}

/// The window's display affinity as Windows reports it (0x11 = excluded from capture).
#[tauri::command]
pub fn e2e_capture_affinity(app: AppHandle, label: Option<String>) -> CmdResult<u32> {
    let window = app.get_window(label.as_deref().unwrap_or(crate::panes::MAIN_LABEL)).ok_or_else(|| CmdError::internal("no window"))?;
    let hwnd = window.hwnd().map_err(CmdError::internal)?.0 as isize;
    let mut affinity = 0u32;
    // SAFETY: our own window; the out-pointer lives across the call.
    if unsafe { GetWindowDisplayAffinity(hwnd, &mut affinity) } == 0 {
        return Err(CmdError::internal("GetWindowDisplayAffinity failed"));
    }
    Ok(affinity)
}

/// WebView2's own mute state of one page.
#[tauri::command]
pub async fn e2e_pane_muted(app: AppHandle, id: String) -> CmdResult<bool> {
    let wv = crate::panes::webview(&app, &id).ok_or_else(|| CmdError::internal(format!("no pane {id}")))?;
    let (tx, rx) = mpsc::channel();
    wv.with_webview(move |platform| {
        let mut muted = windows_core::BOOL::default();
        // SAFETY: `with_webview` runs on the thread that owns the controller.
        let _ = unsafe {
            platform.controller().CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_8>()).and_then(|core| core.IsMuted(&mut muted))
        };
        let _ = tx.send(muted.as_bool());
    })
    .map_err(|e| CmdError::internal(e.to_string()))?;
    rx.recv_timeout(Duration::from_secs(5)).map_err(|_| CmdError::internal("no answer"))
}

/// Every native webview (the shell UI as `main`, pages as `pane-<tab id>`), sorted by label.
#[tauri::command]
pub async fn e2e_views(app: AppHandle) -> CmdResult<Vec<NativeView>> {
    // A kept popup window that shows nothing is no menu.
    let mut labels: Vec<_> = app.webviews().into_iter().filter(|(label, _)| label != crate::popup::LABEL || !crate::popup::resting()).collect();
    labels.sort_by(|a, b| a.0.cmp(&b.0));
    labels
        .iter()
        .map(|(label, wv)| read_view(label, wv).map_err(|e| CmdError::internal(format!("{label}: {e}"))))
        .collect()
}

/// How long the main thread takes to run something handed to it right now, in microseconds.
/// A command that runs on that thread keeps every window and page waiting; this measures the wait.
#[tauri::command]
pub async fn e2e_main_ping(app: AppHandle) -> CmdResult<u64> {
    let started = std::time::Instant::now();
    let (done, reply) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let _ = done.send(());
    })
    .map_err(|e| CmdError::internal(e.to_string()))?;
    reply.await.map_err(|e| CmdError::internal(e.to_string()))?;
    Ok(started.elapsed().as_micros() as u64)
}

/// Run a script inside a page pane (to drive the same in-page code paths a real user triggers).
#[tauri::command]
pub async fn e2e_pane_eval(app: AppHandle, id: String, script: String) -> CmdResult<()> {
    let wv = app
        .get_webview(&format!("pane-{id}"))
        .ok_or_else(|| CmdError::internal(format!("no pane {id}")))?;
    wv.eval(script).map_err(|e| CmdError::internal(e.to_string()))
}

/// The JSON result of a script run inside a page pane.
#[tauri::command]
pub async fn e2e_pane_read(app: AppHandle, id: String, script: String) -> CmdResult<serde_json::Value> {
    let wv = crate::panes::webview(&app, &id).ok_or_else(|| CmdError::internal(format!("no pane {id}")))?;
    let (tx, rx) = mpsc::channel();
    wv.with_webview(move |platform| crate::webview2::evaluate(&platform, &script, tx))
        .map_err(|e| CmdError::internal(e.to_string()))?;
    let json = rx.recv_timeout(Duration::from_secs(10)).map_err(|_| CmdError::internal("no answer"))?;
    serde_json::from_str(&json).map_err(|e| CmdError::internal(e.to_string()))
}

/// The JSON result of a script run inside the popup window (menus and the palette live there).
#[tauri::command]
pub async fn e2e_popup_read(app: AppHandle, script: String) -> CmdResult<serde_json::Value> {
    let wv = app.get_webview(crate::popup::LABEL).filter(|_| !crate::popup::resting()).ok_or_else(|| CmdError::internal("no popup"))?;
    let (tx, rx) = mpsc::channel();
    wv.with_webview(move |platform| crate::webview2::evaluate(&platform, &script, tx))
        .map_err(|e| CmdError::internal(e.to_string()))?;
    let json = rx.recv_timeout(Duration::from_secs(10)).map_err(|_| CmdError::internal("no answer"))?;
    serde_json::from_str(&json).map_err(|e| CmdError::internal(e.to_string()))
}

/// As if a second start of KUZGUN had passed these arguments on. Returns whether the main window came forward.
#[tauri::command]
pub fn e2e_handed(app: AppHandle, arguments: Vec<String>) -> bool {
    let line = std::iter::once("kuzgun.exe".to_string()).chain(arguments).collect();
    crate::local_files::received_while_running(&app, line, std::path::Path::new("."))
}

/// The JSON result of a script run in the bar of the small window.
#[tauri::command]
pub async fn e2e_small_read(app: AppHandle, script: String) -> CmdResult<serde_json::Value> {
    let wv = app.get_webview(crate::small::LABEL).ok_or_else(|| CmdError::internal("no small window"))?;
    let (tx, rx) = mpsc::channel();
    wv.with_webview(move |platform| crate::webview2::evaluate(&platform, &script, tx))
        .map_err(|e| CmdError::internal(e.to_string()))?;
    let json = rx.recv_timeout(Duration::from_secs(10)).map_err(|_| CmdError::internal("no answer"))?;
    serde_json::from_str(&json).map_err(|e| CmdError::internal(e.to_string()))
}

/// Pretend the network in use is (or is not) open to anyone.
#[tauri::command]
pub fn e2e_network(app: AppHandle, open: bool) {
    crate::network::TEST_OPEN_WIFI.store(open, std::sync::atomic::Ordering::SeqCst);
    crate::network::refresh(&app);
}

/// Send the window what Windows sends after a drive came or went, so the real
/// message hook is what reacts.
#[tauri::command]
pub fn e2e_usb_changed(app: AppHandle) -> CmdResult<()> {
    #[cfg(windows)]
    {
        use windows::Win32::{
            Foundation::{HWND, LPARAM, WPARAM},
            UI::WindowsAndMessaging::SendMessageW,
        };
        let window = app.get_window("main").ok_or_else(|| CmdError::new("not_found", "no window"))?;
        let hwnd = HWND(window.hwnd().map_err(CmdError::internal)?.0);
        // SAFETY: our own window; the message carries no pointer.
        unsafe { SendMessageW(hwnd, 0x0219, Some(WPARAM(0x8004)), Some(LPARAM(0))) };
    }
    Ok(())
}

/// What the app last put on the (in-memory test) clipboard.
#[tauri::command]
pub fn e2e_clipboard() -> String {
    crate::clipboard::PRETEND.lock().clone()
}

/// Deliver a trusted key press to one page pane through the engine's own input
/// pipeline (never through the operating system, so no other window can receive it).
#[tauri::command]
pub async fn e2e_pane_key(
    app: AppHandle,
    id: String,
    key: String,
    vk: u32,
    ctrl: bool,
    shift: bool,
    alt: Option<bool>,
) -> CmdResult<()> {
    let wv = app
        .get_webview(&format!("pane-{id}"))
        .ok_or_else(|| CmdError::internal(format!("no pane {id}")))?;
    let modifiers = if alt == Some(true) { 1 } else { 0 } | if ctrl { 2 } else { 0 } | if shift { 8 } else { 0 };
    let events: Vec<String> = ["rawKeyDown", "keyUp"]
        .iter()
        .map(|kind| {
            serde_json::json!({ "type": kind, "modifiers": modifiers, "key": key, "windowsVirtualKeyCode": vk })
                .to_string()
        })
        .collect();
    wv.set_focus().map_err(|e| CmdError::internal(e.to_string()))?;
    wv.with_webview(move |platform| {
        // SAFETY: `with_webview` runs on the thread that owns the controller.
        if let Ok(core) = unsafe { platform.controller().CoreWebView2() } {
            for params in events {
                let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(())));
                let _ = unsafe {
                    core.CallDevToolsProtocolMethod(&HSTRING::from("Input.dispatchKeyEvent"), &HSTRING::from(params), &done)
                };
            }
        }
    })
    .map_err(|e| CmdError::internal(e.to_string()))
}

/// What other software would do: replace the clipboard behind KUZGUN's back.
#[tauri::command]
pub fn e2e_set_clipboard(text: String) {
    *crate::clipboard::PRETEND.lock() = text;
}

/// A DevTools protocol call on one page: real mouse, keyboard and user gestures.
#[tauri::command]
pub async fn e2e_pane_cdp(app: AppHandle, id: String, method: String, params: serde_json::Value) -> CmdResult<serde_json::Value> {
    let wv = crate::panes::webview(&app, &id).ok_or_else(|| CmdError::new("not_found", "no such pane"))?;
    let (tx, rx) = mpsc::channel();
    let params = params.to_string();
    wv.with_webview(move |platform| crate::webview2::devtools(&platform, &method, &params, tx))
        .map_err(|e| CmdError::internal(e.to_string()))?;
    let reply = rx
        .recv_timeout(Duration::from_secs(10))
        .map_err(|_| CmdError::new("engine", "the page did not answer"))?
        .map_err(|e| CmdError::new("engine", e))?;
    Ok(serde_json::from_str(&reply).unwrap_or_default())
}

/// Entries KUZGUN added to the last right-click menu (the menu itself is not shown).
pub static MENU: parking_lot::Mutex<Vec<String>> = parking_lot::Mutex::new(Vec::new());
/// What was under the cursor for that menu.
pub static CLICKED: parking_lot::Mutex<String> = parking_lot::Mutex::new(String::new());

#[tauri::command]
pub fn e2e_menu() -> Vec<String> {
    MENU.lock().clone()
}

#[tauri::command]
pub fn e2e_menu_pick(app: AppHandle, id: String, action: String) {
    let value = if action == "hide" { String::new() } else { CLICKED.lock().clone() };
    crate::panes::announce_menu(&app, &id, &action, value);
}

/// The tray cannot be clicked through WebDriver: run one of its entries.
#[tauri::command]
pub fn e2e_tray(app: AppHandle, id: String) -> CmdResult<()> {
    if app.tray_by_id(crate::tray::ID).is_none() {
        return Err(CmdError::new("internal", "no tray icon"));
    }
    crate::tray::act(&app, &id);
    Ok(())
}

/// The process whose window is in front; 0 while the foreground is changing hands.
fn front_process() -> u32 {
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    let mut owner = 0u32;
    // SAFETY: a plain query; a missing window leaves `owner` at zero.
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut owner)) };
    owner
}

/// Writes what happened to a menu, and who was in front at that moment, to the file named by `KUZGUN_E2E_MENU_LOG`.
pub fn note_menu(what: &str) {
    use std::io::Write;
    let Some(path) = std::env::var_os("KUZGUN_E2E_MENU_LOG") else { return };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{now} {what} front={} own={} idle={}", front_process(), std::process::id(), crate::research::idle_ms());
    }
}

/// The long WebDriver run shares the desktop with whoever is using the computer. With
/// `KUZGUN_E2E_KEEP_MENUS` a menu outlives another *program* coming to the front; turning to
/// KUZGUN itself still closes it. The rule for users is tested without the switch (zu-front).
pub fn keeps_menus() -> bool {
    let owner = front_process();
    std::env::var_os("KUZGUN_E2E_KEEP_MENUS").is_some() && owner != 0 && owner != std::process::id()
}

/// A real Ctrl+key press into a page: the engine's own shortcut hook sees only those.
/// Refused unless KUZGUN is in front, so the press cannot land in another program.
#[tauri::command]
pub async fn e2e_ctrl_press(app: AppHandle, id: String, vk: u8) -> CmdResult<()> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYEVENTF_KEYUP, VK_CONTROL};
    let wv = app.get_webview(&format!("pane-{id}")).ok_or_else(|| CmdError::internal("no pane"))?;
    crate::launcher::show_main(&app);
    wv.set_focus().map_err(CmdError::internal)?;
    std::thread::sleep(Duration::from_millis(300));
    if front_process() != std::process::id() {
        return Err(CmdError::internal("KUZGUN is not in front"));
    }
    // SAFETY: plain key events.
    unsafe {
        keybd_event(VK_CONTROL.0 as u8, 0, Default::default(), 0);
        keybd_event(vk, 0, Default::default(), 0);
        keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
        keybd_event(VK_CONTROL.0 as u8, 0, KEYEVENTF_KEYUP, 0);
    }
    Ok(())
}

/// No test can publish a signed release: say that one is waiting.
#[tauri::command]
pub fn e2e_update(app: AppHandle, version: String, notes: String, ready: Option<bool>) {
    crate::updates::center::pretend(&app, version, notes, ready.unwrap_or(true));
}

/// As if this vault had just come from 2.x.
#[tauri::command]
pub fn e2e_from_two(state: tauri::State<'_, crate::AppState>) -> CmdResult<()> {
    state.edit(|d| {
        d.whats_new = true;
        Ok(())
    })?;
    Ok(())
}

/// What going back to 2.0.1 does to the vault, without the signed download before it.
#[tauri::command]
pub fn e2e_go_back(app: AppHandle, state: tauri::State<'_, crate::AppState>) -> CmdResult<bool> {
    crate::vault_commands::vault_lock(app.clone(), app.state::<crate::AppState>());
    Ok(core_vault::rollback::prepare(&state.vault_dir(), 15, core_vault::migrator::CURRENT_SCHEMA)?)
}

/// What KUZGUN does when its window comes to the front; the test must not take the front from the person.
#[tauri::command]
pub fn e2e_came_forward(app: AppHandle) {
    crate::drawing::came_forward(&app);
}

/// Windows cannot be made to run out of memory in a test: say that it has.
#[tauri::command]
pub fn e2e_pressure(app: AppHandle, over: Option<bool>) {
    crate::governor::tell(&app, over != Some(true));
}

/// Break the program outside Rust's own checks, as a faulty driver or library would.
#[tauri::command]
pub fn e2e_break() {
    #[link(name = "kernel32")]
    extern "system" {
        fn RaiseException(code: u32, flags: u32, count: u32, arguments: *const usize);
    }
    // SAFETY: ends the process, which is what is asked for.
    unsafe { RaiseException(0xC000_0005, 1, 0, std::ptr::null()) };
}

/// Keep KUZGUN's own screen busy for a while and press on it meanwhile. Without a DevTools connection: the engine
/// reports no freeze of a page that is being debugged.
#[tauri::command]
pub async fn e2e_freeze_interface(app: AppHandle, seconds: u64) -> CmdResult<()> {
    let main = app.get_webview(crate::panes::MAIN_LABEL).ok_or_else(|| CmdError::internal("no interface"))?;
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(1));
        let _ = main.eval(format!("setTimeout(() => {{ const end = Date.now() + {seconds}000; while (Date.now() < end); }})"));
        for n in 0..seconds {
            std::thread::sleep(Duration::from_secs(1));
            let kind = if n % 2 == 0 { "mousePressed" } else { "mouseReleased" };
            let _ = main.with_webview(move |platform| {
                let params = serde_json::json!({ "type": kind, "x": 5, "y": 300, "button": "left", "clickCount": 1 }).to_string();
                crate::webview2::devtools(&platform, "Input.dispatchMouseEvent", &params, mpsc::channel().0);
            });
        }
    });
    Ok(())
}

/// Close KUZGUN in the ordinary way.
#[tauri::command]
pub fn e2e_exit(app: AppHandle) {
    app.exit(0);
}

/// Open or close the quick bar the way its keys do, whoever holds the keys on this computer.
#[tauri::command]
pub async fn e2e_launcher_toggle(app: AppHandle) {
    crate::launcher::toggle(&app);
}

/// Press the quick bar's keys as a keyboard would. Only while KUZGUN holds them, so that the
/// press cannot land in another program.
#[tauri::command]
pub fn e2e_launcher_keys() -> CmdResult<()> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYEVENTF_KEYUP, MOD_ALT, MOD_CONTROL, MOD_SHIFT, VK_CONTROL, VK_MENU, VK_SHIFT};
    let held = crate::launcher::held().and_then(|keys| crate::launcher::parse(&keys));
    let Some((mods, vk)) = held else {
        return Err(CmdError::new("internal", "the shortcut is not registered"));
    };
    let mut keys: Vec<u8> = [(MOD_CONTROL, VK_CONTROL), (MOD_ALT, VK_MENU), (MOD_SHIFT, VK_SHIFT)].iter().filter(|(flag, _)| mods.contains(*flag)).map(|(_, key)| key.0 as u8).collect();
    keys.push(vk as u8);
    // SAFETY: plain key events, every key let go again.
    unsafe {
        keys.iter().for_each(|key| keybd_event(*key, 0, Default::default(), 0));
        keys.iter().rev().for_each(|key| keybd_event(*key, 0, KEYEVENTF_KEYUP, 0));
    }
    Ok(())
}
