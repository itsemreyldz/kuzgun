//! The night researcher. A thread exists only while the vault is open and a topic is
//! switched on; it sleeps until one is due, then waits for the computer to be idle.
//! It reads the addresses the user gave (no cookies, shield on), has the user's own
//! model write the report and keeps it in the vault.

use crate::{local_ai, now_ms, panes, tray, watcher, AppState, CmdError, CmdResult};
use core_vault::research::{self, Report, Topic};
use parking_lot::Mutex;
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_notification::NotificationExt;

const EVT_RESEARCH: &str = "kuzgun://research";
/// No key or mouse for this long counts as idle. The end-to-end build does not wait.
const IDLE_NEEDED_MS: u64 = if cfg!(feature = "e2e") { 0 } else { 10 * 60_000 };
const LOOK_AGAIN: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct ResearchState {
    /// Dropping the sender ends the waiting thread.
    stop: Mutex<Option<mpsc::Sender<()>>>,
    /// Moves on whenever the open vault may have changed: older work is thrown away.
    epoch: AtomicU64,
    /// One topic at a time.
    running: Mutex<()>,
    working: AtomicBool,
}

impl ResearchState {
    /// Whether the waiting thread exists.
    pub fn waiting(&self) -> bool {
        self.stop.lock().is_some()
    }

    pub fn stop(&self) {
        self.epoch.fetch_add(1, Ordering::SeqCst);
        *self.stop.lock() = None;
    }
}

/// What the tray says about the researcher (a key of the shell's dictionary).
pub(crate) fn status(state: &AppState) -> &'static str {
    if state.research.working.load(Ordering::SeqCst) {
        return tray::RESEARCH_WORKING;
    }
    state
        .with_vault(|v| {
            let d = v.data();
            Ok(if d.reports.iter().any(|r| r.unread) {
                tray::RESEARCH_REPORT
            } else if d.topics.iter().any(|t| t.enabled) {
                tray::RESEARCH_WAITING
            } else {
                tray::RESEARCH_OFF
            })
        })
        .unwrap_or(tray::RESEARCH_OFF)
}

#[cfg(windows)]
pub(crate) fn idle_ms() -> u64 {
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    let mut last = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    // SAFETY: a plain query into a correctly sized local struct.
    let (ok, now) = unsafe { (GetLastInputInfo(&mut last).as_bool(), GetTickCount()) };
    if ok {
        u64::from(now.wrapping_sub(last.dwTime))
    } else {
        0
    }
}

#[cfg(not(windows))]
pub(crate) fn idle_ms() -> u64 {
    0
}

/// When the next switched-on topic may run, if any is.
fn next_due_ms(state: &AppState) -> Option<u64> {
    state
        .with_vault(|v| Ok(v.data().topics.iter().filter(|t| t.enabled).map(|t| t.last_run_ms.saturating_add(research::DUE_AFTER_MS)).min()))
        .ok()
        .flatten()
}

/// Start, restart or stop the waiting thread to match the open vault.
pub fn refresh(app: &AppHandle, state: &AppState) {
    state.research.stop();
    tray::relabel(app);
    if next_due_ms(state).is_none() {
        return;
    }
    let (stop, stopped) = mpsc::channel::<()>();
    *state.research.stop.lock() = Some(stop);
    let app = app.clone();
    std::thread::spawn(move || loop {
        let state = app.state::<AppState>();
        let Some(due) = next_due_ms(&state) else { break };
        let now = now_ms();
        // Due, but someone is at the computer, a game runs or memory is short: wait.
        let busy = due <= now && (idle_ms() < IDLE_NEEDED_MS || state.pulse.active() || crate::governor::strained());
        let wait = if busy { LOOK_AGAIN } else { Duration::from_millis(due.saturating_sub(now).max(1000)) };
        if stopped.recv_timeout(wait) != Err(mpsc::RecvTimeoutError::Timeout) {
            break;
        }
        if busy || next_due_ms(&state).is_none_or(|due| due > now_ms()) {
            continue;
        }
        let Ok(Some(topic)) = state.with_vault(|v| Ok(research::due(v.data(), now_ms()))) else { continue };
        let _ = run(&app, &state, &topic);
    });
}

