//! What KUZGUN is using right now, ways to stop its background work, and the bug
//! report the user may save. Nothing here runs unless the health page asks.

use crate::{mesh, model_hub::engine, pairing, panes, phone, tools, AppState, CmdError, CmdResult};
use core_vault::report::{self, Fault};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    path::PathBuf,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State};

/// How long the processor use is sampled over.
const SAMPLE: Duration = Duration::from_millis(500);
const CRASH_FILE: &str = "crash.txt";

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

/// Note where the program last stopped unexpectedly: the place in the code, nothing else.
pub fn watch_for_crashes(data_dir: PathBuf) {
    let file = data_dir.join(CRASH_FILE);
    let usual = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(at) = info.location() {
            let _ = std::fs::write(&file, report::short_location(at.file(), at.line()));
        }
        usual(info);
    }));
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
pub fn health_report(app: AppHandle, state: State<'_, AppState>, faults: Vec<Fault>) -> CmdResult<String> {
    compose(&app, &state, &faults)
}

#[tauri::command]
pub async fn health_report_save(app: AppHandle, state: State<'_, AppState>, faults: Vec<Fault>) -> CmdResult<Option<String>> {
    let text = compose(&app, &state, &faults)?;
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
}
