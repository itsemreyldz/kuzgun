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
pub fn e2e_capture_affinity(app: AppHandle) -> CmdResult<u32> {
    let window = app.get_window(crate::panes::MAIN_LABEL).ok_or_else(|| CmdError::internal("no window"))?;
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
    let mut labels: Vec<_> = app.webviews().into_iter().collect();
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
    let wv = app.get_webview(crate::popup::LABEL).ok_or_else(|| CmdError::internal("no popup"))?;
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
    crate::tools::TEST_CLIPBOARD.lock().clone()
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
    *crate::tools::TEST_CLIPBOARD.lock() = text;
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
    let value = if action == "basket" { CLICKED.lock().clone() } else { String::new() };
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

/// A real Ctrl+key press into a page: the engine's own shortcut hook sees only those.
/// Refused unless KUZGUN is in front, so the press cannot land in another program.
#[tauri::command]
pub async fn e2e_ctrl_press(app: AppHandle, id: String, vk: u8) -> CmdResult<()> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYEVENTF_KEYUP, VK_CONTROL};
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    let wv = app.get_webview(&format!("pane-{id}")).ok_or_else(|| CmdError::internal("no pane"))?;
    crate::launcher::show_main(&app);
    wv.set_focus().map_err(CmdError::internal)?;
    std::thread::sleep(Duration::from_millis(300));
    let mut owner = 0u32;
    // SAFETY: plain queries and key events.
    unsafe {
        GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut owner));
        if owner != std::process::id() {
            return Err(CmdError::internal("KUZGUN is not in front"));
        }
        keybd_event(VK_CONTROL.0 as u8, 0, Default::default(), 0);
        keybd_event(vk, 0, Default::default(), 0);
        keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
        keybd_event(VK_CONTROL.0 as u8, 0, KEYEVENTF_KEYUP, 0);
    }
    Ok(())
}

/// No test can publish a signed release: say that one is waiting.
#[tauri::command]
pub fn e2e_update(app: AppHandle, version: String, notes: String) -> CmdResult<()> {
    let waiting = serde_json::json!({ "version": version, "current_version": env!("CARGO_PKG_VERSION"), "notes": notes, "date": null, "downloaded": true });
    tauri::Emitter::emit(&app, crate::EVT_UPDATE_READY, waiting).map_err(CmdError::internal)
}

/// Windows cannot be made to run out of memory in a test: say that it has.
#[tauri::command]
pub fn e2e_pressure(app: AppHandle) {
    crate::governor::tell(&app);
}

/// Press Alt+Space as a keyboard would. Only while KUZGUN holds the keys, so that the
/// press cannot land in another program.
#[tauri::command]
pub fn e2e_launcher_keys() -> CmdResult<()> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYEVENTF_KEYUP, VK_MENU, VK_SPACE};
    if !crate::launcher::listening() {
        return Err(CmdError::new("internal", "the shortcut is not registered"));
    }
    // SAFETY: four plain key events.
    unsafe {
        keybd_event(VK_MENU.0 as u8, 0, Default::default(), 0);
        keybd_event(VK_SPACE.0 as u8, 0, Default::default(), 0);
        keybd_event(VK_SPACE.0 as u8, 0, KEYEVENTF_KEYUP, 0);
        keybd_event(VK_MENU.0 as u8, 0, KEYEVENTF_KEYUP, 0);
    }
    Ok(())
}
