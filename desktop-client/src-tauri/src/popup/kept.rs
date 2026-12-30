//! The popup window between two menus.
//!
//! A new window for every menu took a tenth of a second to open, and each one left about a megabyte in Windows' text
//! input process that comes back only when the person signs out (docs/lykia/DENEYLER.md). So the window stays, hidden.
//!
//! What was in a menu does not stay with it: the page first takes everything down and shows a frame with nothing in it,
//! says so, and only then is the window hidden. A page that does not say so in time loses its window. Locking the vault
//! and Windows running low on memory end the window as well.

use parking_lot::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewWindow};

use super::{Pending, LABEL};

/// How long the page may take to empty itself, and how long a kept window may take to draw the next menu.
const TO_EMPTY: Duration = Duration::from_millis(200);
const TO_DRAW: Duration = Duration::from_millis(1500);

#[derive(Debug, Default, PartialEq)]
pub(super) struct Kept {
    /// The page of this window has drawn something, so it listens and can be told to empty itself.
    listens: bool,
    /// Hidden, with nothing in it.
    resting: bool,
    /// The menu whose traces are being taken down; 0 when none.
    emptying: u64,
    /// The last menu that was drawn.
    drawn: u64,
}

impl Kept {
    /// The menu `serial` is over. Whether the page can be asked to empty itself; if not, the window has to go.
    fn over(&mut self, serial: u64) -> bool {
        self.emptying = if self.listens { serial } else { 0 };
        self.listens
    }

    /// The page says that nothing of `serial` is left. Whether the window may be hidden and kept.
    fn emptied(&mut self, serial: u64) -> bool {
        let kept = serial != 0 && self.emptying == serial;
        if kept {
            self.emptying = 0;
            self.resting = true;
        }
        kept
    }

    fn drew(&mut self, serial: u64) {
        self.listens = true;
        self.drawn = serial;
    }

    /// Whether a window is there to be used again. Whoever asks has it.
    fn take(&mut self) -> bool {
        std::mem::take(&mut self.resting)
    }
}

static KEPT: Mutex<Kept> = Mutex::new(Kept { listens: false, resting: false, emptying: 0, drawn: 0 });

/// Nothing is on the screen, although the window exists.
pub(crate) fn resting() -> bool {
    KEPT.lock().resting
}

pub(super) fn drew(serial: u64) {
    KEPT.lock().drew(serial);
}

/// A new window: nothing known of the last one holds.
pub(super) fn renewed() {
    *KEPT.lock() = Kept::default();
}

/// End the window for good.
pub(super) fn end(app: &AppHandle) {
    renewed();
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.close();
    }
}

/// Windows is short of memory: a window that shows nothing is the first thing to give back.
pub(crate) fn give_back(app: &AppHandle) {
    if resting() {
        end(app);
    }
}

/// The menu `serial` is over: empty the window and keep it, or end it.
pub(super) fn put_away(app: &AppHandle, serial: u64) {
    let Some(window) = app.get_webview_window(LABEL) else { return };
    if !KEPT.lock().over(serial) || window.eval(format!("window.__KZ_EMPTY__?.({serial})")).is_err() {
        return end(app);
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(TO_EMPTY).await;
        let late = KEPT.lock().emptying == serial;
        if late {
            end(&app);
        }
    });
}

/// The page has shown a frame with nothing in it. Runs on the main thread.
pub(super) fn emptied(app: &AppHandle, serial: u64) {
    if !KEPT.lock().emptied(serial) {
        return;
    }
    let Some(window) = app.get_webview_window(LABEL) else { return };
    let hidden = window.hide().and_then(|()| AsRef::<tauri::Webview>::as_ref(&window).hide());
    if hidden.is_err() {
        end(app);
    }
}

/// Wait until the last window rests or is gone, whichever it is. `Some` is a window to use again.
pub(super) async fn free(app: &AppHandle) -> Option<WebviewWindow> {
    for _ in 0..250 {
        let window = app.get_webview_window(LABEL)?;
        if KEPT.lock().take() {
            return Some(window);
        }
        tokio::time::sleep(Duration::from_millis(2)).await;
    }
    None
}

/// The kept page may have died unseen. If `serial` is not drawn in time, `again` builds a new window for it.
pub(super) fn watch(app: &AppHandle, pending: &'static Mutex<Option<Pending>>, serial: u64, again: impl FnOnce(&AppHandle) + Send + 'static) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(TO_DRAW).await;
        let _opening = super::OPENING.lock().await;
        let wanted = || pending.lock().as_ref().is_some_and(|p| p.serial == serial);
        if !wanted() || KEPT.lock().drawn == serial {
            return;
        }
        end(&app);
        if free(&app).await.is_none() && wanted() {
            again(&app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_is_kept_only_after_its_page_says_that_nothing_is_left() {
        let mut kept = Kept::default();
        assert!(!kept.over(1), "a page that has drawn nothing yet cannot answer");
        kept.drew(1);
        assert!(kept.over(1));
        assert!(!kept.take(), "not before the answer");
        assert!(kept.emptied(1));
        assert!(kept.take());
        assert!(!kept.take(), "one menu has it");
    }

    #[test]
    fn an_answer_about_another_menu_hides_nothing() {
        let mut kept = Kept::default();
        kept.drew(2);
        assert!(!kept.emptied(2), "nobody asked");
        assert!(!kept.emptied(0));
        assert!(kept.over(2));
        assert!(!kept.emptied(1), "a late answer of the menu before");
        assert!(kept.emptied(2));
    }
}
