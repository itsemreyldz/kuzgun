//! Where an update stands, told to the interface as it happens, and the pace at which KUZGUN looks for one.

use super::*;
use core_vault::updater::journal::{room_for, Arrival, Journal, Release};
use std::time::{SystemTime, UNIX_EPOCH};

const JOURNAL: &str = "updates.json";
const NO_DOWNLOAD: &str = "update_download.off";
const METERED: &str = "update_metered.on";
const EVT_STATUS: &str = "kuzgun://update-status";
/// The interface hears of a download at most this often.
const PROGRESS_EVERY: Duration = Duration::from_millis(120);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Stage {
    /// Not asked yet in this run.
    #[default]
    Idle,
    Checking,
    Current,
    Found,
    Downloading,
    Verifying,
    Ready,
    Installing,
    Offline,
    Failed,
}

/// Everything the update screen shows. Nothing in it is guessed: a number that is not known is absent.
#[derive(Debug, Clone, Default, Serialize)]
pub(crate) struct Status {
    stage: Stage,
    /// Why it failed: `signature`, `integrity`, `disk`, `network`, `installer`, `manifest`.
    reason: Option<&'static str>,
    version: Option<String>,
    date: Option<String>,
    notes: Option<String>,
    size: Option<u64>,
    received: u64,
    /// It was not fetched by itself because this connection is paid by the amount.
    metered: bool,
    checked_ms: u64,
    installed: Option<Release>,
    /// The installed release has news nobody looked at yet.
    news: bool,
}

#[derive(Default)]
pub(crate) struct Center {
    status: Mutex<Status>,
    package: Mutex<Option<Package>>,
    /// One question or download at a time; a second request joins the one that runs.
    busy: tokio::sync::Mutex<()>,
    stop: AtomicBool,
}

pub(super) fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

fn journal(state: &AppState) -> Journal {
    Journal::read(&state.data_dir.join(JOURNAL))
}

fn note(state: &AppState, change: impl FnOnce(&mut Journal)) {
    let mut j = journal(state);
    change(&mut j);
    // Losing it costs one question too many, nothing else.
    let _ = j.write(&state.data_dir.join(JOURNAL));
}

fn tell(app: &AppHandle, change: impl FnOnce(&mut Status)) -> Status {
    let state = app.state::<AppState>();
    let told = {
        let mut status = state.updates.status.lock();
        change(&mut status);
        status.clone()
    };
    let _ = app.emit(EVT_STATUS, &told);
    told
}

fn fail(app: &AppHandle, error: &CmdError) -> Status {
    let reason = match error.code {
        // An answer that is not the manifest: the server was reached.
        "network" if error.message.contains("http status") => Some("manifest"),
        "network" => None,
        "signature" => Some("signature"),
        "disk" => Some("disk"),
        "integrity" => Some("integrity"),
        "installer" => Some("installer"),
        "download" => Some("network"),
        _ => Some("manifest"),
    };
    tell(app, |s| {
        s.stage = if reason.is_some() { Stage::Failed } else { Stage::Offline };
        s.reason = reason;
    })
}

/// What the settings say, mirrored outside the vault: the look for updates goes on while it is locked.
pub(crate) fn mirror(data_dir: &Path, s: &Settings) {
    set_marker(&data_dir.join(NO_DOWNLOAD), !s.update_download);
    set_marker(&data_dir.join(METERED), s.update_metered);
}

/// Whether Windows counts this connection by the amount (a phone's, or one the user marked so).
#[cfg(windows)]
fn metered() -> bool {
    use windows::Networking::Connectivity::{NetworkCostType, NetworkInformation};
    #[cfg(feature = "e2e")]
    if let Ok(said) = std::env::var("KUZGUN_E2E_METERED") {
        return said == "1";
    }
    NetworkInformation::GetInternetConnectionProfile()
        .and_then(|p| p.GetConnectionCost())
        .is_ok_and(|c| c.NetworkCostType().is_ok_and(|t| t == NetworkCostType::Fixed || t == NetworkCostType::Variable) || c.Roaming().unwrap_or(false))
}
#[cfg(not(windows))]
fn metered() -> bool {
    false
}

