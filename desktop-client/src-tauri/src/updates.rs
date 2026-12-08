//! Signed filter list and application updates.

use super::*;
use core_vault::migrator::CURRENT_SCHEMA;
use tauri_plugin_notification::NotificationExt;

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

const RELEASES: &str = "https://github.com/itsemreyldz/kuzgun/releases/download";

/// Where the chosen channel announces versions. The beta file is kept at the newest
/// release of either kind; if it cannot be read, the stable one still is.
fn manifests(beta: bool) -> Vec<String> {
    let stable = core_vault::updater::DEFAULT_MANIFEST_URL.to_string();
    if beta {
        vec![format!("{RELEASES}/beta/latest.json"), stable]
    } else {
        vec![stable]
    }
}

fn urls(list: Vec<String>) -> CmdResult<Vec<Url>> {
    list.iter().map(|u| Url::parse(u).map_err(CmdError::internal)).collect()
}

/// The updater, with the exit cleanup run before an installer takes the process down.
fn builder(app: &AppHandle) -> tauri_plugin_updater::UpdaterBuilder {
    let handle = app.clone();
    app.updater_builder().on_before_exit(move || crate::leaving(&handle))
}

/// Fetch the package (the updater checks its signature), reporting progress.
async fn fetch(app: &AppHandle, update: &tauri_plugin_updater::Update) -> CmdResult<Vec<u8>> {
    let handle = app.clone();
    let mut received = 0u64;
    update
        .download(
            move |chunk, total| {
                received += chunk as u64;
                let _ = handle.emit(EVT_UPDATE_PROGRESS, (received, total));
            },
            || {},
        )
        .await
        .map_err(update_error)
}

/// Look for an app update; with `download` the package is fetched (and its
/// signature verified by the Tauri updater) but *not* installed.
pub(super) async fn check_app_update(app: &AppHandle, state: &AppState, download: bool) -> CmdResult<Option<AppUpdateView>> {
    let channel = urls(manifests(state.data_dir.join(BETA_MARKER).exists()))?;
    let updater = builder(app).endpoints(channel).map_err(update_error)?.build().map_err(update_error)?;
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
        let bytes = fetch(app, &update).await?;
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

#[derive(Serialize)]
pub(super) struct Previous {
    version: String,
    /// The vault goes back to how it was when that version last ran.
    restores_vault: bool,
}

/// Record the running version. Called at start-up, before a first vault can exist: a
/// vault without a record was last opened by 1.0.x (vault format 6).
pub(super) fn note_version(data_dir: &Path) -> core_vault::rollback::History {
    let existing = Vault::exists(data_dir.join("vault"));
    let unrecorded = existing.then(|| core_vault::rollback::Ran { version: "1.0.1".into(), schema: 6 });
    core_vault::rollback::note_run(&data_dir.join(VERSIONS_FILE), env!("CARGO_PKG_VERSION"), CURRENT_SCHEMA, unrecorded)
}

/// The version that ran before this one, if it can be gone back to.
fn previous(state: &AppState) -> Option<core_vault::rollback::Ran> {
    // The second vault must not look different, nor be able to change the program.
    if state.portable || state.decoy_session.load(Ordering::SeqCst) {
        return None;
    }
    let now = env!("CARGO_PKG_VERSION");
    let history = note_version(&state.data_dir);
    let ran = core_vault::rollback::is_older(&history.previous, now)?.clone();
    let readable = ran.schema >= CURRENT_SCHEMA || state.vault_dir().join(format!("vault_pre_migration_v{}.bin", ran.schema)).exists();
    readable.then_some(ran)
}

#[tauri::command]
pub(crate) fn app_previous_version(state: State<'_, AppState>) -> CmdResult<Option<Previous>> {
    state.with_vault(|_| Ok(()))?;
    Ok(previous(&state).map(|ran| Previous { restores_vault: ran.schema < CURRENT_SCHEMA, version: ran.version }))
}

/// Put the previous version back: download and verify its signed installer, make the
/// vault readable for it, then install. If the installer cannot start, undo.
#[tauri::command]
pub(crate) async fn app_rollback(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    let ran = previous(&state).ok_or_else(|| CmdError::new("no_update", "there is no earlier version"))?;
    let wanted = ran.version.clone();
    let updater = builder(&app)
        .endpoints(urls(vec![format!("{RELEASES}/v{wanted}/latest.json")])?)
        .map_err(update_error)?
        .version_comparator(move |_, offered| offered.version.to_string() == wanted)
        .build()
        .map_err(update_error)?;
    let update = updater.check().await.map_err(update_error)?.ok_or_else(|| CmdError::new("no_update", "that version is not published"))?;
    let package = fetch(&app, &update).await?;

    // Nothing may save over the older vault from here on.
    crate::vault_commands::vault_lock(app.clone(), app.state::<AppState>());
    let vault = state.vault_dir();
    let swapped = core_vault::rollback::prepare(&vault, ran.schema, CURRENT_SCHEMA)?;
    // The second vault too, if this version had already converted it.
    let _ = core_vault::rollback::prepare(&state.decoy_dir(), ran.schema, CURRENT_SCHEMA);
    if let Err(e) = update.install(package) {
        if swapped {
            core_vault::rollback::undo(&vault)?;
        }
        return Err(update_error(e));
    }
    app.restart()
}

/// Background loop: first check shortly after launch, then every 6 hours.
/// Honours the auto-update preference; app packages are downloaded and
/// verified but only installed when the user confirms.
pub(super) fn spawn_background_updates(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK_DELAY);
        let mut announced: Option<String> = None;
        loop {
            let state = app.state::<AppState>();
            if state.auto_update_enabled() {
                tauri::async_runtime::block_on(async {
                    if let Ok(Some(f)) = refresh_filters(&state).await {
                        let _ = app.emit(EVT_FILTERS_UPDATED, f);
                    }
                    if let Ok(Some(u)) = check_app_update(&app, &state, true).await {
                        // The system says it once per version; the card stays in the window.
                        if announced.as_deref() != Some(u.version.as_str()) {
                            announced = Some(u.version.clone());
                            let body = format!("{} v{}", core_vault::lang::tr("Yeni güncelleme hazır"), u.version);
                            let _ = app.notification().builder().title("KUZGUN").body(body).show();
                        }
                        let _ = app.emit(EVT_UPDATE_READY, u);
                    }
                });
            }
            std::thread::sleep(CHECK_INTERVAL);
        }
    });
}

// ───────────────────────────── bootstrap ─────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn beta_looks_at_its_own_file_and_falls_back_to_stable() {
        assert_eq!(manifests(false), [core_vault::updater::DEFAULT_MANIFEST_URL]);
        let beta = manifests(true);
        assert!(beta[0].ends_with("/releases/download/beta/latest.json"));
        assert_eq!(beta[1], core_vault::updater::DEFAULT_MANIFEST_URL);
        assert_eq!(urls(beta).unwrap().len(), 2);
    }
}
