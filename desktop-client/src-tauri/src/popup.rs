//! The popup window: menus, the workspace list, the command palette, tab previews and
//! the pairing QR float above the live page in a window of their own.
//!
//! Why a window: every tab's site is a native child webview, and those paint *over*
//! anything the interface draws inside the main window. Hiding the pages to make room
//! for a menu leaves a black hole; a small transparent window owned by the main one
//! sits above the pages and hides nothing. It follows the launcher's rules: one at a
//! time, gone when the user turns away, its own commands only (`popup_*`), and no
//! password ever reaches it.

use crate::{launcher, panes, AppState, CmdError, CmdResult};
use core_vault::migrator::Theme;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

pub const LABEL: &str = "popup";
/// What a popup sends back to the main window.
const EVT_ACTION: &str = "kuzgun://popup-action";
/// A popup went away, chosen from or not.
const EVT_CLOSED: &str = "kuzgun://popup-closed";
/// The click that closed a popup by taking focus away must not open it again.
const REOPEN_GUARD: Duration = Duration::from_millis(300);

/// A box in pixels. Client boxes are CSS pixels of the main window; screen boxes are physical.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
pub struct ScreenRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PopupKind {
    Menu,
    Workspaces,
    Overflow,
    Palette,
    TabPreview,
    Qr,
    Shield,
}

impl PopupKind {
    #[cfg(test)]
    pub const ALL: [PopupKind; 7] = [
        PopupKind::Menu,
        PopupKind::Workspaces,
        PopupKind::Overflow,
        PopupKind::Palette,
        PopupKind::TabPreview,
        PopupKind::Qr,
        PopupKind::Shield,
    ];
}

/// Logical size of each kind's window.
pub fn default_size(kind: PopupKind) -> (f64, f64) {
    match kind {
        PopupKind::Menu => (300.0, 560.0),
        PopupKind::Workspaces => (280.0, 360.0),
        PopupKind::Overflow => (260.0, 320.0),
        PopupKind::Palette => (640.0, 460.0),
        PopupKind::TabPreview => (320.0, 240.0),
        PopupKind::Qr => (340.0, 420.0),
        PopupKind::Shield => (360.0, 420.0),
    }
}

/// Where a window of `size` goes next to `anchor`: below it, or above when there is no
/// room below, and always inside the work area.
pub fn anchored_rect(anchor: ScreenRect, size: (f64, f64), work: ScreenRect) -> ScreenRect {
    let w = size.0.min(work.w);
    let h = size.1.min(work.h);
    let mut y = anchor.y + anchor.h;
    if y + h > work.y + work.h {
        y = anchor.y - h;
    }
    let x = anchor.x.min(work.x + work.w - w).max(work.x);
    let y = y.min(work.y + work.h - h).max(work.y);
    ScreenRect { x, y, w, h }
}

/// Where the window goes once its content is known to be `height` (logical pixels) tall.
pub fn fit_rect(anchor: ScreenRect, work: ScreenRect, scale: f64, width: f64, height: f64) -> ScreenRect {
    anchored_rect(anchor, (width * scale, height * scale), work)
}

/// A box measured in the main window's content (CSS pixels) as a box on the screen.
pub fn to_screen(client: ScreenRect, content_origin: (i32, i32), scale: f64) -> ScreenRect {
    ScreenRect {
        x: f64::from(content_origin.0) + client.x * scale,
        y: f64::from(content_origin.1) + client.y * scale,
        w: client.w * scale,
        h: client.h * scale,
    }
}

/// Whether a request to open `kind` is a fresh one rather than the click that just took its focus away.
pub fn should_open(last_left: Option<(PopupKind, Instant)>, kind: PopupKind, now: Instant) -> bool {
    match last_left {
        Some((was, at)) if was == kind => now.saturating_duration_since(at) > REOPEN_GUARD,
        _ => true,
    }
}

struct Pending {
    /// Which opening this is, so a menu can tell its own closing from that of the one it replaced.
    serial: u64,
    kind: PopupKind,
    payload: Value,
    /// Where it was asked to open, on the screen, with the work area and scale it was placed by.
    anchor: ScreenRect,
    work: ScreenRect,
    scale: f64,
    /// Logical width, which is the kind's own.
    width: f64,
}

