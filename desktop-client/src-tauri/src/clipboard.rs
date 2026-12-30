//! The one door to the clipboard.
//!
//! Windows lets every thread of a program in at once when the clipboard is opened without a window,
//! and frees what one of them is still reading as soon as another closes it. Two reads at the same
//! moment ended KUZGUN that way. So one thread does all of it, one thing after another, and opens
//! the clipboard in the name of a window of its own, which keeps everything else out meanwhile.
//!
//! Nobody waits for ever: a clipboard held shut by another program is tried again, with growing
//! pauses, until the caller's time is up. Reads asked for while one is still to come share its
//! answer. Locking the vault sends everyone who waits away empty-handed. What is on the clipboard
//! is never written to a log, an error or a file, and copies made on the way are wiped.

use crate::{CmdError, CmdResult};
use core_vault::crypto::blake3_hash;
use parking_lot::{Condvar, Mutex};
use std::{
    collections::VecDeque,
    sync::Arc,
    thread::JoinHandle,
    time::{Duration, Instant},
};
use zeroize::Zeroizing;

#[cfg_attr(all(windows, not(feature = "e2e")), path = "clipboard/windows.rs")]
#[cfg_attr(feature = "e2e", path = "clipboard/pretend.rs")]
#[cfg_attr(not(any(windows, feature = "e2e")), path = "clipboard/elsewhere.rs")]
mod system;
#[cfg(feature = "e2e")]
pub use system::PRETEND;

/// How long a caller waits for a clipboard that another program holds.
const PATIENCE: Duration = Duration::from_millis(1000);
/// How much longer for a change that has already begun.
const LANDING: Duration = Duration::from_millis(1000);
const FIRST_PAUSE: Duration = Duration::from_millis(4);
const LONGEST_PAUSE: Duration = Duration::from_millis(64);
/// Asking faster than the clipboard answers does not pile up without end.
const LONGEST_LINE: usize = 64;

type Text = Zeroizing<String>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trouble {
    /// Another program did not let go of it in time.
    Busy,
    /// The vault was locked while this waited.
    Dropped,
    /// It was opened, but would not take the text.
    Refused,
    /// The change had begun and no answer came: it may be there or not.
    Unsure,
}

impl From<Trouble> for CmdError {
    fn from(trouble: Trouble) -> Self {
        CmdError::new("io", match trouble {
            Trouble::Busy => "the clipboard is in use by another program",
            Trouble::Dropped => "the vault was locked",
            Trouble::Refused | Trouble::Unsure => "the clipboard did not take the text",
        })
    }
}

/// The system's clipboard. Closed again when what `open` gave is dropped.
trait Board {
    type Open: Opened;
    /// `None` while another program has it.
    fn open(&mut self) -> Option<Self::Open>;
}

trait Opened {
    fn text(&mut self) -> Option<Text>;
    /// `secret`: kept out of the clipboard history and the cloud.
    fn put(&mut self, text: &str, secret: bool) -> bool;
    fn clear(&mut self) -> bool;
}

enum Wish {
    Read,
    Put { text: Text, secret: bool },
    /// Clear it if it still holds one of these texts, known by their hashes only.
    TakeOff(Vec<[u8; 32]>),
}

type Answer = Result<Option<Text>, Trouble>;

enum Stage {
    Waiting,
    /// A change has begun: from here on it can no longer be called back.
    Begun,
    Answered(Answer),
    Left,
}

struct Slot {
    stage: Mutex<Stage>,
    rung: Condvar,
}

impl Slot {
    fn wanted(&self) -> bool {
        matches!(*self.stage.lock(), Stage::Waiting)
    }

    /// The last moment to say no. True if the change may go ahead.
    fn begin(&self) -> bool {
        let mut stage = self.stage.lock();
        let go = matches!(*stage, Stage::Waiting);
        if go {
            *stage = Stage::Begun;
        }
        go
    }

    fn answer(&self, answer: Answer) {
        let mut stage = self.stage.lock();
        if matches!(*stage, Stage::Waiting | Stage::Begun) {
            *stage = Stage::Answered(answer);
            self.rung.notify_all();
        }
    }

    fn drop_waiting(&self) {
        let mut stage = self.stage.lock();
        if matches!(*stage, Stage::Waiting) {
            *stage = Stage::Answered(Err(Trouble::Dropped));
            self.rung.notify_all();
        }
    }

    fn wait(&self, patience: Duration) -> Answer {
        let mut stage = self.stage.lock();
        let mut until = Instant::now() + patience;
        let mut landing = false;
        loop {
            if matches!(*stage, Stage::Answered(_)) {
                let Stage::Answered(answer) = std::mem::replace(&mut *stage, Stage::Left) else { unreachable!() };
                return answer;
            }
            if self.rung.wait_until(&mut stage, until).timed_out() {
                match *stage {
                    Stage::Answered(_) => {}
                    Stage::Begun if !landing => {
                        landing = true;
                        until = Instant::now() + LANDING;
                    }
                    Stage::Begun => {
                        *stage = Stage::Left;
                        return Err(Trouble::Unsure);
                    }
                    Stage::Waiting | Stage::Left => {
                        *stage = Stage::Left;
                        return Err(Trouble::Busy);
                    }
                }
            }
        }
    }
}

struct Job {
    wish: Wish,
    slot: Arc<Slot>,
}

