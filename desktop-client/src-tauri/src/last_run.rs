//! Whether the last run ended as it should. A small file exists while a vault is open and goes
//! with a lock or an exit; finding it when a vault is opened means that KUZGUN was cut off.
//!
//! The file lies outside the vault, so it holds two numbers and nothing about any page: how many
//! runs in a row were cut off, and which tab of the saved session was in front.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::{AppState, CmdResult};

const FILE: &str = "last-run.json";

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct LastRun {
    /// Runs in a row that were cut off; 0 after an ordinary end.
    cut_off: u32,
    /// Place in the saved session of the tab that was in front.
    front: Option<u32>,
    /// The end was noticed and noted when it happened: the interface or the engine was lost.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    noted: bool,
}

/// What stands in the file for this run; `None` while no vault is open.
static NOW: Mutex<Option<LastRun>> = Mutex::new(None);
/// The interface or the engine died: the lock that follows is not an ordinary end.
static BROKEN: AtomicBool = AtomicBool::new(false);

fn write(dir: &Path, run: LastRun) {
    if let Ok(bytes) = serde_json::to_vec(&run) {
        let _ = core_vault::filter_cache::write_atomic(&dir.join(FILE), &bytes);
    }
}

fn begin(dir: &Path) -> LastRun {
    let mut now = NOW.lock();
    if now.is_some() {
        // The interface was only drawn again.
        return LastRun::default();
    }
    BROKEN.store(false, Ordering::SeqCst);
    // The mark was last written when a tab came to the front: the nearest thing to the moment of the end.
    let seen = std::fs::metadata(dir.join(FILE)).and_then(|m| m.modified()).ok();
    let last = match std::fs::read(dir.join(FILE)) {
        // An unreadable file still says that it was left behind.
        Ok(bytes) => serde_json::from_slice::<LastRun>(&bytes).map(|r| LastRun { cut_off: r.cut_off.saturating_add(1), ..r }).unwrap_or(LastRun { cut_off: 1, ..LastRun::default() }),
        Err(_) => LastRun::default(),
    };
    if last.cut_off > 0 && !last.noted {
        // Windows' log is asked: not while the first screen waits for this answer.
        std::thread::spawn(move || crate::health::note_cut_off(seen));
    }
    let run = LastRun { cut_off: last.cut_off, ..LastRun::default() };
    write(dir, run);
    *now = Some(run);
    last
}

/// The vault was locked or KUZGUN closes.
pub(crate) fn end(dir: &Path) {
    let Some(was) = NOW.lock().take() else { return };
    if BROKEN.load(Ordering::SeqCst) {
        write(dir, LastRun { noted: true, ..was });
    } else {
        let _ = std::fs::remove_file(dir.join(FILE));
    }
}

/// The interface or the engine is gone, and the vault is about to be locked because of it.
pub(crate) fn broken() {
    BROKEN.store(true, Ordering::SeqCst);
}

/// A vault was opened: how did the run before it end?
#[tauri::command]
pub async fn run_begin(state: State<'_, AppState>) -> CmdResult<LastRun> {
    state.with_vault(|_| Ok(()))?;
    Ok(begin(&state.data_dir))
}

/// The tab in front, as its place in the saved session; nothing for a private or empty one.
#[tauri::command]
pub async fn run_front(state: State<'_, AppState>, front: Option<u32>) -> CmdResult<()> {
    let mut now = NOW.lock();
    if let Some(run) = now.as_mut().filter(|r| r.front != front) {
        run.front = front;
        write(&state.data_dir, *run);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // One test: the state is that of the whole program.
    #[test]
    fn counts_runs_that_were_cut_off_until_one_ends_well() {
        let dir = std::env::temp_dir().join(format!("kuzgun-last-run-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let cut = || *NOW.lock() = None;

        assert_eq!(begin(&dir), LastRun::default());
        assert_eq!(begin(&dir), LastRun::default(), "the same run is not its own crash");
        write(&dir, LastRun { front: Some(3), ..LastRun::default() });
        cut();
        assert_eq!(begin(&dir), LastRun { cut_off: 1, front: Some(3), noted: false });
        cut();
        assert_eq!(begin(&dir), LastRun { cut_off: 2, ..LastRun::default() });

        // The lock after a lost interface leaves the mark, an ordinary one takes it away.
        broken();
        end(&dir);
        assert_eq!(begin(&dir), LastRun { cut_off: 3, front: None, noted: true });
        end(&dir);
        assert!(!dir.join(FILE).exists());
        assert_eq!(begin(&dir), LastRun::default());
        cut();
        std::fs::write(dir.join(FILE), "{").unwrap();
        assert_eq!(begin(&dir), LastRun { cut_off: 1, ..LastRun::default() });
        end(&dir);
        let _ = std::fs::remove_dir_all(dir);
    }
}
