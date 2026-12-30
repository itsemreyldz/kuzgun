//! What KUZGUN is using right now, ways to stop its background work, and the bug
//! report the user may save. Nothing here runs unless the health page asks.

use crate::{mesh, model_hub::engine, pairing, panes, phone, tools, AppState, CmdError, CmdResult};
use core_vault::report::{self, Fault};
use parking_lot::Mutex;
use serde::Serialize;
use std::{
    collections::BTreeMap,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant, SystemTime},
};
use tauri::{AppHandle, Manager, State};

/// How long the processor use is sampled over.
const SAMPLE: Duration = Duration::from_millis(500);
const CRASH_FILE: &str = "crash.txt";
/// Outside the vault: something may stop while it is locked.
const NOTES_OFF: &str = "crash_notes.off";

#[derive(Serialize)]
pub struct Process {
    pid: u32,
    kind: &'static str,
    /// Bytes the process holds for itself.
    memory: u64,
    /// Share of all processor cores, in percent.
    cpu: f32,
    /// Tabs whose page this process draws.
    tabs: Vec<String>,
}

#[derive(Serialize)]
pub struct Health {
    processes: Vec<Process>,
    /// Background work running now.
    agents: Vec<&'static str>,
}

fn cores() -> usize {
    std::thread::available_parallelism().map_or(1, |n| n.get())
}

/// `(pid, kind)` of every process of the engine, of KUZGUN itself and of the model engine.
fn processes(app: &AppHandle) -> BTreeMap<u32, &'static str> {
    let mut found = BTreeMap::new();
    #[cfg(windows)]
    for (_, webview) in app.webviews() {
        let (tx, rx) = std::sync::mpsc::channel();
        if webview.with_webview(move |platform| crate::webview2::list_processes(&platform, tx)).is_ok() {
            // A page that closes meanwhile simply answers nothing.
            found.extend(rx.recv_timeout(Duration::from_secs(2)).unwrap_or_default());
        }
    }
    found.insert(std::process::id(), "shell");
    if let Some(pid) = engine::pid() {
        found.insert(pid, "model");
    }
    found
}

fn agents(state: &AppState) -> Vec<&'static str> {
    [
        ("research", state.research.waiting()),
        ("watch", state.watch.waiting()),
        ("mesh", mesh::connected()),
        ("sync", state.sync_host.lock().is_some()),
        ("phone", phone::serving()),
        ("model", engine::running_model().is_some()),
        ("proxy", state.dpi_port.is_some()),
    ]
    .into_iter()
    .filter_map(|(id, running)| running.then_some(id))
    .collect()
}

#[cfg(windows)]
fn used(pid: u32) -> (u64, u64) {
    (crate::webview2::process_memory(pid).unwrap_or(0), crate::webview2::process_time(pid).unwrap_or(0))
}

#[cfg(not(windows))]
fn used(_pid: u32) -> (u64, u64) {
    (0, 0)
}

/// Processor time in 100 ns units spent between two looks, as a percentage of all cores.
fn share(before: u64, after: u64, elapsed: Duration, cores: usize) -> f32 {
    let available = elapsed.as_nanos() as f64 / 100.0 * cores as f64;
    if available <= 0.0 {
        return 0.0;
    }
    (after.saturating_sub(before) as f64 / available * 100.0).min(100.0) as f32
}

fn measure(app: &AppHandle) -> Health {
    let state = app.state::<AppState>();
    let found = processes(app);
    let mut tabs: BTreeMap<u32, Vec<String>> = BTreeMap::new();
    for (id, _) in state.panes.pages() {
        if let Some(pid) = panes::process(app, &id) {
            tabs.entry(pid).or_default().push(id);
        }
    }
    let started = Instant::now();
    let before: Vec<u64> = found.keys().map(|&pid| used(pid).1).collect();
    std::thread::sleep(SAMPLE);
    let processes = found
        .into_iter()
        .zip(before)
        .filter_map(|((pid, kind), then)| {
            let (memory, now) = used(pid);
            (memory > 0).then(|| Process { pid, kind, memory, cpu: share(then, now, started.elapsed(), cores()), tabs: tabs.remove(&pid).unwrap_or_default() })
        })
        .collect();
    Health { processes, agents: agents(&state) }
}

