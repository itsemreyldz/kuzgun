//! Signed filter list and application updates.

pub(crate) mod center;

use super::*;
use core_vault::updater::{artifact_info, current_target, release_allowed, Manifest, UpdateInfo};
use tauri::utils::{config::BundleType, platform::bundle_type};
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

pub(super) fn update_error(e: tauri_plugin_updater::Error) -> CmdError {
    CmdError::new("update", e.to_string())
}

/// The package is not signed by the key this program trusts.
fn unsigned(e: tauri_plugin_updater::Error) -> CmdError {
    CmdError::new("signature", e.to_string())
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

/// The one key a release manifest is trusted by. Test builds may bring their own, for a server on this computer.
fn trusted_key() -> String {
    #[cfg(feature = "e2e")]
    if let Ok(key) = std::env::var("KUZGUN_E2E_UPDATE_KEY") {
        return key;
    }
    CORE_UPDATE_PUBKEY_B64.into()
}

#[cfg(feature = "e2e")]
fn test_server() -> Option<String> {
    std::env::var("KUZGUN_E2E_UPDATE_SERVER").ok().filter(|u| u.starts_with("http://127.0.0.1:"))
}

/// The updater, with the exit cleanup run before an installer takes the process down.
fn builder(app: &AppHandle) -> tauri_plugin_updater::UpdaterBuilder {
    let handle = app.clone();
    let builder = app.updater_builder().on_before_exit(move || crate::leaving(&handle));
    #[cfg(feature = "e2e")]
    if let Ok(key) = std::env::var("KUZGUN_E2E_UPDATE_SIGNER") {
        return builder.pubkey(key);
    }
    builder
}

struct Offer {
    manifest: Manifest,
    endpoint: String,
    target: String,
    info: UpdateInfo,
}

fn select_target(manifest: &Manifest, platform: String, bundle: Option<BundleType>) -> String {
    let suffix = match bundle {
        Some(BundleType::Msi) => "msi",
        Some(BundleType::Nsis) => "nsis",
        _ => return platform,
    };
    let key = format!("{platform}-{suffix}");
    if manifest.platforms.contains_key(&key) { key } else { platform }
}

fn changed() -> CmdError {
    CmdError::new("update", "the selected update has changed")
}

async fn offer(beta: bool, previous: Option<String>) -> CmdResult<Option<Offer>> {
    tauri::async_runtime::spawn_blocking(move || {
        let key = pubkey_from_b64(&trusted_key())?;
        let current = env!("CARGO_PKG_VERSION");
        resolve_offer(beta, previous.as_deref(), current, |endpoint| {
            let mut cfg = UpdaterConfig::new(key, current);
            cfg.manifest_url = endpoint.into();
            cfg.signature_url = format!("{endpoint}.sig");
            Updater::new(cfg, HttpFetcher::new()).fetch_manifest()
        })
    }).await.map_err(CmdError::internal)?
}

fn resolve_offer(
    beta: bool,
    previous: Option<&str>,
    current: &str,
    mut fetch_manifest: impl FnMut(&str) -> Result<Manifest, CoreError>,
) -> CmdResult<Option<Offer>> {
    let endpoints = match previous {
        Some(version) => vec![format!("{RELEASES}/v{version}/latest.json")],
        None => manifests(beta),
    };
    #[cfg(feature = "e2e")]
    let endpoints = test_server().map_or(endpoints, |base| vec![format!("{base}/{}/latest.json", if beta { "beta" } else { "stable" })]);
    for (index, endpoint) in endpoints.iter().enumerate() {
        let manifest = match fetch_manifest(endpoint) {
            Err(CoreError::Net(_)) if index + 1 < endpoints.len() => continue,
            other => other?,
        };
        let allow_beta = beta && index == 0;
        if !release_allowed(&manifest.version, current, allow_beta, previous)? {
            return Ok(None);
        }
        let target = select_target(&manifest, current_target(), bundle_type());
        let asset = manifest.platforms.get(&target).ok_or_else(|| CmdError::new("update", "missing platform"))?;
        let info = artifact_info(&manifest, asset)?;
        if asset.signature.as_deref().unwrap_or("").trim().is_empty() {
            return Err(CmdError::new("update", "missing package signature"));
        }
        return Ok(Some(Offer { manifest, endpoint: endpoint.clone(), target, info }));
    }
    Ok(None)
}

pub(super) struct Package {
    update: tauri_plugin_updater::Update,
    bytes: Vec<u8>,
}

/// `progress` hears how much has arrived and answers whether to go on.
async fn fetch(app: &AppHandle, offer: Offer, progress: impl FnMut(u64) -> bool + Send + 'static) -> CmdResult<Package> {
    // Construct the native installer from the authenticated snapshot.
    let updater = installer(builder(app), &offer)?;
    let info = offer.info.clone();
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        HttpFetcher::new().read_artifact(&info, progress)
    }).await.map_err(CmdError::internal)??;
    authenticate_package(updater, offer, bytes).await
}