#[derive(Default)]
struct Line {
    waiting: VecDeque<Job>,
    /// Those the worker is busy with, so that a lock can send them away too.
    current: Vec<Arc<Slot>>,
    worker: Option<JoinHandle<()>>,
}

struct Desk {
    line: Mutex<Line>,
    bell: Condvar,
}

impl Desk {
    const fn new() -> Self {
        let line = Line { waiting: VecDeque::new(), current: Vec::new(), worker: None };
        Desk { line: Mutex::new(line), bell: Condvar::new() }
    }

    fn ask<B: Board + Send + 'static>(self: &'static Desk, board: impl FnOnce() -> B, wish: Wish, patience: Duration) -> Answer {
        let slot = Arc::new(Slot { stage: Mutex::new(Stage::Waiting), rung: Condvar::new() });
        {
            let mut line = self.line.lock();
            if line.waiting.len() >= LONGEST_LINE {
                line.waiting.retain(|job| job.slot.wanted());
                if line.waiting.len() >= LONGEST_LINE {
                    return Err(Trouble::Busy);
                }
            }
            line.waiting.push_back(Job { wish, slot: slot.clone() });
            // Started with the first use; asleep until there is something to do.
            if line.worker.as_ref().is_none_or(|w| w.is_finished()) {
                let mut board = board();
                let worker = std::thread::Builder::new().name("clipboard".into()).spawn(move || self.work(&mut board));
                line.worker = Some(worker.map_err(|_| Trouble::Refused)?);
            }
        }
        self.bell.notify_one();
        slot.wait(patience)
    }

    /// Everyone who still waits goes away with nothing. A change that has begun is finished.
    fn drop_waiting(&self) {
        let mut line = self.line.lock();
        for job in line.waiting.drain(..) {
            job.slot.drop_waiting();
        }
        for slot in &line.current {
            slot.drop_waiting();
        }
    }

    fn work(&self, board: &mut impl Board) {
        loop {
            let (wish, slots) = {
                let mut line = self.line.lock();
                line.current.clear();
                let first = loop {
                    match line.waiting.pop_front() {
                        Some(job) => break job,
                        None => self.bell.wait(&mut line),
                    }
                };
                let mut slots = vec![first.slot];
                // Nothing changes the clipboard between reads that stand next to each other in the line.
                while matches!(first.wish, Wish::Read) && line.waiting.front().is_some_and(|job| matches!(job.wish, Wish::Read)) {
                    slots.extend(line.waiting.pop_front().map(|job| job.slot));
                }
                line.current = slots.clone();
                (first.wish, slots)
            };
            let answer = serve(board, &wish, &slots);
            for slot in &slots {
                slot.answer(answer.clone());
            }
        }
    }
}

fn serve(board: &mut impl Board, wish: &Wish, slots: &[Arc<Slot>]) -> Answer {
    let wanted = || slots.iter().any(|s| s.wanted());
    let mut pause = FIRST_PAUSE;
    let mut open = loop {
        if !wanted() {
            return Err(Trouble::Busy);
        }
        if let Some(open) = board.open() {
            break open;
        }
        std::thread::sleep(pause);
        pause = (pause * 2).min(LONGEST_PAUSE);
    };
    match wish {
        Wish::Read => Ok(open.text()),
        // A change has exactly one asker.
        _ if !slots[0].begin() => Err(Trouble::Busy),
        Wish::Put { text, secret } => open.put(text, *secret).then_some(None).ok_or(Trouble::Refused),
        Wish::TakeOff(ours) => {
            let holds = open.text().is_some_and(|text| ours.contains(&blake3_hash(text.as_bytes())));
            (!holds || open.clear()).then_some(None).ok_or(Trouble::Refused)
        }
    }
}

// ───────────────────────────── what the rest of KUZGUN uses ─────────────────────────────

static DESK: Desk = Desk::new();

fn ask(wish: Wish) -> Answer {
    DESK.ask(|| system::System, wish, PATIENCE)
}

/// The text on the clipboard; `None` when there is none or it could not be read.
pub fn text() -> Option<Text> {
    ask(Wish::Read).ok().flatten()
}

pub fn set(text: &str) -> Result<(), Trouble> {
    ask(Wish::Put { text: Zeroizing::new(text.to_string()), secret: false }).map(drop)
}

/// A password or one-time code: kept out of Windows' clipboard history and cloud clipboard.
pub fn set_secret(text: &str) -> Result<(), Trouble> {
    ask(Wish::Put { text: Zeroizing::new(text.to_string()), secret: true }).map(drop)
}

/// Clear the clipboard if it still holds one of these texts. Looked at and cleared in one go, so
/// what the user copies in between is never taken.
/// False if it could not be looked at.
pub fn take_off(ours: Vec<[u8; 32]>) -> bool {
    ask(Wish::TakeOff(ours)).is_ok()
}

/// The vault is being locked, or KUZGUN closed.
pub fn drop_waiting() {
    DESK.drop_waiting();
}

/// Waiting for the clipboard is no work for a thread that others need.
pub async fn apart<T: Send + 'static>(work: impl FnOnce() -> CmdResult<T> + Send + 'static) -> CmdResult<T> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(CmdError::internal)?
}

#[cfg(all(test, windows))]
mod station;
#[cfg(test)]
mod tests;