#[tauri::command]
pub async fn health_snapshot(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Health> {
    state.with_vault(|_| Ok(()))?;
    tauri::async_runtime::spawn_blocking(move || measure(&app)).await.map_err(CmdError::internal)
}

#[tauri::command]
pub fn health_stop(state: State<'_, AppState>, agent: String) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    match agent.as_str() {
        // These two start again the next time the vault is opened or their list changes.
        "research" => state.research.stop(),
        "watch" => state.watch.stop(),
        "mesh" => mesh::stop(),
        "sync" => pairing::stop_host(&state),
        "phone" => phone::stop(),
        "model" => engine::stop(),
        _ => return Err(CmdError::new("invalid_input", "this cannot be stopped while KUZGUN runs")),
    }
    Ok(())
}

/// Where the notes about unexpected stops go. They stay on this computer, name no page, and the user can read,
/// clear and switch them off in System Status.
static NOTES: Mutex<Option<PathBuf>> = Mutex::new(None);

#[cfg(windows)]
fn local_minute() -> String {
    // SAFETY: only reads the clock.
    let t = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
    format!("{:04}-{:02}-{:02} {:02}:{:02}", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute)
}
#[cfg(not(windows))]
fn local_minute() -> String {
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    format!("{} min", s / 60)
}

/// The parts that are frozen, and when the engine last said so. It repeats itself every fifteen seconds or so for as long
/// as a freeze lasts: noted each time, one frozen page would push every other note out.
#[derive(Default)]
struct Freezes(BTreeMap<String, Instant>);
const FREEZE_OVER: Duration = Duration::from_secs(60);

impl Freezes {
    fn is_new(&mut self, what: &str, now: Instant) -> bool {
        self.0.insert(what.into(), now).is_none_or(|last| now.saturating_duration_since(last) > FREEZE_OVER)
    }
}

/// The end of the run before this one has been told already, by the program itself.
static TOLD: AtomicBool = AtomicBool::new(false);

/// Remember that a part stopped answering; the same freeze is said once.
pub(crate) fn note_freeze(what: &str, how: &str) {
    static FREEZES: Mutex<Freezes> = Mutex::new(Freezes(BTreeMap::new()));
    if FREEZES.lock().is_new(what, Instant::now()) {
        note(what, how);
    }
}

/// The run before this one ended without a word, and `last_seen` is when it last wrote its mark. Windows may know more.
pub(crate) fn note_cut_off(last_seen: Option<SystemTime>) {
    // Switched off, nothing is looked up either.
    if TOLD.load(Ordering::SeqCst) || NOTES.lock().as_ref().is_none_or(|dir| dir.join(NOTES_OFF).exists()) {
        return;
    }
    #[cfg(windows)]
    {
        use crate::system_log::{local_minute, own_stop};
        if let Some((when, how)) = last_seen.and_then(|t| t.elapsed().ok()).and_then(own_stop) {
            return note_at(&when, "program", &how);
        }
        if let Some(seen) = last_seen.and_then(local_minute) {
            return note("run", &format!("ended without closing; last seen {seen}"));
        }
    }
    let _ = last_seen;
    note("run", "the run before this one ended without closing");
}

/// Remember that something stopped: `program`, `engine`, `interface`, `page`, `frame`, `gpu`, `helper` or `run`.
pub(crate) fn note(what: &str, how: &str) {
    note_at(&local_minute(), what, how);
}

fn note_at(when: &str, what: &str, how: &str) {
    // A panic in here must not wait for itself.
    let Some(notes) = NOTES.try_lock_for(Duration::from_millis(200)) else { return };
    let Some(dir) = notes.as_ref().filter(|dir| !dir.join(NOTES_OFF).exists()) else { return };
    let file = dir.join(CRASH_FILE);
    let kept = std::fs::read_to_string(&file).unwrap_or_default();
    let _ = std::fs::write(&file, report::with_note(&kept, &report::note(when, env!("CARGO_PKG_VERSION"), what, how)));
}

/// From here on unexpected stops are noted. A failure in the program itself ends it: the place in the code is kept.
/// A failure outside Rust leaves a mark that the next start turns into a note.
pub fn watch_for_crashes(data_dir: PathBuf) {
    *NOTES.lock() = Some(data_dir.clone());
    #[cfg(windows)]
    {
        if let Some((when, how)) = crate::last_words::take(&data_dir) {
            note_at(&when, "program", &how);
            TOLD.store(true, Ordering::SeqCst);
        }
        crate::last_words::watch(&data_dir, &data_dir.join(NOTES_OFF));
    }
    let usual = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(at) = info.location() {
            note("program", &report::short_location(at.file(), at.line()));
        }
        usual(info);
    }));
}

