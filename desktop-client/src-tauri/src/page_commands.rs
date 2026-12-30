//! Commands for downloads, the Shield, page panes and clearing traces.

use super::*;

/// Switch the shield off (or on again) for the site of `url`.
#[tauri::command]
pub(crate) async fn shield_set_site(state: State<'_, AppState>, url: String, enabled: bool) -> CmdResult<VaultView> {
    let (_, out) = state.edit(|d| library::set_site_shield(d, &url, enabled, now_ms()))?;
    state.shield.set_exceptions(out.data.shield_exceptions.iter().cloned());
    Ok(out)
}

// ───────────────────────────── downloads ─────────────────────────────

#[tauri::command]
pub(crate) fn downloads_list(state: State<'_, AppState>) -> Vec<DownloadItem> {
    // A locked window knows of no download.
    state.with_vault(|_| Ok(())).map(|_| state.downloads.list()).unwrap_or_default()
}

pub(crate) fn stop_download(app: &AppHandle, state: &AppState, id: u64) {
    if state.downloads.finish(id, DownloadState::Cancelled) {
        #[cfg(windows)]
        let _ = app.run_on_main_thread(move || webview2::cancel_download(id));
        downloads_changed(app);
    }
}

pub(crate) fn resume_download(app: &AppHandle, state: &AppState, id: u64) {
    if state.downloads.resume(id) {
        if !crate::fetching::go_on(app, state, id) {
            #[cfg(windows)]
            let _ = app.run_on_main_thread(move || webview2::release_download(id));
        }
        downloads_changed(app);
    }
}

/// The network came back: whatever broke off goes on.
pub(crate) fn resume_interrupted(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else { return };
    for id in state.downloads.interrupted() {
        resume_download(app, &state, id);
    }
}

#[tauri::command]
pub(crate) fn download_resume(app: AppHandle, state: State<'_, AppState>, id: u64) {
    if crate::holding::mine(&state, id).is_ok() {
        resume_download(&app, &state, id);
    }
}

/// SHA-256 of a finished file, computed when asked.
#[tauri::command]
pub(crate) async fn download_hash(state: State<'_, AppState>, id: u64) -> CmdResult<String> {
    crate::holding::mine(&state, id)?;
    let item = state
        .downloads
        .get(id)
        .filter(|i| matches!(i.state, DownloadState::Ready | DownloadState::Saved))
        .ok_or_else(|| CmdError::new("not_found", "the download is not finished"))?;
    tauri::async_runtime::spawn_blocking(move || sha256_of(&item.path))
        .await
        .map_err(CmdError::internal)?
        .map_err(|e| CmdError::new("io", e.to_string()))
}

/// No tab was opened for the window a page asked for.
#[tauri::command]
pub(crate) fn window_unwanted(app: AppHandle, window: String) {
    #[cfg(windows)]
    let _ = app.run_on_main_thread(move || crate::webview2::opened::let_go(&window));
    #[cfg(not(windows))]
    let _ = (app, window);
}

#[tauri::command]
pub(crate) fn download_cancel(app: AppHandle, state: State<'_, AppState>, id: u64) {
    if crate::holding::mine(&state, id).is_ok() {
        stop_download(&app, &state, id);
    }
}

#[tauri::command]
pub(crate) fn download_remove(app: AppHandle, state: State<'_, AppState>, id: u64) {
    if crate::holding::mine(&state, id).is_err() {
        return;
    }
    stop_download(&app, &state, id);
    state.downloads.remove(id);
    downloads_changed(&app);
}

/// Keep a finished download: move it out of the session cache.
#[tauri::command]
pub(crate) async fn download_save(app: AppHandle, state: State<'_, AppState>, id: u64) -> CmdResult<String> {
    crate::holding::mine(&state, id)?;
    // Portable mode leaves nothing on the host machine.
    let folder = if state.portable {
        state.home_dir.join("Downloads")
    } else {
        app.path().download_dir().map_err(CmdError::internal)?
    };
    let path = state.downloads.save(id, &folder).map_err(|e| CmdError::new(crate::downloads::why::code(&e), e.to_string()))?;
    downloads_changed(&app);
    Ok(path.display().to_string())
}

/// Show a saved download in the system file manager.
#[tauri::command]
pub(crate) fn download_reveal(state: State<'_, AppState>, id: u64) -> CmdResult<()> {
    crate::holding::mine(&state, id)?;
    let item = state
        .downloads
        .get(id)
        .filter(|i| i.state == DownloadState::Saved)
        .ok_or_else(|| CmdError::new("not_found", "download has not been saved"))?;
    reveal_in_file_manager(&item.path).map_err(|e| CmdError::new("io", e.to_string()))
}

