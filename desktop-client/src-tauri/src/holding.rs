//! Downloads that outlive their page.
//!
//! The engine goes on writing the file when the webview that began a download is closed, but it
//! tells nobody any more: measured, such a download stays at the byte it had when the page went.
//! So a webview with a running download is not closed. Its page is replaced by an empty one, it is
//! taken out of sight and out of the list of pages, and it goes when its last download has ended.
//!
//! Locking the vault does the same, after the user's choice (Ayarlar › İndirmeler): go on, pause or
//! cancel. Downloads of private, temporary and tunnelled pages never outlive the lock.

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, path::Path, sync::atomic::Ordering, time::Duration};
use tauri::{AppHandle, LogicalSize, Manager, State, Url, Webview};

use crate::{containers, downloads::Unfinished, downloads_changed, fetching, page_commands, tools, AppState, CmdError, CmdResult};

/// The file, beside the vault, that keeps the choice; without one downloads go on.
pub const MARKER: &str = "downloads.lock";
/// How long a page may take to give way to the empty one.
const EMPTYING: Duration = Duration::from_secs(3);

struct Held {
    label: String,
    pane: String,
}

static HELD: Mutex<Vec<Held>> = Mutex::new(Vec::new());
/// Tabs whose webview was held once: the next one needs another label.
static AGAIN: Mutex<Option<HashMap<String, u32>>> = Mutex::new(None);

pub(crate) fn label(id: &str) -> String {
    match AGAIN.lock().as_ref().and_then(|m| m.get(id)) {
        Some(n) => format!("pane-{id}:{n}"),
        None => format!("pane-{id}"),
    }
}

/// Whether a page with these belongings leaves nothing behind.
pub fn is_ephemeral(private: bool, container: &str, tunnel: &str) -> bool {
    private || !tunnel.is_empty() || container == containers::TEMPORARY
}

fn engine_downloads(state: &AppState, pane: &str) -> Vec<Unfinished> {
    state.downloads.unfinished().into_iter().filter(|d| d.engine && d.pane == pane).collect()
}

/// Close the webview of tab `id`, or keep it, emptied, while it has a download to finish.
pub(crate) fn close(app: &AppHandle, state: &AppState, id: &str, wv: &Webview) -> tauri::Result<()> {
    let (private, own_folder) = {
        let entries = state.panes.entries.lock();
        entries.get(id).map_or((false, false), |e| (e.private, !e.private && is_ephemeral(false, &e.container, &e.tunnel)))
    };
    // The folder of such a tab is deleted with it.
    if own_folder {
        engine_downloads(state, id).iter().for_each(|d| page_commands::stop_download(app, state, d.id));
    }
    // The last private page ends the private session, and its downloads with it.
    if private && !state.panes.entries.lock().iter().any(|(other, e)| e.private && other != id) {
        cancel_ephemeral(app, state);
    }
    if engine_downloads(state, id).is_empty() {
        return wv.close();
    }
    let kept = Held { label: wv.label().to_owned(), pane: id.to_owned() };
    let label = kept.label.clone();
    HELD.lock().push(kept);
    *AGAIN.lock().get_or_insert_default().entry(id.to_owned()).or_insert(0) += 1;
    let _ = wv.hide();
    let _ = wv.set_size(LogicalSize::new(1.0, 1.0));
    #[cfg(windows)]
    let _ = wv.with_webview(|platform| crate::webview2::empty(&platform));
    make_sure_it_is_empty(app, label);
    Ok(())
}

/// A page that would not go takes its downloads with it: nothing of it may stay open.
fn make_sure_it_is_empty(app: &AppHandle, label: String) {
    let app = app.clone();
    std::thread::spawn(move || {
        let end = std::time::Instant::now() + EMPTYING;
        while std::time::Instant::now() < end {
            std::thread::sleep(Duration::from_millis(100));
            let Some(wv) = app.get_webview(&label) else { return };
            if wv.url().is_ok_and(|u| u.as_str() == "about:blank") {
                let _ = tools::devtools(&wv, "Page.resetNavigationHistory", "{}".into());
                return sweep(&app);
            }
        }
        let state = app.state::<AppState>();
        let pane = HELD.lock().iter().find(|h| h.label == label).map(|h| h.pane.clone());
        if let Some(pane) = pane {
            engine_downloads(&state, &pane).iter().for_each(|d| page_commands::stop_download(&app, &state, d.id));
        }
        sweep(&app);
    });
}

