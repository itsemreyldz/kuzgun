//! One program in the eyes of Windows.
//!
//! The taskbar, Alt+Tab and the volume mixer group windows by an application identity. KUZGUN's shortcuts and
//! notices always carried one, the running program did not say it, and the engine opens the small player in a
//! window of its own process, which names itself something else: Windows then showed a second program beside
//! KUZGUN. Here the program states its identity, and every window the engine opens is given the same one, with
//! KUZGUN's icon and a name a person can read.
//!
//! Nothing is hidden: the engine's processes stay what they are in Task Manager. Only documented calls are used, on
//! windows that belong to this copy's own engine. Windows tells about them (`SetWinEventHook`); nothing polls.

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

/// What the shortcuts of both installers and the notices carry.
#[cfg(windows)]
const APP_ID: &str = "com.kuzgun.browser";
/// Where the small player was left. Two numbers and a switch, nothing about what was watched.
const FILE: &str = "player.place";
/// A press inside the small player and what the page says about it are this far apart at most.
const JUST_NOW: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Rect {
    fn width(self) -> i32 {
        self.right - self.left
    }
    fn height(self) -> i32 {
        self.bottom - self.top
    }
}

/// The small player as the user left it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Place {
    /// The box on the desktop; absent until the user moved or resized the window.
    #[serde(default)]
    at: Option<[i32; 4]>,
    #[serde(default = "yes")]
    pub on_top: bool,
}

fn yes() -> bool {
    true
}

impl Default for Place {
    fn default() -> Self {
        Place { at: None, on_top: true }
    }
}

/// Where a video of this shape goes: as wide as it was left, held by the corner it was nearest to, and whole on the
/// screen. `now` is the box the engine chose, whose shape is the video's.
fn placed(left: Rect, now: Rect, work: Rect) -> Rect {
    let (shape_w, shape_h) = (now.width().max(1), now.height().max(1));
    let mut width = left.width().clamp(1, work.width().max(1));
    let mut height = (i64::from(width) * i64::from(shape_h) / i64::from(shape_w)) as i32;
    if height > work.height() {
        height = work.height();
        width = (i64::from(height) * i64::from(shape_w) / i64::from(shape_h)) as i32;
    }
    let right_side = left.left - work.left > work.right - left.right;
    let lower_half = left.top - work.top > work.bottom - left.bottom;
    let x = if right_side { left.right - width } else { left.left };
    let y = if lower_half { left.bottom - height } else { left.top };
    let x = x.clamp(work.left, (work.right - width).max(work.left));
    let y = y.clamp(work.top, (work.bottom - height).max(work.top));
    Rect { left: x, top: y, right: x + width, bottom: y + height }
}

struct Kept {
    folder: Option<PathBuf>,
    place: Place,
}

static KEPT: Mutex<Kept> = Mutex::new(Kept { folder: None, place: Place { at: None, on_top: true } });
/// Portable copies: their pins and shortcuts carry no identity, so none is claimed for them.
static PORTABLE: AtomicBool = AtomicBool::new(false);
static STILL: AtomicBool = AtomicBool::new(false);
/// The last moment the user pressed something inside the small player that closed it.
static PRESSED: Mutex<Option<Instant>> = Mutex::new(None);

fn keep(change: impl FnOnce(&mut Place)) {
    let mut kept = KEPT.lock();
    change(&mut kept.place);
    if let (Some(folder), Ok(text)) = (&kept.folder, serde_json::to_vec(&kept.place)) {
        let _ = std::fs::write(folder.join(FILE), text);
    }
}

/// The user wants no movement: the small player is where it belongs at once.
pub fn still(on: bool) {
    STILL.store(on, Ordering::Relaxed);
}

/// Before the first window: say who this is, and remember how the small player was left.
pub fn begin(data_dir: &std::path::Path, portable: bool) {
    // Every copy the tests start is portable; this one behaves as an installed one does.
    #[cfg(feature = "e2e")]
    let portable = portable && std::env::var_os("KUZGUN_E2E_INSTALLED").is_none();
    PORTABLE.store(portable, Ordering::SeqCst);
    let place = std::fs::read(data_dir.join(FILE)).ok().and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default();
    *KEPT.lock() = Kept { folder: Some(data_dir.to_path_buf()), place };
    #[cfg(windows)]
    if !portable {
        engine::name_this_process();
    }
}

/// Whether the small player closed because the user pressed something in it, rather than the page taking it back.
/// Asked once: the answer is used up.
pub fn pressed_just_now() -> bool {
    PRESSED.lock().take().is_some_and(|at| at.elapsed() < JUST_NOW)
}

/// How the small player stands: whether it stays above other windows.
#[tauri::command]
pub fn player_place() -> Place {
    KEPT.lock().place
}

#[tauri::command]
pub fn player_on_top(on: bool) {
    keep(|place| place.on_top = on);
    #[cfg(windows)]
    engine::lift(on);
}

/// Its width as a share of the screen it is on. False when there is no small player.
#[tauri::command]
pub fn player_size(percent: u8) -> bool {
    let percent = i32::from(percent.clamp(10, 60));
    #[cfg(windows)]
    return engine::resize(percent);
    #[cfg(not(windows))]
    return percent < 0;
}

#[cfg(windows)]
pub use engine::{dress, follow};

#[cfg(windows)]
mod engine;
#[cfg(any(windows, test))]
mod throw;

#[cfg(test)]
mod tests;