static SERIAL: AtomicU64 = AtomicU64::new(0);
// All openings reuse the same Tauri label. Keep the wait for the previous
// window, registration and creation together, without blocking focus events.
static OPENING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static PENDING: Mutex<Option<Pending>> = Mutex::new(None);
/// The popup the user left by turning to something else, and when. One closed by a choice or by
/// Escape is not here: the next click on its button is a new wish, however soon it comes.
static LAST_LEFT: Mutex<Option<(PopupKind, Instant)>> = Mutex::new(None);

pub(crate) fn close(app: &AppHandle) {
    close_owned(app, None);
}

fn close_owned(app: &AppHandle, owner: Option<u64>) {
    let gone = {
        let mut pending = PENDING.lock();
        if let Some(serial) = owner {
            if pending.as_ref().map(|p| p.serial) != Some(serial) {
                return;
            }
        }
        pending.take().map(|p| p.serial)
    };
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.close();
    }
    if let Some(serial) = gone {
        let _ = app.emit_to(panes::MAIN_LABEL, EVT_CLOSED, serial);
    }
}

/// The main window moving, resizing or being minimised takes the anchor away.
pub(crate) fn follow_main(app: &AppHandle, event: &WindowEvent) {
    if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) && PENDING.lock().is_some() {
        #[cfg(feature = "e2e")]
        crate::e2e::note_menu(&format!("closed, the main window changed: {event:?}"));
        close(app);
    }
}

fn open_window(app: &AppHandle, state: &AppState, at: ScreenRect, serial: u64) -> tauri::Result<()> {
    let guarded = state.vault.lock().as_ref().is_some_and(|v| v.data().settings.capture_guard);
    let dev = tauri::is_dev();
    let mut builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title(core_vault::lang::DISPLAY_NAME)
        .position(at.x, at.y)
        .inner_size(at.w, at.h)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(true)
        .content_protected(guarded)
        .initialization_script("Object.freeze(Object.prototype); window.__KZ_POPUP__ = true;")
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .on_navigation(move |url| crate::navigation_allowed(url, dev));
    #[cfg(windows)]
    if let Some(main) = app.get_window(panes::MAIN_LABEL) {
        if let Ok(hwnd) = main.hwnd() {
            builder = builder.owner_raw(hwnd);
        }
    }
    let window = crate::window::interface_engine(builder, state).build()?;
    #[cfg(windows)]
    window.with_webview(|platform| crate::webview2::secure_window(&platform, false))?;
    let handle = app.clone();
    when_left(&window, move || {
        if let Some(kind) = PENDING.lock().as_ref().filter(|p| p.serial == serial).map(|p| p.kind) {
            *LAST_LEFT.lock() = Some((kind, Instant::now()));
        }
        close_owned(&handle, Some(serial))
    })
}

/// Give the window the keyboard, and call `leave` when the user turns to something else.
pub(crate) fn when_left(window: &WebviewWindow, leave: impl Fn() + Send + 'static) -> tauri::Result<()> {
    let had_focus = Arc::new(AtomicBool::new(false));
    let seen = had_focus.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Focused(focused) = event {
            #[cfg(feature = "e2e")]
            crate::e2e::note_menu(&format!("focus {focused}, had it {}", seen.load(Ordering::SeqCst)));
            if *focused {
                seen.store(true, Ordering::SeqCst);
            } else if seen.load(Ordering::SeqCst) {
                #[cfg(feature = "e2e")]
                if crate::e2e::keeps_menus() {
                    return;
                }
                leave();
            }
        }
    });
    // The window often has the keyboard before anyone listens. That event is gone, and without it
    // the window would stay above every other program after the user has left it.
    if window.is_focused()? {
        had_focus.store(true, Ordering::SeqCst);
    }
    window.set_focus()
}

// ───────────────────────────── commands from the main window ─────────────────────────────

