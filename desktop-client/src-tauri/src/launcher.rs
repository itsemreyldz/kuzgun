//! The quick launcher: Alt+Space from anywhere opens a small window of its own that
//! searches the open vault, calculates and asks the local model. Off unless the user
//! turns it on; the window exists only while it is on screen.

use crate::{local_ai, panes, AppState, CmdError, CmdResult};
use core_vault::{launcher, migrator::Theme, sdk::Look};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

pub const LABEL: &str = "spotlight";
const EVT_OPEN: &str = "spotlight-open";
const MAX_ASK_CHARS: usize = 8000;

/// Bring KUZGUN's own window forward. (It holds the page webviews too, so it has to be
/// looked up as a window, not as a webview window.)
pub(crate) fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_window(panes::MAIN_LABEL) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub(crate) fn close(app: &AppHandle) {
    if let Some(window) = app.get_window(LABEL) {
        let _ = window.close();
    }
}

/// Open the launcher, or close it if it is already there.
pub(crate) fn toggle(app: &AppHandle) {
    if app.get_window(LABEL).is_some() {
        close(app);
    } else if let Err(e) = open(app) {
        eprintln!("the launcher did not open: {e}");
    }
}

fn open(app: &AppHandle) -> tauri::Result<()> {
    let Some(state) = app.try_state::<AppState>() else { return Ok(()) };
    let guarded = state.vault.lock().as_ref().is_some_and(|v| v.data().settings.capture_guard);
    let dev = cfg!(debug_assertions);
    let shield = state.shield.clone();
    let mut builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("KUZGUN")
        .inner_size(640.0, 420.0)
        .center()
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(true)
        .content_protected(guarded)
        .background_color(crate::appearance::startup_background(&state.data_dir))
        // WebView2 requires the same arguments and profile as the main window's.
        .additional_browser_args(&state.browser_args)
        .initialization_script("Object.freeze(Object.prototype); window.__KZ_SPOTLIGHT__ = true;")
        .on_navigation(move |url| crate::navigation_allowed(url, dev, &shield));
    if let Some(folder) = crate::window::interface_profile(app, &state)? {
        builder = builder.data_directory(folder);
    }
    let window = builder.build()?;
    let handle = app.clone();
    let had_focus = std::sync::atomic::AtomicBool::new(false);
    window.on_window_event(move |event| {
        if let WindowEvent::Focused(focused) = event {
            // Gone when the user turns to something else.
            if *focused {
                had_focus.store(true, std::sync::atomic::Ordering::SeqCst);
            } else if had_focus.load(std::sync::atomic::Ordering::SeqCst) {
                close(&handle);
            }
        }
    });
    window.set_focus()
}

// ───────────────────────────── the shortcut ─────────────────────────────

#[cfg(windows)]
mod hotkey {
    use parking_lot::Mutex;
    use std::{sync::mpsc, thread::JoinHandle};
    use tauri::AppHandle;
    use windows::Win32::{
        Foundation::{LPARAM, WPARAM},
        System::Threading::GetCurrentThreadId,
        UI::{
            Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_NOREPEAT, VK_SPACE},
            WindowsAndMessaging::{GetMessageW, PeekMessageW, PostThreadMessageW, MSG, PM_NOREMOVE, WM_HOTKEY, WM_QUIT, WM_USER},
        },
    };

    const ID: i32 = 1;
    static LISTENER: Mutex<Option<(u32, JoinHandle<()>)>> = Mutex::new(None);

    /// A thread that sleeps until Windows says the keys were pressed.
    fn listen(app: AppHandle) -> Option<(u32, JoinHandle<()>)> {
        let (ready, answer) = mpsc::channel();
        let thread = std::thread::spawn(move || {
            let mut message = MSG::default();
            // SAFETY: a message loop owned entirely by this thread.
            unsafe {
                // Makes the thread's queue exist before anyone posts to it.
                let _ = PeekMessageW(&mut message, None, WM_USER, WM_USER, PM_NOREMOVE);
                let registered = RegisterHotKey(None, ID, MOD_ALT | MOD_NOREPEAT, u32::from(VK_SPACE.0)).is_ok();
                let _ = ready.send(registered.then(|| GetCurrentThreadId()));
                if !registered {
                    return;
                }
                while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                    if message.message == WM_HOTKEY {
                        let app = app.clone();
                        // Off this thread: building a window waits for the main one.
                        tauri::async_runtime::spawn_blocking(move || super::toggle(&app));
                    }
                }
                let _ = UnregisterHotKey(None, ID);
            }
        });
        answer.recv().ok().flatten().map(|id| (id, thread))
    }

    /// `true` unless it was wanted and another program holds the keys.
    pub fn set(app: &AppHandle, on: bool) -> bool {
        let mut listener = LISTENER.lock();
        if on {
            if listener.is_none() {
                *listener = listen(app.clone());
            }
            return listener.is_some();
        }
        if let Some((id, thread)) = listener.take() {
            // SAFETY: the thread is alive and has a message queue.
            let _ = unsafe { PostThreadMessageW(id, WM_QUIT, WPARAM(0), LPARAM(0)) };
            let _ = thread.join();
        }
        true
    }

    pub fn listening() -> bool {
        LISTENER.lock().is_some()
    }
}