/// A download may have ended.
pub(crate) fn sweep_soon(app: &AppHandle) {
    if !HELD.lock().is_empty() {
        let app = app.clone();
        std::thread::spawn(move || sweep(&app));
    }
}

/// Close the held webviews whose downloads have ended. Not for the main thread.
pub(crate) fn sweep(app: &AppHandle) {
    if HELD.lock().is_empty() {
        return;
    }
    let Some(state) = app.try_state::<AppState>() else { return };
    let busy = state.downloads.unfinished();
    let done: Vec<Held> = {
        let mut held = HELD.lock();
        let (stay, go) = held.drain(..).partition(|h| busy.iter().any(|d| d.engine && d.pane == h.pane));
        *held = stay;
        go
    };
    for h in done {
        if let Some(wv) = app.get_webview(&h.label) {
            let _ = wv.close();
        }
    }
}

fn cancel_ephemeral(app: &AppHandle, state: &AppState) {
    for d in state.downloads.unfinished().iter().filter(|d| d.ephemeral) {
        page_commands::stop_download(app, state, d.id);
    }
}

// ───────────────────────────── the lock ─────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AtLock {
    Continue,
    Pause,
    Cancel,
}

pub fn at_lock_choice(data_dir: &Path) -> AtLock {
    match std::fs::read_to_string(data_dir.join(MARKER)).unwrap_or_default().trim() {
        "pause" => AtLock::Pause,
        "cancel" => AtLock::Cancel,
        _ => AtLock::Continue,
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Fate {
    GoOn,
    Pause,
    Cancel,
}

/// Pausing one the server cannot continue would lose it, so that one goes on.
fn fate(choice: AtLock, d: &Unfinished) -> Fate {
    match choice {
        _ if d.ephemeral => Fate::Cancel,
        AtLock::Cancel => Fate::Cancel,
        AtLock::Pause if d.resumable => Fate::Pause,
        AtLock::Pause | AtLock::Continue => Fate::GoOn,
    }
}

/// The vault is being locked; the pages are closed right after this.
pub(crate) fn at_lock(app: &AppHandle, state: &AppState) {
    let choice = at_lock_choice(&state.data_dir);
    for d in state.downloads.unfinished() {
        match fate(choice, &d) {
            Fate::GoOn => {}
            Fate::Pause => pause(app, state, d.id, true),
            Fate::Cancel => page_commands::stop_download(app, state, d.id),
        }
    }
}

/// A vault was opened: what its lock had paused goes on.
pub(crate) fn after_open(app: &AppHandle, state: &AppState) {
    let decoy = state.decoy_session.load(Ordering::SeqCst);
    for d in state.downloads.unfinished().iter().filter(|d| d.by_lock && d.decoy == decoy) {
        page_commands::resume_download(app, state, d.id);
    }
}

fn pause(app: &AppHandle, state: &AppState, id: u64, by_lock: bool) {
    if state.downloads.pause(id, by_lock) {
        #[cfg(windows)]
        let _ = app.run_on_main_thread(move || crate::webview2::pause_download(id));
        downloads_changed(app);
    }
}

// ───────────────────────────── commands ─────────────────────────────

/// Only the open vault's own downloads; a locked one has none to show.
pub(crate) fn mine(state: &AppState, id: u64) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    state.downloads.is_mine(id).then_some(()).ok_or_else(|| CmdError::new("not_found", "no such download"))
}

/// Ask the server whether the rest could be fetched later. No answer counts as "no".
#[tauri::command]
pub(crate) async fn download_resumable(app: AppHandle, state: State<'_, AppState>, id: u64) -> CmdResult<bool> {
    mine(&state, id)?;
    if let Some(known) = state.downloads.get(id).and_then(|d| d.resumable) {
        return Ok(known);
    }
    let can = ask(&app, &state, id).await;
    state.downloads.set_resumable(id, can);
    Ok(can)
}

async fn ask(app: &AppHandle, state: &AppState, id: u64) -> bool {
    let Some((url, total)) = state.downloads.page_source(id) else { return false };
    if state.panes.refuse_tunnelled(&state.downloads.pane_of(id)).is_err() {
        return false;
    }
    let Ok(url) = Url::parse(&url) else { return false };
    // Without the page's cookies another answer may come back: then the size differs.
    fetching::look(app, url).await.is_ok_and(|found| found.can_go_on() && (total == 0 || found.total == total))
}

/// With "pause" chosen the lock needs the answer at once, so it is asked as a download begins.
pub(crate) fn learn(app: &AppHandle, id: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        if at_lock_choice(&state.data_dir) == AtLock::Pause && state.downloads.get(id).is_some_and(|d| d.resumable.is_none()) {
            let can = ask(&app, &state, id).await;
            state.downloads.set_resumable(id, can);
        }
    });
}