fn report_id() -> CmdResult<String> {
    let mut random = [0u8; 8];
    getrandom::fill(&mut random).map_err(CmdError::internal)?;
    Ok(random.iter().map(|b| format!("{b:02x}")).collect())
}

fn gather(state: &AppState, topic: &Topic) -> CmdResult<Report> {
    let config = state.with_vault(|v| Ok(v.data().local.clone()))?;
    // Ask the model server first: without it nothing is fetched from anywhere.
    local_ai::models(&config)?;
    let readings: Vec<_> = topic.sources.iter().filter_map(|url| research::reading(url, &watcher::fetch(state, url)?)).collect();
    if readings.is_empty() {
        return Err(CmdError::new("network", "none of the sources could be read"));
    }
    let text = local_ai::chat(&config, &research::prompt(topic, &readings))?;
    Ok(Report {
        id: report_id()?,
        topic_id: topic.id.clone(),
        name: topic.name.clone(),
        made_ms: now_ms(),
        text,
        sources: readings.into_iter().map(|r| r.source).collect(),
        unread: true,
    })
}

/// Research one topic and keep the report, unless the vault changed meanwhile.
fn run(app: &AppHandle, state: &AppState, topic: &Topic) -> CmdResult<()> {
    let _one = state.research.running.lock();
    let epoch = state.research.epoch.load(Ordering::SeqCst);
    state.research.working.store(true, Ordering::SeqCst);
    tray::relabel(app);
    let made = gather(state, topic);
    state.research.working.store(false, Ordering::SeqCst);
    let same = || state.research.epoch.load(Ordering::SeqCst) == epoch;
    let saved = state.edit(|d| {
        if !same() {
            return Err(core_vault::Error::InvalidInput("the vault was closed"));
        }
        match &made {
            Ok(report) => {
                research::attempted(d, &topic.id, report.made_ms);
                research::add_report(d, report.clone());
            }
            Err(_) => research::retry_later(d, &topic.id, now_ms()),
        }
        Ok(())
    });
    tray::relabel(app);
    let report = made?;
    saved?;
    if !state.quiet_notices.load(Ordering::Relaxed) {
        // Not even the topic: Windows keeps notices outside the vault.
        let _ = app.notification().builder().title(core_vault::lang::DISPLAY_NAME).body(core_vault::lang::tr("Yeni araştırma raporu hazır")).show();
    }
    let _ = app.emit_to(panes::MAIN_LABEL, EVT_RESEARCH, &report.name);
    Ok(())
}

// ───────────────────────────── commands ─────────────────────────────

#[derive(serde::Serialize)]
pub struct Desk {
    topics: Vec<Topic>,
    reports: Vec<Report>,
}

#[tauri::command]
pub async fn research_list(state: State<'_, AppState>) -> CmdResult<Desk> {
    state.with_vault(|v| Ok(Desk { topics: v.data().topics.clone(), reports: v.data().reports.clone() }))
}

#[tauri::command]
pub async fn research_save(app: AppHandle, state: State<'_, AppState>, topic: Topic) -> CmdResult<()> {
    state.edit(|d| research::save_topic(d, topic))?;
    refresh(&app, &state);
    Ok(())
}

#[tauri::command]
pub async fn research_remove(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.edit(|d| {
        research::remove_topic(d, &id);
        Ok(())
    })?;
    refresh(&app, &state);
    Ok(())
}

/// "Şimdi araştır".
#[tauri::command]
pub async fn research_run(app: AppHandle, id: String) -> CmdResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let topic = state
            .with_vault(|v| Ok(v.data().topics.iter().find(|t| t.id == id).cloned()))?
            .ok_or_else(|| CmdError::new("not_found", "no such topic"))?;
        run(&app, &state, &topic)
    })
    .await
    .map_err(CmdError::internal)?
}

/// The reports have been looked at.
#[tauri::command]
pub async fn research_seen(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    if state.with_vault(|v| Ok(v.data().reports.iter().any(|r| r.unread)))? {
        state.edit(|d| {
            research::mark_read(d);
            Ok(())
        })?;
        tray::relabel(&app);
    }
    Ok(())
}

#[tauri::command]
pub async fn research_report_remove(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.edit(|d| {
        research::remove_report(d, &id);
        Ok(())
    })?;
    tray::relabel(&app);
    Ok(())
}