#[cfg(not(windows))]
mod hotkey {
    pub fn set(_: &tauri::AppHandle, on: bool) -> bool {
        !on
    }
    pub fn listening() -> bool {
        false
    }
}

#[cfg(feature = "e2e")]
pub(crate) fn listening() -> bool {
    hotkey::listening()
}

/// Follow the setting of the vault that is open.
pub(crate) fn apply(app: &AppHandle, on: bool) {
    hotkey::set(app, on);
}

#[derive(Serialize)]
pub struct Status {
    listening: bool,
}

/// For the settings page: whether the keys are really ours.
#[tauri::command]
pub fn launcher_status() -> Status {
    Status { listening: hotkey::listening() }
}

// ───────────────────────────── the window's commands ─────────────────────────────
// The only ones the launcher window may call (see `only_the_shell`).

#[derive(Serialize)]
pub struct Context {
    locked: bool,
    lang: &'static str,
    theme: Option<Theme>,
    look: Option<Look>,
}

#[tauri::command]
pub fn spotlight_context(state: State<'_, AppState>) -> Context {
    let vault = state.vault.lock();
    let data = vault.as_ref().map(|v| v.data());
    Context {
        locked: data.is_none(),
        lang: core_vault::lang::current(),
        theme: data.map(|d| d.theme.clone()),
        look: data.and_then(|d| d.addons.look.clone()),
    }
}

#[tauri::command]
pub fn spotlight_search(state: State<'_, AppState>, query: String) -> Vec<launcher::Hit> {
    state.vault.lock().as_ref().map(|v| launcher::search(v.data(), &query)).unwrap_or_default()
}

fn hand_over(app: &AppHandle, payload: serde_json::Value) -> CmdResult<()> {
    show_main(app);
    app.emit_to(panes::MAIN_LABEL, EVT_OPEN, payload).map_err(CmdError::internal)?;
    close(app);
    Ok(())
}

#[tauri::command]
pub async fn spotlight_open(app: AppHandle, state: State<'_, AppState>, url: String) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    let web = tauri::Url::parse(&url).is_ok_and(|u| matches!(u.scheme(), "http" | "https"));
    if !web {
        return Err(CmdError::new("invalid_input", "not a web address"));
    }
    hand_over(&app, serde_json::json!({ "url": url }))
}

#[tauri::command]
pub async fn spotlight_notes(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    hand_over(&app, serde_json::json!({ "panel": "records" }))
}

/// Copy a saved password; it never reaches the window and is cleared like any other.
#[tauri::command]
pub fn spotlight_copy(state: State<'_, AppState>, id: String) -> CmdResult<u32> {
    let password = state.with_vault(|v| Ok(zeroize::Zeroizing::new(core_vault::passwords::find(v.data(), &id)?.password.clone())))?;
    state.copied.copy(&password, crate::passwords::clipboard_setting(&state)?)
}

#[tauri::command]
pub async fn spotlight_ai(state: State<'_, AppState>, translate: bool, text: String) -> CmdResult<String> {
    if text.trim().is_empty() || text.chars().count() > MAX_ASK_CHARS {
        return Err(CmdError::new("invalid_input", "nothing or too much to ask"));
    }
    let config = state.with_vault(|v| Ok(v.data().local.clone()))?;
    let messages = launcher::messages(translate, &text, core_vault::lang::current());
    tauri::async_runtime::spawn_blocking(move || local_ai::chat(&config, &messages)).await.map_err(CmdError::internal)?
}

#[tauri::command]
pub fn spotlight_close(app: AppHandle) {
    close(&app);
}