#[tauri::command]
pub(crate) fn download_pause(app: AppHandle, state: State<'_, AppState>, id: u64) -> CmdResult<()> {
    mine(&state, id)?;
    pause(&app, &state, id, false);
    Ok(())
}

#[tauri::command]
pub(crate) fn downloads_at_lock(state: State<'_, AppState>) -> AtLock {
    at_lock_choice(&state.data_dir)
}

#[tauri::command]
pub(crate) fn downloads_at_lock_set(app: AppHandle, state: State<'_, AppState>, choice: AtLock) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    let path = state.data_dir.join(MARKER);
    match choice {
        AtLock::Continue if !path.exists() => {}
        AtLock::Continue => std::fs::remove_file(path).map_err(core_vault::Error::from)?,
        AtLock::Pause => std::fs::write(path, "pause").map_err(core_vault::Error::from)?,
        AtLock::Cancel => std::fs::write(path, "cancel").map_err(core_vault::Error::from)?,
    }
    state.downloads.unfinished().iter().for_each(|d| learn(&app, d.id));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(ephemeral: bool, resumable: bool) -> Unfinished {
        Unfinished { id: 1, pane: "t1".into(), ephemeral, decoy: false, by_lock: false, resumable, engine: true }
    }

    #[test]
    fn the_lock_never_loses_a_download_that_was_only_to_be_paused() {
        assert_eq!(fate(AtLock::Continue, &one(false, false)), Fate::GoOn);
        assert_eq!(fate(AtLock::Pause, &one(false, true)), Fate::Pause);
        assert_eq!(fate(AtLock::Pause, &one(false, false)), Fate::GoOn);
        assert_eq!(fate(AtLock::Cancel, &one(false, true)), Fate::Cancel);
        for choice in [AtLock::Continue, AtLock::Pause, AtLock::Cancel] {
            assert_eq!(fate(choice, &one(true, true)), Fate::Cancel, "a private download ends with the lock");
        }
    }

    #[test]
    fn downloads_go_on_unless_the_file_says_otherwise() {
        let dir = std::env::temp_dir().join(format!("kz-hold-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(at_lock_choice(&dir), AtLock::Continue);
        for (text, choice) in [("pause", AtLock::Pause), ("cancel\n", AtLock::Cancel), ("?", AtLock::Continue)] {
            std::fs::write(dir.join(MARKER), text).unwrap();
            assert_eq!(at_lock_choice(&dir), choice);
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn pages_that_leave_nothing_behind() {
        assert!(is_ephemeral(true, "", "") && is_ephemeral(false, "temp", "") && is_ephemeral(false, "work", "tr"));
        assert!(!is_ephemeral(false, "", "") && !is_ephemeral(false, "work", "") && !is_ephemeral(false, "ws-work", ""));
    }
}
