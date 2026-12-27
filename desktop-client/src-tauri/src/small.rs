//! The small window: one page from another program, beside the main window.
//!
//! Its frame is KUZGUN's own interface in a webview that may call two commands and nothing else;
//! the page under it is an ordinary pane that merely lives in another window (`panes` asks here
//! where). Moving it to the main window hands the living page over, so nothing loads twice.

use crate::panes::{self, PaneRect};
use crate::{launcher, AppState, CmdError, CmdResult};
use core_vault::migrator::Theme;
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};

pub const LABEL: &str = "small";
const EVT_SMALL: &str = "kuzgun://small";
/// Height of the frame's bar, above the page (`SmallApp` draws it this tall).
const BAR: f64 = 44.0;
const SIZE: (f64, f64) = (560.0, 680.0);
const SMALLEST: (f64, f64) = (400.0, 300.0);

struct Shown {
    page: String,
    /// What the bar says: plain data from the main window.
    view: Value,
}

static SHOWN: Mutex<Option<Shown>> = Mutex::new(None);
static OPENING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn holds(page: &str) -> bool {
    SHOWN.lock().as_ref().is_some_and(|s| s.page == page)
}

/// The window the page `id` belongs in, and its box there when that is this window.
pub(crate) fn home_of(app: &AppHandle, id: &str) -> Option<(Window, Option<PaneRect>)> {
    if holds(id) {
        let window = app.get_window(LABEL)?;
        let rect = page_rect(&window)?;
        return Some((window, Some(rect)));
    }
    app.get_window(panes::MAIN_LABEL).map(|w| (w, None))
}

fn page_rect(window: &Window) -> Option<PaneRect> {
    let size = window.inner_size().ok()?.to_logical::<f64>(window.scale_factor().ok()?);
    // The edge stays free, or the page would cover the place where the window is resized.
    Some(PaneRect { x: 1.0, y: BAR, w: (size.width - 2.0).max(1.0), h: (size.height - BAR - 1.0).max(1.0) })
}

/// The window changed its size: the page follows.
fn arrange(app: &AppHandle) {
    let Some(page) = SHOWN.lock().as_ref().map(|s| s.page.clone()) else { return };
    let (Some(wv), Some(rect)) = (panes::webview(app, &page), app.get_window(LABEL).as_ref().and_then(page_rect)) else { return };
    let _ = wv.set_position(LogicalPosition::new(rect.x, rect.y));
    let _ = wv.set_size(LogicalSize::new(rect.w, rect.h));
}

/// Tell the bar what to show. Plain JSON is also a script value, whatever text is in it.
fn draw(app: &AppHandle, view: &Value) {
    if let Some(wv) = app.get_webview(LABEL) {
        let _ = wv.eval(format!("window.__kzSmall && window.__kzSmall({view})"));
    }
}

pub(crate) fn close(app: &AppHandle) {
    *SHOWN.lock() = None;
    if let Some(window) = app.get_window(LABEL) {
        let _ = window.close();
    }
}

fn build(app: &AppHandle, state: &AppState) -> tauri::Result<()> {
    let guarded = state.vault.lock().as_ref().is_some_and(|v| v.data().settings.capture_guard);
    let dev = tauri::is_dev();
    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title(core_vault::lang::DISPLAY_NAME)
        .inner_size(SIZE.0, SIZE.1)
        .min_inner_size(SMALLEST.0, SMALLEST.1)
        .center()
        .decorations(false)
        .shadow(true)
        .focused(true)
        .content_protected(guarded)
        .initialization_script("Object.freeze(Object.prototype); window.__KZ_SMALL__ = true;")
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .on_navigation(move |url| crate::navigation_allowed(url, dev));
    let window = crate::window::interface_engine(builder, state).build()?;
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        crate::identity::dress(windows::Win32::Foundation::HWND(hwnd.0));
    }
    #[cfg(windows)]
    window.with_webview(|platform| crate::webview2::secure_window(&platform, false))?;
    let handle = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => arrange(&handle),
        WindowEvent::Destroyed => {
            // Closed by Windows (Alt+F4, the taskbar): the main window has to hear of it.
            if let Some(gone) = SHOWN.lock().take() {
                tell(&handle, "close", &gone.page);
            }
        }
        _ => {}
    });
    window.set_focus()
}

fn tell(app: &AppHandle, action: &str, page: &str) {
    let _ = app.emit_to(panes::MAIN_LABEL, EVT_SMALL, serde_json::json!({ "action": action, "page": page }));
}

