//! The quick launcher: its keys (Alt+Space until changed) open a small window of its own that
//! searches the open vault, calculates and asks the local model. Off unless the user
//! turns it on; the window exists only while it is on screen.

use crate::{local_ai, panes, AppState, CmdError, CmdResult};
use core_vault::{
    keymap, launcher,
    migrator::{Settings, Theme},
    sdk::Look,
};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "spotlight";
const EVT_OPEN: &str = "spotlight-open";
const MAX_ASK_CHARS: usize = 8000;
const WIDTH: f64 = 640.0;
/// With nothing found the window holds the field and its buttons; it grows with the results up to this.
const TALLEST: f64 = 420.0;
const SHORTEST: f64 = 112.0;

/// Bring KUZGUN's own window forward. (It holds the page webviews too, so it has to be
/// looked up as a window, not as a webview window.)
pub(crate) fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_window(panes::MAIN_LABEL) {
        let _ = window.show();
        let _ = window.unminimize();
        crate::rescue::main_window(app);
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

static HAD_FOCUS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn open(app: &AppHandle) -> tauri::Result<()> {
    let Some(state) = app.try_state::<AppState>() else { return Ok(()) };
    let guarded = state.vault.lock().as_ref().is_some_and(|v| v.data().settings.capture_guard);
    let dev = tauri::is_dev();
    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()));
    // Where the full bar would be centred: the field stays in its place while the list grows under it.
    let builder = match app.primary_monitor()? {
        Some(m) => {
            let (at, size) = (m.position().to_logical::<f64>(m.scale_factor()), m.size().to_logical::<f64>(m.scale_factor()));
            builder.position(at.x + (size.width - WIDTH) / 2.0, at.y + (size.height - TALLEST).max(0.0) / 2.0)
        }
        None => builder.center(),
    };
    let builder = builder
        .title(core_vault::lang::DISPLAY_NAME)
        .inner_size(WIDTH, SHORTEST)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(true)
        .content_protected(guarded)
        .background_color(crate::appearance::startup_background(&state.data_dir))
        .initialization_script("Object.freeze(Object.prototype); window.__KZ_SPOTLIGHT__ = true;")
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .on_navigation(move |url| crate::navigation_allowed(url, dev));
    let window = crate::window::interface_engine(builder, &state).build()?;
    #[cfg(windows)]
    window.with_webview(|platform| crate::webview2::secure_window(&platform, false))?;
    let handle = app.clone();
    HAD_FOCUS.store(false, std::sync::atomic::Ordering::SeqCst);
    crate::popup::when_left(&window, &HAD_FOCUS, move || close(&handle))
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
            Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT},
            WindowsAndMessaging::{GetMessageW, PeekMessageW, PostThreadMessageW, MSG, PM_NOREMOVE, WM_HOTKEY, WM_QUIT, WM_USER},
        },
    };

    const ID: i32 = 1;
    const PROBE: i32 = 2;

    struct Listener {
        keys: String,
        id: u32,
        thread: JoinHandle<()>,
    }
    static LISTENER: Mutex<Option<Listener>> = Mutex::new(None);

    /// Windows' own words for `ctrl+shift+k`.
    pub fn parse(keys: &str) -> Option<(HOT_KEY_MODIFIERS, u32)> {
        let (mods, key) = keys.rsplit_once('+')?;
        let vk = match key {
            "space" => 0x20,
            _ if key.len() > 1 => 0x6F + key.strip_prefix('f')?.parse::<u32>().ok()?,
            _ => u32::from(key.bytes().next()?.to_ascii_uppercase()),
        };
        let flag = |name: &str| match name {
            "ctrl" => MOD_CONTROL,
            "shift" => MOD_SHIFT,
            _ => MOD_ALT,
        };
        Some((mods.split('+').map(flag).fold(MOD_NOREPEAT, |all, one| all | one), vk))
    }

    /// A thread that sleeps until Windows says the keys were pressed.
    fn listen(app: AppHandle, keys: &str) -> Option<Listener> {
        let (mods, vk) = parse(keys)?;
        let (ready, answer) = mpsc::channel();
        let thread = std::thread::spawn(move || {
            let mut message = MSG::default();
            // SAFETY: a message loop owned entirely by this thread.
            unsafe {
                // Makes the thread's queue exist before anyone posts to it.
                let _ = PeekMessageW(&mut message, None, WM_USER, WM_USER, PM_NOREMOVE);
                let registered = RegisterHotKey(None, ID, mods, vk).is_ok();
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
        answer.recv().ok().flatten().map(|id| Listener { keys: keys.to_string(), id, thread })
    }

    /// Listen for these keys, or for none. Keys another program holds stay with it.
    pub fn set(app: &AppHandle, keys: Option<&str>) {
        let mut listener = LISTENER.lock();
        if listener.as_ref().map(|l| l.keys.as_str()) == keys {
            return;
        }
        if let Some(old) = listener.take() {
            // SAFETY: the thread is alive and has a message queue.
            let _ = unsafe { PostThreadMessageW(old.id, WM_QUIT, WPARAM(0), LPARAM(0)) };
            let _ = old.thread.join();
        }
        *listener = keys.and_then(|keys| listen(app.clone(), keys));
    }

    /// The keys that are ours at this moment.
    pub fn held() -> Option<String> {
        LISTENER.lock().as_ref().map(|l| l.keys.clone())
    }

    /// Whether nobody holds these keys: asked of Windows by taking them and letting go at once.
    pub fn free(keys: &str) -> bool {
        let Some((mods, vk)) = parse(keys) else { return false };
        // SAFETY: registered and released on this same thread.
        unsafe { RegisterHotKey(None, PROBE, mods, vk).is_ok() && UnregisterHotKey(None, PROBE).is_ok() }
    }
}

#[cfg(not(windows))]
mod hotkey {
    pub fn set(_: &tauri::AppHandle, _: Option<&str>) {}
    pub fn held() -> Option<String> {
        None
    }
    pub fn free(_: &str) -> bool {
        false
    }
}

#[cfg(feature = "e2e")]
pub(crate) use hotkey::{held, parse};

/// Follow the settings of the vault that is open.
pub(crate) fn apply(app: &AppHandle, settings: &Settings) {
    hotkey::set(app, settings.launcher.then(|| keymap::launcher_keys(&settings.shortcuts)));
}

/// Offered, in this order, when another program holds the chosen keys.
const SPARE: [&str; 4] = ["alt+shift+space", "ctrl+shift+space", "ctrl+alt+space", "ctrl+shift+f9"];

#[derive(Serialize)]
pub struct Status {
    listening: bool,
    /// Keys nobody holds, to change to; only when ours are taken.
    spare: Option<&'static str>,
}

/// For the settings page: whether the keys are really ours.
#[tauri::command]
pub fn launcher_status() -> Status {
    let listening = hotkey::held().is_some();
    let spare = if listening { None } else { SPARE.into_iter().find(|keys| hotkey::free(keys)) };
    Status { listening, spare }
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

/// Whether this can be the name of a command; the main window decides which ones it takes.
fn action_name(id: &str) -> bool {
    (1..=32).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
}

#[tauri::command]
pub async fn spotlight_run(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    if !action_name(&id) {
        return Err(CmdError::new("invalid_input", "not a command"));
    }
    hand_over(&app, serde_json::json!({ "action": id }))
}

/// Copy a saved password; it never reaches the window and is cleared like any other.
#[tauri::command]
pub async fn spotlight_copy(state: State<'_, AppState>, id: String) -> CmdResult<u32> {
    let password = state.with_vault(|v| Ok(zeroize::Zeroizing::new(core_vault::passwords::find(v.data(), &id)?.password.clone())))?;
    crate::passwords::copy_apart(&state, password).await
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

/// The window is as tall as what it shows.
#[tauri::command]
pub fn spotlight_fit(app: AppHandle, height: f64) {
    if let Some(window) = app.get_window(LABEL).filter(|_| height.is_finite()) {
        let _ = window.set_size(tauri::LogicalSize::new(WIDTH, height.clamp(SHORTEST, TALLEST)));
    }
}

#[tauri::command]
pub fn spotlight_close(app: AppHandle) {
    close(&app);
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use windows::Win32::UI::Input::KeyboardAndMouse::{MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT};

    #[test]
    fn only_a_plain_name_is_handed_on_as_a_command() {
        assert!(action_name("new_tab") && action_name("history"));
        for bad in ["", "New", "a b", "x;y", "constructor()", &"a".repeat(33)] {
            assert!(!action_name(bad), "{bad:?}");
        }
    }

    #[test]
    fn keys_are_told_to_windows_as_chosen() {
        assert_eq!(hotkey::parse(keymap::LAUNCHER_DEFAULT), Some((MOD_NOREPEAT | MOD_ALT, 0x20)));
        assert_eq!(hotkey::parse("ctrl+shift+k"), Some((MOD_NOREPEAT | MOD_CONTROL | MOD_SHIFT, 0x4B)));
        assert_eq!(hotkey::parse("ctrl+alt+f12"), Some((MOD_NOREPEAT | MOD_CONTROL | MOD_ALT, 0x7B)));
        assert!(SPARE.iter().all(|keys| keymap::launcher_ok(keys) && hotkey::parse(keys).is_some()));
    }
}