fn installer(builder: tauri_plugin_updater::UpdaterBuilder, offer: &Offer) -> CmdResult<tauri_plugin_updater::Updater> {
    let wanted = offer.info.version.clone();
    builder
        .timeout(std::time::Duration::from_secs(30))
        .target(&offer.target)
        .endpoints(vec![Url::parse(&offer.endpoint).map_err(CmdError::internal)?])
        .map_err(update_error)?
        .version_comparator(move |_, release| release.version.to_string() == wanted)
        .build().map_err(update_error)
}

async fn authenticate_package(updater: tauri_plugin_updater::Updater, offer: Offer, bytes: Vec<u8>) -> CmdResult<Package> {
    core_vault::updater::verify_artifact(&bytes, &offer.info).map_err(|e| CmdError::new("integrity", e.to_string()))?;
    let metadata = serde_json::to_value(&offer.manifest).map_err(CmdError::internal)?;
    let mut update = updater.restore_update(metadata).map_err(update_error)?.ok_or_else(changed)?;
    if !matches_offer(&offer, &update.version, &update.download_url, &update.signature)? {
        return Err(changed());
    }
    match update.verify(&bytes) {
        // Legacy minisign comments omit the version. The signed manifest binds that
        // version to these exact bytes. Keep the plugin's normal legacy verification.
        Err(tauri_plugin_updater::Error::MissingSignedVersion) => {
            update = updater.check().await.map_err(update_error)?.ok_or_else(changed)?;
            let live: Manifest = serde_json::from_value(update.raw_json.clone()).map_err(CmdError::internal)?;
            if live != offer.manifest || !matches_offer(&offer, &update.version, &update.download_url, &update.signature)? {
                return Err(changed());
            }
            update.verify(&bytes).map_err(unsigned)?;
        }
        result => result.map_err(unsigned)?,
    }
    Ok(Package { update, bytes })
}

fn matches_offer(offer: &Offer, version: &str, url: &Url, signature: &str) -> CmdResult<bool> {
    let asset = &offer.manifest.platforms[&offer.target];
    Ok(version == offer.info.version && *url == Url::parse(&asset.url).map_err(CmdError::internal)?
        && asset.signature.as_deref() == Some(signature))
}

// The user can change channels during a check, a download or while a package is pending.
fn still_allowed(version: &str, current: &str, data_dir: &Path) -> CmdResult<bool> {
    Ok(release_allowed(version, current, data_dir.join(BETA_MARKER).exists(), None)?)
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
    if state.portable || state.guest || state.decoy_session.load(Ordering::SeqCst) {
        return None;
    }
    // Earlier versions open a vault only with a password.
    if core_vault::device_key::has_password(&state.vault_dir()) == Some(false) {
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
pub(crate) async fn app_rollback(version: String, app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    let ran = previous(&state).ok_or_else(|| CmdError::new("no_update", "there is no earlier version"))?;
    if ran.version != version { return Err(changed()); }
    let offer = offer(false, Some(version)).await?.ok_or_else(changed)?;
    let Package { update, bytes: package } = fetch(&app, offer, |_| true).await?;
    state.with_vault(|_| Ok(()))?;
    if previous(&state).as_ref() != Some(&ran) { return Err(changed()); }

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

#[cfg(test)]
mod tests;
