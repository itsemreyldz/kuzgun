//! What would be lost is said before the window closes, however it is closed: its own button, Alt+F4,
//! the taskbar or the tray.
//!
//! A finished download is only a temporary file until the user keeps it, and closing deletes it.
//! The interface knows about unsaved drawings and says so ahead of time ([`close_holds`]), so nothing has to be
//! asked of it at the last moment: a second try always closes, even when the interface is dead.

use crate::{downloads::DownloadState, launcher, panes::MAIN_LABEL, AppState};
use parking_lot::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

const EVT_CLOSING: &str = "kuzgun://closing";
/// The second half of a double click is not a second wish.
const SAME_WISH: Duration = Duration::from_millis(900);

/// The interface holds a drawing or marks nobody saved.
static HOLDS: AtomicBool = AtomicBool::new(false);
static LEAVING: AtomicBool = AtomicBool::new(false);
static ASKED: Mutex<Option<Instant>> = Mutex::new(None);

#[derive(Debug, PartialEq, Eq)]
enum Answer {
    Close,
    Ask,
    /// Asked a moment ago: neither close nor ask again.
    Wait,
}

fn judge(leaving: bool, something: bool, asked: Option<Duration>) -> Answer {
    match asked {
        _ if leaving || !something => Answer::Close,
        None => Answer::Ask,
        Some(ago) if ago < SAME_WISH => Answer::Wait,
        Some(_) => Answer::Close,
    }
}

/// Downloads the open vault may know of that closing would delete.
fn at_stake(state: &AppState) -> usize {
    use DownloadState::{Active, Interrupted, Paused, Ready};
    state.downloads.list().iter().filter(|d| matches!(d.state, Active | Paused | Interrupted | Ready)).count()
}

/// Whether KUZGUN may go now. If not, the interface has the question on screen.
pub(crate) fn may_close(app: &AppHandle) -> bool {
    let Some(state) = app.try_state::<AppState>() else { return true };
    let downloads = at_stake(&state);
    let something = downloads > 0 || HOLDS.load(Ordering::SeqCst);
    let mut asked = ASKED.lock();
    match judge(LEAVING.load(Ordering::SeqCst), something, asked.map(|at| at.elapsed())) {
        Answer::Close => true,
        Answer::Wait => false,
        Answer::Ask => {
            *asked = Some(Instant::now());
            drop(asked);
            launcher::show_main(app);
            app.emit_to(MAIN_LABEL, EVT_CLOSING, downloads).is_err()
        }
    }
}

/// The interface has something of the user's that is saved nowhere, or no longer.
#[tauri::command]
pub fn close_holds(on: bool) {
    HOLDS.store(on, Ordering::SeqCst);
}

/// The user stays: the next wish to close is asked about again.
#[tauri::command]
pub fn close_stay() {
    *ASKED.lock() = None;
}

#[tauri::command]
pub fn close_anyway(app: AppHandle, _state: State<'_, AppState>) {
    LEAVING.store(true, Ordering::SeqCst);
    // Through the event loop, so that copied secrets and unsaved downloads are wiped.
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn closing_is_asked_about_once_and_only_when_something_would_be_lost() {
        let long_ago = Some(Duration::from_secs(5));
        assert_eq!(judge(false, false, None), Answer::Close);
        assert_eq!(judge(false, true, None), Answer::Ask);
        // A double click on the button must not answer its own question.
        assert_eq!(judge(false, true, Some(Duration::from_millis(200))), Answer::Wait);
        assert_eq!(judge(false, true, long_ago), Answer::Close);
        assert_eq!(judge(true, true, None), Answer::Close);
        assert_eq!(judge(false, false, long_ago), Answer::Close);
    }
}
