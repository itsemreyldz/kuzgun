//! Signed filter list and application updates.

use super::*;

#[derive(Serialize, Clone)]
pub(super) struct FilterRefreshView {
    pub(super) serial: u64,
    pub(super) version: Option<String>,
    pub(super) rules: usize,
    pub(super) exceptions: usize,
    pub(super) skipped: usize,
}

pub(super) fn filter_view(serial: u64, r: &ReloadReport) -> FilterRefreshView {
    FilterRefreshView {
        serial,
        version: r.version.clone(),
        rules: r.rules,
        exceptions: r.exceptions,
        skipped: r.skipped,
    }
}

pub(super) async fn refresh_filters(state: &AppState) -> CmdResult<Option<FilterRefreshView>> {
    let shield = state.shield.clone();
    let installed = state.filter_serial.load(Ordering::SeqCst);
    let dir = state.data_dir.clone();
    let update = tauri::async_runtime::spawn_blocking(move || -> Result<_, CoreError> {
        let key = pubkey_from_b64(CORE_UPDATE_PUBKEY_B64)?;
        let cfg = UpdaterConfig::new(key, env!("CARGO_PKG_VERSION"));
        let found = Updater::new(cfg, HttpFetcher::new()).refresh_filters(&shield, installed)?;
        if let Some(u) = &found {
            persist_filters(&dir, &u.text, u.serial)?;
        }
        Ok(found)
    })
    .await
    .map_err(CmdError::internal)??;

    let Some(u) = update else { return Ok(None) };
    state.filter_serial.fetch_max(u.serial, Ordering::SeqCst);
    if let Some(v) = state.vault.lock().as_mut() {
        v.data_mut().filter_serial = u.serial;
        v.save()?;
    }
    Ok(Some(filter_view(u.serial, &u.report)))
}

#[tauri::command]
pub(crate) async fn updater_refresh_filters(state: State<'_, AppState>) -> CmdResult<Option<FilterRefreshView>> {
    refresh_filters(&state).await
}

#[derive(Serialize, Clone)]
pub(super) struct AppUpdateView {
    pub(super) version: String,
    pub(super) current_version: String,
    pub(super) notes: Option<String>,
    pub(super) date: Option<String>,
    pub(super) downloaded: bool,
}

pub(super) fn update_error(e: tauri_plugin_updater::Error) -> CmdError {
    CmdError::new("update", e.to_string())
}

/// Look for an app update; with `download` the package is fetched (and its
/// signature verified by the Tauri updater) but *not* installed.
pub(super) async fn check_app_update(app: &AppHandle, state: &AppState, download: bool) -> CmdResult<Option<AppUpdateView>> {
    let updater = app.updater().map_err(update_error)?;
    let Some(update) = updater.check().await.map_err(update_error)? else {
        return Ok(None);
    };
    // A portable copy only announces the new version: the package is an installer.
    let download = download && !state.portable;
    let mut view = AppUpdateView {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        notes: update.body.clone(),
        date: update.date.map(|d| d.to_string()),
        downloaded: false,
    };
    if download {
        let handle = app.clone();
        let mut received = 0u64;
        let bytes = update
            .download(
                move |chunk, total| {
                    received += chunk as u64;
                    let _ = handle.emit(EVT_UPDATE_PROGRESS, (received, total));
                },
                || {},
            )
            .await
            .map_err(update_error)?;
        *state.pending_update.lock() = Some((update, bytes));
        view.downloaded = true;
    }
    Ok(Some(view))
}

#[tauri::command]
pub(crate) async fn app_update_check(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Option<AppUpdateView>> {
    check_app_update(&app, &state, false).await
}

/// Install the downloaded update (downloading it first if needed) and restart.
#[tauri::command]
pub(crate) async fn app_update_install(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    if state.portable {
        return Err(CmdError::new("portable", "a portable copy is updated by replacing its folder"));
    }
    let pending = state.pending_update.lock().take();
    let (update, bytes) = match pending {
        Some(p) => p,
        None => {
            check_app_update(&app, &state, true).await?.ok_or_else(|| CmdError::new("no_update", "already up to date"))?;
            state.pending_update.lock().take().ok_or_else(|| CmdError::internal("update vanished"))?
        }
    };
    update.install(bytes).map_err(update_error)?;
    app.restart()
}

/// Background loop: first check shortly after launch, then every 6 hours.
/// Honours the auto-update preference; app packages are downloaded and
/// verified but only installed when the user confirms.
pub(super) fn spawn_background_updates(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK_DELAY);
        loop {
            let state = app.state::<AppState>();
            if state.auto_update_enabled() {
                tauri::async_runtime::block_on(async {
                    if let Ok(Some(f)) = refresh_filters(&state).await {
                        let _ = app.emit(EVT_FILTERS_UPDATED, f);
                    }
                    if let Ok(Some(u)) = check_app_update(&app, &state, true).await {
                        let _ = app.emit(EVT_UPDATE_READY, u);
                    }
                });
            }
            std::thread::sleep(CHECK_INTERVAL);
        }
    });
}

// ───────────────────────────── bootstrap ─────────────────────────────