/// Free room on the drive the installer is written to and unpacked from.
#[cfg(windows)]
fn free_room() -> Option<u64> {
    use windows::{core::HSTRING, Win32::Storage::FileSystem::GetDiskFreeSpaceExW};
    let mut free = 0;
    // SAFETY: the path outlives the call and `free` is written by it.
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(std::env::temp_dir().as_os_str()), Some(&mut free), None, None) }.ok()?;
    Some(free)
}
#[cfg(not(windows))]
fn free_room() -> Option<u64> {
    None
}

pub(super) fn enough_room(package: u64, free: Option<u64>) -> CmdResult<()> {
    match free {
        Some(free) if free < room_for(package) => Err(CmdError::new("disk", "not enough free space for the update")),
        _ => Ok(()),
    }
}

/// A program folder that is copied about is updated by its owner; only an installed copy installs.
pub(crate) fn installs_itself(state: &AppState) -> bool {
    #[cfg(feature = "e2e")]
    if std::env::var_os("KUZGUN_E2E_UPDATE_RUN").is_some() {
        return true;
    }
    !state.portable && !state.guest
}

async fn look(app: &AppHandle, state: &AppState) -> CmdResult<Option<Offer>> {
    tell(app, |s| (s.stage, s.reason) = (Stage::Checking, None));
    let beta = state.data_dir.join(BETA_MARKER).exists();
    let found = offer(beta, None).await?;
    note(state, |j| j.answered(now_ms()));
    let checked_ms = journal(state).checked_ms;
    tell(app, |s| {
        s.checked_ms = checked_ms;
        s.received = 0;
        match &found {
            None => {
                (s.stage, s.version, s.date, s.notes, s.size) = (Stage::Current, None, None, None, None);
            }
            Some(o) => {
                s.stage = Stage::Found;
                s.version = Some(o.info.version.clone());
                s.date = Some(o.manifest.pub_date.clone());
                s.notes = Some(o.manifest.notes.clone());
                s.size = Some(o.info.size);
            }
        }
    });
    Ok(found)
}

async fn bring(app: &AppHandle, state: &AppState, offer: Offer) -> CmdResult<()> {
    enough_room(offer.info.size, free_room())?;
    state.updates.stop.store(false, Ordering::SeqCst);
    tell(app, |s| (s.stage, s.reason, s.received) = (Stage::Downloading, None, 0));
    let version = offer.info.version.clone();
    let size = offer.info.size;
    let handle = app.clone();
    let mut last = std::time::Instant::now();
    let package = fetch(app, offer, move |received| {
        if received >= size {
            tell(&handle, |s| (s.stage, s.received) = (Stage::Verifying, received));
        } else if last.elapsed() >= PROGRESS_EVERY {
            last = std::time::Instant::now();
            tell(&handle, |s| s.received = received);
        }
        !handle.state::<AppState>().updates.stop.load(Ordering::SeqCst)
    })
    .await?;
    if !still_allowed(&version, env!("CARGO_PKG_VERSION"), &state.data_dir)? {
        return Err(changed());
    }
    *state.updates.package.lock() = Some(package);
    tell(app, |s| s.stage = Stage::Ready);
    Ok(())
}

/// The download was stopped by the user, or failed; either way the running version is untouched.
fn after_download(app: &AppHandle, state: &AppState, result: CmdResult<()>) -> Status {
    match result {
        Ok(()) => state.updates.status.lock().clone(),
        Err(_) if state.updates.stop.swap(false, Ordering::SeqCst) => tell(app, |s| (s.stage, s.received) = (Stage::Found, 0)),
        Err(e) => {
            note(state, Journal::failed);
            // Losing the connection half-way is not "offline": an update is known and can be fetched again.
            fail(app, &if e.code == "network" { CmdError::new("download", e.message) } else { e })
        }
    }
}

