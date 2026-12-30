//! Building the main window.

use super::*;

// A gesture alone is not consent. Only the three media controls request a short,
// single-use grant, and WebView2 checks the actual requester and gesture too.
static MEDIA: std::sync::Mutex<Option<(bool, std::time::Instant)>> = std::sync::Mutex::new(None);

#[tauri::command]
pub(crate) fn shell_media_intent(state: State<'_, AppState>, camera: bool) -> CmdResult<()> {
    state.with_vault(|_| {
        *MEDIA.lock().unwrap_or_else(|e| e.into_inner()) = Some((camera, std::time::Instant::now()));
        Ok(())
    })
}

pub(crate) fn take_media_intent(camera: bool) -> bool {
    MEDIA.lock().unwrap_or_else(|e| e.into_inner()).take()
        .is_some_and(|(video, when)| video == camera && when.elapsed() < Duration::from_secs(2))
}

/// The WebView2 profile of KUZGUN's own screens.
const INTERFACE_PROFILE: [u8; 16] = *b"kuzgun-interface";
/// Where that profile lived while it had a browser process of its own.
const OLD_INTERFACE_FOLDER: &str = "webview-ui";

/// The shell never shares a profile with websites: its cookies, storage, cache, permissions and
/// extensions are its own. One browser process serves both profiles, so the folder, the arguments
/// and the extension switch must be the ones `panes::page_profile` uses.
pub(crate) fn interface_engine<'a>(
    builder: WebviewWindowBuilder<'a, tauri::Wry, AppHandle>,
    state: &AppState,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let builder = builder
        .additional_browser_args(&state.browser_args)
        .browser_extensions_enabled(state.extensions_on)
        .profile_identifier(INTERFACE_PROFILE);
    if state.own_engine_folder() {
        builder.data_directory(state.data_dir.join("webview"))
    } else {
        builder
    }
}

/// The folder an earlier version kept for the interface: caches only, made anew by the engine.
fn drop_old_interface_folder(app: &AppHandle, state: &AppState) {
    let base = if state.own_engine_folder() { Some(state.data_dir.clone()) } else { app.path().app_local_data_dir().ok() };
    if let Some(old) = base.map(|b| b.join(OLD_INTERFACE_FOLDER)).filter(|p| p.is_dir()) {
        crate::containers::remove_soon(old, None);
    }
}

/// The interface lost its process. Its tabs went with it, so the vault is locked first; then the
/// lock screen is drawn again, or KUZGUN starts anew when the whole engine is gone.
#[cfg(windows)]
pub(crate) fn interface_lost(app: &AppHandle, engine_gone: bool) {
    let app = app.clone();
    // Not inside the engine's own event: locking closes webviews.
    std::thread::spawn(move || {
        crate::last_run::broken();
        crate::vault_commands::vault_lock(app.clone(), app.state::<AppState>());
        if !crate::comeback::wanted(&app.state::<AppState>().data_dir) {
            return app.exit(0);
        }
        if engine_gone {
            app.request_restart();
        } else if let Some(main) = app.get_webview(crate::panes::MAIN_LABEL) {
            let _ = crate::panes::reset(&app, &app.state::<AppState>(), None);
            let _ = main.with_webview(|platform| {
                webview2::reload(&platform, "", true);
            });
        }
    });
}

pub(super) fn build_main_window(app: &AppHandle, state: &AppState) -> tauri::Result<()> {
    let dev = tauri::is_dev();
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
    let builder = WebviewWindowBuilder::from_config(app, cfg)?
        .background_color(crate::appearance::startup_background(&state.data_dir))
        // Hardens the shell's own UI only. Tauri's `freezePrototype` setting would freeze every
        // website too, which breaks ordinary page code (Google's search ends in a 404).
        .initialization_script("Object.freeze(Object.prototype);")
        .initialization_script(crate::appearance::startup_script(&state.data_dir))
        // No fingerprint guard here: no website is ever shown, and its noise would end up in the
        // pictures the user draws, converts and saves.
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .on_navigation(move |url| navigation_allowed(url, dev));
    drop_old_interface_folder(app, state);
    let window = interface_engine(builder, state).build()?;
    // A popup is anchored to the main window: moving or resizing it takes the anchor away.
    let handle = app.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            if !crate::closing::may_close(&handle) {
                api.prevent_close();
            }
        }
        if let tauri::WindowEvent::ThemeChanged(_) = event {
            // The window library hands the system's look to every page right after this event.
            let app = handle.clone();
            std::thread::spawn(move || crate::appearance::tell_pages(&app));
        }
        crate::popup::follow_main(&handle, event)
    });
    #[cfg(windows)]
    {
        if let Ok(hwnd) = window.hwnd() {
            crate::identity::dress(windows::Win32::Foundation::HWND(hwnd.0));
        }
        let handle = app.clone();
        window.with_webview(move |platform| {
            webview2::secure_window(&platform, true);
            // SAFETY: on the thread that owns the controller.
            if let Ok(core) = unsafe { platform.controller().CoreWebView2() } {
                crate::identity::follow(&core);
                let _ = webview2::brands::learn(&core);
            }
            webview2::watch_interface(&platform, move |engine_gone| interface_lost(&handle, engine_gone));
        })?;
    }
    #[cfg(not(windows))]
    let _ = window;
    Ok(())
}
