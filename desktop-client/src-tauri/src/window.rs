//! Building the main window.

use super::*;

/// Where KUZGUN's own windows keep their profile; `None` for the default folder.
pub(crate) fn interface_profile(app: &AppHandle, state: &AppState) -> tauri::Result<Option<std::path::PathBuf>> {
    Ok(if state.extensions_on {
        // Extensions run on pages; they must not share a profile with this UI.
        let base = if state.portable { state.data_dir.clone() } else { app.path().app_local_data_dir()? };
        Some(base.join("webview-ui"))
    } else {
        state.portable.then(|| state.data_dir.join("webview"))
    })
}

pub(super) fn build_main_window(app: &AppHandle, state: &AppState) -> tauri::Result<()> {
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
        .background_color(crate::appearance::startup_background(&state.data_dir))
        .additional_browser_args(&state.browser_args)
        // Hardens the shell's own UI only. Tauri's `freezePrototype` setting would freeze every
        // website too, which breaks ordinary page code (Google's search ends in a 404).
        .initialization_script("Object.freeze(Object.prototype);")
        .initialization_script_for_all_frames(shield.fingerprint_guard_script())
        .on_navigation(move |url| navigation_allowed(url, dev, &shield));
    if let Some(folder) = interface_profile(app, state)? {
        builder = builder.data_directory(folder);
    }
    let window = builder.build()?;
    // A popup is anchored to the main window: moving or resizing it takes the anchor away.
    let handle = app.clone();
    window.on_window_event(move |event| crate::popup::follow_main(&handle, event));
    #[cfg(windows)]
    window.with_webview(|platform| webview2::allow_own_media(&platform))?;
    #[cfg(not(windows))]
    let _ = window;
    Ok(())
}