pub(super) fn reveal_in_file_manager(path: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Windows file names cannot contain quotes, so this cannot be escaped from.
        std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{}\"", path.display())).spawn()?;
    }
    #[cfg(target_os = "macos")]
    std::process::Command::new("open").arg("-R").arg(path).spawn()?;
    #[cfg(all(unix, not(target_os = "macos")))]
    std::process::Command::new("xdg-open").arg(path.parent().unwrap_or(path)).spawn()?;
    Ok(())
}

// ───────────────────────────── network warm-up ─────────────────────────────

/// The host worth resolving ahead of time: a public domain name over http(s).
pub(super) fn prefetch_target(url: &str) -> Option<(String, u16)> {
    let url = Url::parse(url).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let host = url.domain()?; // `None` for IP literals
    if !host.contains('.') || host.ends_with('.') || host.ends_with(".localhost") || host.ends_with(".local") {
        return None;
    }
    Some((host.to_string(), url.port_or_known_default()?))
}

/// Resolve a host while the user is still typing, warming the system DNS cache.
#[tauri::command]
pub(crate) async fn net_prefetch(state: State<'_, AppState>, url: String, id: String) -> CmdResult<bool> {
    state.panes.refuse_tunnelled(&id)?;
    if state.dpi_port.is_some() || !state.panes.allows_direct_dns(&id) {
        return Ok(false);
    }
    let allowed = state.vault.lock().as_ref().is_some_and(|v| {
        let settings = &v.data().settings;
        settings.preconnect && !settings.dpi_optimize
    });
    let Some(target) = prefetch_target(&url).filter(|_| allowed) else { return Ok(false) };
    tauri::async_runtime::spawn_blocking(move || target.to_socket_addrs().is_ok())
        .await
        .map_err(CmdError::internal)
}

// ───────────────────────────── shield commands ─────────────────────────────

#[tauri::command]
pub(crate) fn shield_check(
    state: State<'_, AppState>,
    url: String,
    source_url: Option<String>,
    resource_type: Option<ResourceType>,
) -> Verdict {
    state.shield.check(&Request {
        url: &url,
        source_url: source_url.as_deref(),
        resource_type: resource_type.unwrap_or(ResourceType::Other),
    })
}

#[tauri::command]
pub(crate) fn shield_check_cookie(state: State<'_, AppState>, page_url: String, cookie_domain: String) -> bool {
    state.shield.check_cookie(&page_url, &cookie_domain)
}

#[tauri::command]
pub(crate) fn shield_report_fingerprint(state: State<'_, AppState>, source: String, api: String) {
    state.shield.report_fingerprint(&source, &api);
}

#[tauri::command]
pub(crate) fn shield_stats(state: State<'_, AppState>) -> Stats {
    state.shield.stats()
}

#[tauri::command]
pub(crate) fn shield_events_since(state: State<'_, AppState>, after: u64) -> Vec<ShieldEvent> {
    state.shield.events_since(after)
}

#[tauri::command]
pub(crate) fn shield_recent_events(state: State<'_, AppState>, limit: usize) -> Vec<ShieldEvent> {
    state.shield.recent_events(limit.min(512))
}