/// Whether unexpected stops are noted, and how many notes there are.
#[tauri::command]
pub fn health_notes(state: State<'_, AppState>) -> CmdResult<(bool, usize)> {
    state.with_vault(|_| Ok(()))?;
    let count = std::fs::read_to_string(state.data_dir.join(CRASH_FILE)).map_or(0, |t| t.lines().filter(|l| !l.trim().is_empty()).count());
    Ok((!state.data_dir.join(NOTES_OFF).exists(), count))
}

#[tauri::command]
pub fn health_notes_keep(state: State<'_, AppState>, on: bool) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    crate::set_marker(&state.data_dir.join(NOTES_OFF), !on);
    Ok(())
}

#[tauri::command]
pub fn health_notes_clear(state: State<'_, AppState>) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    match std::fs::remove_file(state.data_dir.join(CRASH_FILE)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(CmdError::new("io", e.to_string())),
        _ => Ok(()),
    }
}

#[cfg(windows)]
fn memory_gb() -> String {
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut status = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    // SAFETY: the structure carries its own size.
    match unsafe { GlobalMemoryStatusEx(&mut status) } {
        Ok(()) => format!("{} GB", status.ullTotalPhys.div_ceil(1 << 30)),
        Err(_) => "?".into(),
    }
}

#[cfg(not(windows))]
fn memory_gb() -> String {
    "?".into()
}

fn compose(app: &AppHandle, state: &AppState, faults: &[Fault]) -> CmdResult<String> {
    let switches = state.with_vault(|v| {
        let s = &v.data().settings;
        Ok(format!("shield={} memory_saver={} extensions={} dns={}", s.shield_enabled, s.memory_saver, s.extensions_enabled, s.dpi_optimize))
    })?;
    let facts = [
        ("Version", app.package_info().version.to_string()),
        ("System", format!("{} {}", std::env::consts::OS, std::env::consts::ARCH)),
        ("Engine", tauri::webview_version().unwrap_or_else(|_| "?".into())),
        ("Memory", memory_gb()),
        ("Cores", cores().to_string()),
        ("Portable", state.portable.to_string()),
        ("Open pages", state.panes.pages().len().to_string()),
        ("Background work", agents(state).join(", ")),
        ("Settings", switches),
    ];
    let facts: Vec<(&str, &str)> = facts.iter().map(|(name, value)| (*name, value.as_str())).collect();
    let crash = std::fs::read_to_string(state.data_dir.join(CRASH_FILE)).ok();
    Ok(report::compose(&facts, faults, crash.as_deref()))
}

/// The report as it would be saved, for the user to read first.
#[tauri::command]
pub fn health_report(app: AppHandle, state: State<'_, AppState>, faults: Vec<Fault>, steps: Option<String>) -> CmdResult<String> {
    Ok(compose(&app, &state, &faults)? + &report::steps(&steps.unwrap_or_default()))
}

#[tauri::command]
pub async fn health_report_save(app: AppHandle, state: State<'_, AppState>, faults: Vec<Fault>, steps: Option<String>) -> CmdResult<Option<String>> {
    let text = compose(&app, &state, &faults)? + &report::steps(&steps.unwrap_or_default());
    let Some(path) = tools::pick_save(&app, "kuzgun-hata-raporu.txt", core_vault::lang::tr("Hata raporu"), "txt").await else { return Ok(None) };
    std::fs::write(&path, text).map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(Some(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn processor_use_is_a_share_of_all_cores() {
        // One core fully busy for half a second on a four-core machine.
        assert_eq!(share(0, 5_000_000, Duration::from_millis(500), 4), 25.0);
        assert_eq!(share(7, 7, Duration::from_millis(500), 4), 0.0);
        assert_eq!(share(0, u64::MAX, Duration::from_millis(1), 1), 100.0);
        assert_eq!(share(0, 1, Duration::ZERO, 8), 0.0);
    }

    #[test]
    fn a_freeze_the_engine_reports_again_and_again_is_one_note() {
        let start = Instant::now();
        let at = |s: u64| start + Duration::from_secs(s);
        let mut freezes = Freezes::default();
        assert!(freezes.is_new("page", at(0)));
        for s in (15..3600).step_by(15) {
            assert!(!freezes.is_new("page", at(s)), "{s}");
        }
        // Another part is another freeze, and so is one after the first has ended.
        assert!(freezes.is_new("interface", at(3600)));
        assert!(freezes.is_new("page", at(3600 + 120)));
    }
}