// ───────────────────────────── commands from the main window ─────────────────────────────

/// Show the window with a bar for `page`; the page itself comes with the next layout.
#[tauri::command]
pub async fn small_window_open(app: AppHandle, state: State<'_, AppState>, page: String, view: Value) -> CmdResult<()> {
    let _opening = OPENING.lock().await;
    if state.vault.lock().is_none() {
        return Err(CmdError::new("locked", "the vault is locked"));
    }
    if !panes::valid_id(&page) {
        return Err(CmdError::new("invalid_input", "invalid page"));
    }
    // A window that was just closed gives its label back only some moments later.
    if SHOWN.lock().is_none() {
        for _ in 0..50 {
            if app.get_window(LABEL).is_none() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    }
    *SHOWN.lock() = Some(Shown { page, view: view.clone() });
    if let Some(window) = app.get_window(LABEL) {
        draw(&app, &view);
        let _ = window.unminimize();
        return window.set_focus().map_err(CmdError::internal);
    }
    build(&app, &state).map_err(|e| {
        close(&app);
        CmdError::internal(e)
    })
}

#[tauri::command]
pub fn small_window_show(app: AppHandle, page: String, view: Value) {
    {
        let mut shown = SHOWN.lock();
        let Some(s) = shown.as_mut().filter(|s| s.page == page) else { return };
        s.view = view.clone();
    }
    draw(&app, &view);
}

#[tauri::command]
pub fn small_window_close(app: AppHandle) {
    close(&app);
}

/// Hand the living page over to the main window. `stay`: another page takes its place here.
#[tauri::command]
pub async fn small_window_home(app: AppHandle, page: String, stay: bool) -> CmdResult<()> {
    if !holds(&page) {
        return Err(CmdError::new("not_found", "that page is not here"));
    }
    let main = app.get_window(panes::MAIN_LABEL).ok_or_else(|| CmdError::internal("main window missing"))?;
    if let Some(wv) = panes::webview(&app, &page) {
        // Until the next layout gives it its place it must not lie over the interface.
        wv.set_size(LogicalSize::new(1.0, 1.0)).map_err(CmdError::internal)?;
        wv.reparent(&main).map_err(CmdError::internal)?;
    }
    if stay {
        // The window is still in use, only not by a page yet.
        *SHOWN.lock() = Some(Shown { page: String::new(), view: Value::Null });
    } else {
        close(&app);
        launcher::show_main(&app);
    }
    Ok(())
}

/// Bring the main window forward (a link that had to open there).
#[tauri::command]
pub fn main_window_forward(app: AppHandle) {
    launcher::show_main(&app);
}

// ───────────────────────────── the small window's own commands ─────────────────────────────

pub(crate) fn may_call(command: &str) -> bool {
    matches!(command, "small_context" | "small_act")
}

#[derive(Serialize)]
pub struct Context {
    view: Option<Value>,
    lang: &'static str,
    theme: Option<Theme>,
}

#[tauri::command]
pub fn small_context(state: State<'_, AppState>) -> Context {
    Context {
        view: SHOWN.lock().as_ref().map(|s| s.view.clone()),
        lang: core_vault::lang::current(),
        theme: state.vault.lock().as_ref().map(|v| v.data().theme.clone()),
    }
}

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Act {
    Keep,
    Close,
    Reload,
    Drag,
    Minimize,
}

#[tauri::command]
pub fn small_act(app: AppHandle, action: Act) {
    let Some(window) = app.get_window(LABEL) else { return };
    let action = match action {
        Act::Drag => return drop(window.start_dragging()),
        Act::Minimize => return drop(window.minimize()),
        Act::Keep => "keep",
        Act::Close => "close",
        Act::Reload => "reload",
    };
    let page = SHOWN.lock().as_ref().map(|s| s.page.clone());
    if let Some(page) = page {
        tell(&app, action, &page);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_small_window_reaches_two_commands_only() {
        assert!(may_call("small_context") && may_call("small_act"));
        for other in ["small_window_open", "small_window_home", "small_window_close", "main_window_forward", "vault_snapshot", "panes_sync", "site_grant"] {
            assert!(!may_call(other), "{other}");
        }
    }

    #[test]
    fn a_page_is_only_here_while_it_is_shown_here() {
        *SHOWN.lock() = Some(Shown { page: "small-a".into(), view: Value::Null });
        assert!(holds("small-a") && !holds("small-b"));
        *SHOWN.lock() = None;
        assert!(!holds("small-a"));
    }
}