/// Open `kind` next to `anchor` (a box in the main window's content, CSS pixels).
/// `payload` is what the popup draws: plain data, never a secret.
#[tauri::command]
pub async fn popup_open(app: AppHandle, state: State<'_, AppState>, kind: PopupKind, anchor: ScreenRect, payload: Value) -> CmdResult<Option<u64>> {
    let _opening = OPENING.lock().await;
    // 0 would be a serial of its own: a refused reopening answers with nothing.
    if !should_open(*LAST_LEFT.lock(), kind, Instant::now()) {
        return Ok(None);
    }
    let main = app.get_window(panes::MAIN_LABEL).ok_or_else(|| CmdError::internal("main window missing"))?;
    let fail = |e: tauri::Error| CmdError::internal(e);
    let origin = main.inner_position().map_err(fail)?;
    let scale = main.scale_factor().map_err(fail)?;
    let work = match main.current_monitor().map_err(fail)? {
        Some(m) => {
            let w = m.work_area();
            ScreenRect { x: f64::from(w.position.x), y: f64::from(w.position.y), w: f64::from(w.size.width), h: f64::from(w.size.height) }
        }
        None => ScreenRect { x: 0.0, y: 0.0, w: 1920.0, h: 1080.0 },
    };
    let (lw, lh) = default_size(kind);
    let anchor = to_screen(anchor, (origin.x, origin.y), scale);
    let at = anchored_rect(anchor, (lw * scale, lh * scale), work);
    // The builder takes logical units.
    let logical = ScreenRect { x: at.x / scale, y: at.y / scale, w: at.w / scale, h: at.h / scale };
    close(&app);
    // A window is gone only some moments after it was told to go; its label is free then.
    for _ in 0..50 {
        if app.get_webview_window(LABEL).is_none() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let serial = SERIAL.fetch_add(1, Ordering::SeqCst) + 1;
    *PENDING.lock() = Some(Pending { serial, kind, payload, anchor, work, scale, width: lw });
    if let Err(error) = open_window(&app, &state, logical, serial) {
        close_owned(&app, Some(serial));
        return Err(fail(error));
    }
    // The main window may have moved while the native child was being built.
    if PENDING.lock().as_ref().map(|p| p.serial) != Some(serial) {
        if let Some(window) = app.get_webview_window(LABEL) {
            let _ = window.close();
        }
        return Ok(None);
    }
    Ok(Some(serial))
}

#[tauri::command]
pub fn popup_close(app: AppHandle, serial: Option<u64>) {
    close_owned(&app, serial);
}

/// A choice that leaves the popup open (a slider moving): tell the main window, nothing more.
#[tauri::command]
pub fn popup_notify(app: AppHandle, action: Value) {
    let _ = app.emit_to(panes::MAIN_LABEL, EVT_ACTION, action);
}

/// The popup has drawn itself and is `height` (logical pixels) tall: make the window that tall.
#[tauri::command]
pub fn popup_fit(app: AppHandle, height: f64) {
    let Some(window) = app.get_webview_window(LABEL) else { return };
    let at = {
        let pending = PENDING.lock();
        let Some(p) = pending.as_ref() else { return };
        // As tall as its content, up to the screen: a long menu scrolls inside the window.
        fit_rect(p.anchor, p.work, p.scale, p.width, height.clamp(1.0, p.work.h / p.scale))
    };
    let _ = window.set_size(tauri::PhysicalSize::new(at.w.round() as u32, at.h.round() as u32));
    let _ = window.set_position(tauri::PhysicalPosition::new(at.x.round() as i32, at.y.round() as i32));
}

// ───────────────────────────── the popup's own commands ─────────────────────────────
// The only ones the popup window may call (see `only_the_shell`).

#[derive(Serialize)]
pub struct Context {
    kind: Option<PopupKind>,
    payload: Value,
    lang: &'static str,
    theme: Option<Theme>,
}

/// What to draw, and the language and colours to draw it in.
#[tauri::command]
pub fn popup_context(state: State<'_, AppState>) -> Context {
    let pending = PENDING.lock();
    let vault = state.vault.lock();
    Context {
        kind: pending.as_ref().map(|p| p.kind),
        payload: pending.as_ref().map(|p| p.payload.clone()).unwrap_or(Value::Null),
        lang: core_vault::lang::current(),
        theme: vault.as_ref().map(|v| v.data().theme.clone()),
    }
}

/// The user chose something: tell the main window, then go.
#[tauri::command]
pub fn popup_action(app: AppHandle, action: Value) {
    let _ = app.emit_to(panes::MAIN_LABEL, EVT_ACTION, action);
    close(&app);
    launcher::show_main(&app);
}

/// The window commands the popup may call and nothing else.
pub(crate) fn may_call(command: &str) -> bool {
    matches!(command, "popup_context" | "popup_action" | "popup_close" | "popup_fit" | "popup_notify")
}

#[cfg(test)]
mod tests;