async fn check(app: &AppHandle, state: &AppState, by_hand: bool) -> Status {
    let Ok(_turn) = state.updates.busy.try_lock() else { return state.updates.status.lock().clone() };
    if state.updates.package.lock().as_ref().is_some_and(|p| still_allowed(&p.update.version, env!("CARGO_PKG_VERSION"), &state.data_dir).unwrap_or(false)) && !by_hand {
        return state.updates.status.lock().clone();
    }
    let offer = match look(app, state).await {
        Ok(Some(offer)) => offer,
        Ok(None) => {
            *state.updates.package.lock() = None;
            return state.updates.status.lock().clone();
        }
        Err(e) => {
            note(state, Journal::failed);
            return fail(app, &e);
        }
    };
    // The same version is not fetched twice.
    if state.updates.package.lock().as_ref().is_some_and(|p| p.update.version == offer.info.version) {
        return tell(app, |s| s.stage = Stage::Ready);
    }
    *state.updates.package.lock() = None;
    if journal(state).gave_up(&offer.info.version) {
        return tell(app, |s| (s.stage, s.reason) = (Stage::Failed, Some("installer")));
    }
    let wanted = installs_itself(state) && !state.data_dir.join(NO_DOWNLOAD).exists();
    let costly = metered() && !state.data_dir.join(METERED).exists();
    tell(app, |s| s.metered = wanted && costly);
    if !wanted || costly {
        return state.updates.status.lock().clone();
    }
    let result = bring(app, state, offer).await;
    after_download(app, state, result)
}

#[tauri::command]
pub(crate) fn update_status(state: State<'_, AppState>) -> Status {
    state.updates.status.lock().clone()
}