#[tauri::command]
pub(crate) fn shield_set_enabled(state: State<'_, AppState>, enabled: bool) -> CmdResult<()> {
    state.shield.set_enabled(enabled);
    // Persist the choice if the vault is open; a locked vault keeps it for the session.
    if let Some(v) = state.vault.lock().as_mut() {
        let mut settings = v.data().settings.clone();
        settings.shield_enabled = enabled;
        library::apply_settings(v.data_mut(), settings, now_ms());
        v.save()?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn shield_fingerprint_script(state: State<'_, AppState>) -> &'static str {
    state.shield.fingerprint_guard_script()
}

// ───────────────────────────── page summary ─────────────────────────────

pub(super) const SUMMARY_SENTENCES: usize = 3;

/// "Sayfayı Özetle": fetch the page directly from the device (https only,
/// shield-checked) and summarise it locally. No third-party service is used.
#[tauri::command]
pub(crate) async fn page_summary(app: AppHandle, state: State<'_, AppState>, url: String, id: Option<String>) -> CmdResult<PageSummary> {
    // The document on screen is the truth: apps built by script, videos and signed-in pages
    // only exist there. A sleeping tab has none, so its address is fetched instead.
    if let Some(wv) = id.as_deref().and_then(|id| panes::webview(&app, id)) {
        if let Ok(page) = tools::evaluate_awaiting(&wv, EXTRACT_JS, false).and_then(|v| serde_json::from_value::<Extract>(v).map_err(CmdError::internal)) {
            return Ok(summarize_extract(page, SUMMARY_SENTENCES));
        }
    }
    let shield = state.shield.clone();
    let summary = tauri::async_runtime::spawn_blocking(move || fetch_summary(&url, &shield, SUMMARY_SENTENCES))
        .await
        .map_err(CmdError::internal)??;
    Ok(summary)
}

// ───────────────────────────── ghost mode ─────────────────────────────

/// Forget everything this session produced outside the vault: X-Ray telemetry,
/// cookies, caches, storage and downloads that were not saved.
pub(super) fn burn_traces(app: &AppHandle, state: &AppState) {
    state.shield.burn();
    state.panes.guards.forget();
    state.forms.clear();
    media::forget();
    #[cfg(windows)]
    webview2::forget_sizes();
    wall::forget(None);
    recall::close();
    phone::stop();
    state.copied.wipe_apart();
    extensions::close_popup(app);
    panes::clear_all_data(app);
    state.downloads.wipe();
    // Stop transfers, then delete whatever they still held open.
    #[cfg(windows)]
    {
        let downloads = state.downloads.clone();
        let _ = app.run_on_main_thread(move || {
            webview2::cancel_all_downloads();
            downloads.wipe();
        });
    }
    shield_changed(app);
    downloads_changed(app);
}

/// "RAM burn" (panic mode). With `lock_vault` the vault key is wiped as well.
#[tauri::command]
pub(crate) fn ghost_burn(app: AppHandle, state: State<'_, AppState>, lock_vault: bool) {
    burn_traces(&app, &state);
    *state.capture.lock() = None;
    if lock_vault {
        vault_lock(app, state);
    }
}

/// "Oturumu Temizle": burn the traces and forget the saved session (and, if
/// asked, the browsing history).
#[tauri::command]
pub(crate) async fn session_clear(app: AppHandle, state: State<'_, AppState>, clear_history: bool) -> CmdResult<VaultView> {
    burn_traces(&app, &state);
    if clear_history {
        recall::forget_all(&state);
    }
    state.erase(|d| {
        d.session.clear();
        core_vault::capsules::forget_automatic(d);
        if clear_history {
            d.history.clear();
            d.seen.clear();
        }
    })
}

// ───────────────────────────── page panes ─────────────────────────────

/// Create / move / show / hide / navigate / close the native page webviews so
/// they match what the UI wants. Idempotent. `async` on purpose: creating a
/// webview waits for the main thread, which a synchronous command would block.
#[tauri::command]
pub(crate) async fn panes_sync(app: AppHandle, state: State<'_, AppState>, mut panes: Vec<panes::PaneSpec>) -> CmdResult<()> {
    // Every page of a guest is private, whatever the interface says.
    panes.iter_mut().filter(|_| state.guest).for_each(|p| p.private = true);
    panes::sync(&app, &state, panes)
}

/// History navigation of one page (the back / forward / reload buttons).
#[tauri::command]
pub(crate) async fn pane_history(app: AppHandle, id: String, action: String) -> CmdResult<()> {
    panes::history(&app, &id, &action)
}

/// Tabs playing sound; the memory saver leaves them awake.
#[tauri::command]
pub(crate) async fn panes_audible(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    Ok(panes::audible(&app, &state))
}

/// The icon of a tab's page as a `data:` address, from the engine's own copy.
#[tauri::command]
pub(crate) async fn pane_favicon(app: AppHandle, id: String) -> Option<String> {
    use base64::Engine as _;
    let png = panes::favicon(&app, &id).filter(|png| !png.is_empty() && png.len() <= 512 * 1024)?;
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)))
}

/// Freeze the page of a tab that has been out of sight for a while.
#[tauri::command]
pub(crate) async fn pane_suspend(app: AppHandle, id: String) -> bool {
    panes::suspend(&app, &id)
}

/// Bytes of memory a tab's page uses, if the engine can tell.
#[tauri::command]
pub(crate) async fn pane_memory(app: AppHandle, id: String) -> Option<u64> {
    panes::memory(&app, &id)
}

/// Is Ctrl physically down? (A shortcut pressed inside a page may be released
/// before the interface gets the keyboard.)
#[tauri::command]
pub(crate) fn control_held() -> bool {
    // Test builds press keys inside the engine, which the system never sees.
    #[cfg(all(windows, not(feature = "e2e")))]
    {
        // SAFETY: reads the keyboard state; no pointers involved.
        unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(0x11) < 0 }
    }
    #[cfg(any(not(windows), feature = "e2e"))]
    {
        true
    }
}

/// Hold back desktop notifications (ambient modes and the digital sunset).
#[tauri::command]
pub(crate) fn notices_quiet(state: State<'_, AppState>, on: bool) {
    state.quiet_notices.store(on, std::sync::atomic::Ordering::Relaxed);
}

/// Give the keyboard back to the browser UI (after a shortcut from a page).
#[tauri::command]
pub(crate) fn shell_focus(app: AppHandle) {
    if let Some(wv) = app.get_webview("main") {
        let _ = wv.set_focus();
    }
}

/// Give the keyboard to a page (keyboard mode switched to its tab).
#[tauri::command]
pub(crate) fn pane_focus(app: AppHandle, id: String) {
    if let Some(wv) = crate::panes::webview(&app, &id) {
        let _ = wv.set_focus();
    }
}

// ───────────────────────────── updates ─────────────────────────────