#[tauri::command]
pub(crate) async fn update_check(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Status> {
    Ok(check(&app, &state, true).await)
}

/// Fetch the update that was found, because the user said so.
#[tauri::command]
pub(crate) async fn update_download(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Status> {
    if !installs_itself(&state) {
        return Err(CmdError::new("portable", "a portable copy is updated by replacing its folder"));
    }
    let Ok(_turn) = state.updates.busy.try_lock() else { return Ok(update_status(state.clone())) };
    if state.updates.package.lock().is_some() {
        return Ok(tell(&app, |s| s.stage = Stage::Ready));
    }
    tell(&app, |s| s.metered = false);
    Ok(match look(&app, &state).await {
        Ok(Some(offer)) => {
            let result = bring(&app, &state, offer).await;
            after_download(&app, &state, result)
        }
        Ok(None) => update_status(state.clone()),
        Err(e) => {
            note(&state, Journal::failed);
            fail(&app, &e)
        }
    })
}

#[tauri::command]
pub(crate) fn update_cancel(state: State<'_, AppState>) {
    state.updates.stop.store(true, Ordering::SeqCst);
}

/// Install what was fetched and verified, and restart.
#[tauri::command]
pub(crate) async fn update_install(version: String, app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    if !installs_itself(&state) {
        return Err(CmdError::new("portable", "a portable copy is updated by replacing its folder"));
    }
    let _turn = state.updates.busy.lock().await;
    let package = state.updates.package.lock().take().filter(|p| p.update.version == version).ok_or_else(changed)?;
    if !still_allowed(&version, env!("CARGO_PKG_VERSION"), &state.data_dir)? {
        return Err(changed());
    }
    let status = tell(&app, |s| (s.stage, s.reason) = (Stage::Installing, None));
    note(&state, |j| j.starting(env!("CARGO_PKG_VERSION"), &version, status.date.as_deref().unwrap_or(""), status.notes.as_deref().unwrap_or(""), now_ms()));
    if let Err(e) = run_installer(&app, package) {
        let e = CmdError::new("installer", e.message);
        fail(&app, &e);
        return Err(e);
    }
    app.restart()
}

/// Its news was opened or put away: it is not offered again.
#[tauri::command]
pub(crate) fn update_news_seen(app: AppHandle, state: State<'_, AppState>) {
    note(&state, |j| {
        if let Some(r) = &mut j.installed {
            r.seen = true;
        }
    });
    tell(&app, |s| s.news = false);
}

/// Test builds never start a real installer: they say what it did.
#[cfg(feature = "e2e")]
fn run_installer(app: &AppHandle, package: Package) -> CmdResult<()> {
    let _ = package.bytes.len();
    match std::env::var("KUZGUN_E2E_UPDATE_RUN").as_deref() {
        Ok("ends") => {
            app.request_restart();
            Ok(())
        }
        _ => Err(CmdError::new("installer", "the installer did not start")),
    }
}
#[cfg(not(feature = "e2e"))]
fn run_installer(_: &AppHandle, package: Package) -> CmdResult<()> {
    package.update.install(package.bytes).map_err(update_error)
}

/// Read once at start-up: whether the installer of the last run brought its version.
fn arrive(app: &AppHandle, state: &AppState) {
    let mut arrival = Arrival::Nothing;
    note(state, |j| arrival = j.arrive(env!("CARGO_PKG_VERSION"), now_ms()));
    let j = journal(state);
    tell(app, |s| {
        s.checked_ms = j.checked_ms;
        s.news = j.installed.as_ref().is_some_and(Release::is_news);
        s.installed = j.installed;
        if let Arrival::Failed(r) = arrival {
            (s.stage, s.reason) = (Stage::Failed, Some("installer"));
            (s.version, s.date, s.notes) = (Some(r.version), Some(r.date), Some(r.notes));
        }
    });
}

/// First look shortly after launch, then every six hours; sooner after a failure, later after several. Honours
/// the preferences; a package is fetched and verified here but installed only when the user says so.
pub(crate) fn spawn_background_updates(app: AppHandle) {
    arrive(&app, &app.state::<AppState>());
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK_DELAY);
        loop {
            let state = app.state::<AppState>();
            if state.auto_update_enabled() {
                tauri::async_runtime::block_on(async {
                    if let Ok(Some(f)) = refresh_filters(&state).await {
                        let _ = app.emit(EVT_FILTERS_UPDATED, f);
                    }
                    let status = check(&app, &state, false).await;
                    announce(&app, &state, &status);
                });
            }
            std::thread::sleep(journal(&state).pause(spread()));
        }
    });
}

/// The system says it once per version, and not into a game. The mark on the menu stays.
fn announce(app: &AppHandle, state: &AppState, status: &Status) {
    let Some(version) = status.version.as_deref().filter(|_| matches!(status.stage, Stage::Found | Stage::Ready)) else { return };
    if state.quiet_notices.load(Ordering::SeqCst) || state.pulse.active() {
        return;
    }
    let mut new = false;
    note(state, |j| new = j.announce(version));
    if new {
        let _ = app.notification().builder().title(core_vault::lang::DISPLAY_NAME).body(core_vault::lang::tr("Yeni güncelleme hazır")).show();
    }
}

/// The test build speaks for a release that does not exist.
#[cfg(feature = "e2e")]
pub(crate) fn pretend(app: &AppHandle, version: String, notes: String, ready: bool) {
    tell(app, |s| {
        s.stage = if ready { Stage::Ready } else { Stage::Found };
        (s.version, s.notes, s.date, s.size) = (Some(version), Some(notes), Some("2026-12-24T09:00:00Z".into()), Some(31_457_280));
    });
}

/// Somewhere from 0 to 1.
fn spread() -> f64 {
    let mut b = [0u8; 1];
    // Without randomness every copy just waits the middle of the span.
    getrandom::fill(&mut b).map_or(0.5, |()| f64::from(b[0]) / 255.0)
}
