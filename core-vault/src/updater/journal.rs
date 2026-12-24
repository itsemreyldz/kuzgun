//! What the updater remembers between two runs, outside the vault: when it last got an answer, what it was
//! about to install and whether that arrived. No address, no identity, nothing about the user.

use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::Duration;

/// How long after a good answer the next question is asked.
pub const INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);
/// The wait after the first failure; it doubles with each further one.
const RETRY: Duration = Duration::from_secs(15 * 60);
/// An installer that did not bring its version this often is not started by itself again.
pub const MOST_TRIES: u32 = 2;
const MOST_NOTES: usize = 4000;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Release {
    pub version: String,
    /// The version that started its installer.
    pub from: String,
    /// When it was published, as the signed manifest says it.
    pub date: String,
    pub notes: String,
    /// When its installer was started here, or (once installed) when it first ran.
    pub at_ms: u64,
    pub tries: u32,
    /// Its news was opened or put away.
    pub seen: bool,
}

impl Release {
    /// News worth a word by itself: another major or minor version, not a correction of the same one.
    pub fn is_news(&self) -> bool {
        let line = |v: &str| v.split(['.', '-']).take(2).map(str::to_owned).collect::<Vec<_>>();
        !self.seen && line(&self.version) != line(&self.from)
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Journal {
    /// The last time a signed answer was read and found good.
    pub checked_ms: u64,
    /// Failures in a row since then.
    pub failures: u32,
    /// The version the system notification has already named.
    pub announced: String,
    /// An installer was started and has not reported back.
    pub started: Option<Release>,
    pub installed: Option<Release>,
}

/// What became of an installer started in the run before.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Arrival {
    Nothing,
    Installed,
    /// The old version is still the one that runs.
    Failed(Release),
}

impl Journal {
    /// A missing or damaged file is an empty journal: it only paces and reports.
    pub fn read(path: &Path) -> Self {
        std::fs::read(path).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default()
    }

    pub fn write(&self, path: &Path) -> Result<()> {
        let raw = serde_json::to_vec(self)?;
        let fresh = path.with_extension("new");
        std::fs::write(&fresh, raw).and_then(|()| std::fs::rename(&fresh, path)).map_err(Error::Io)
    }

    pub fn answered(&mut self, now_ms: u64) {
        self.checked_ms = now_ms;
        self.failures = 0;
    }

    pub fn failed(&mut self) {
        self.failures = self.failures.saturating_add(1);
    }

    /// Whether the system still has to be told about this version. Says yes once.
    pub fn announce(&mut self, version: &str) -> bool {
        let new = self.announced != version;
        self.announced = version.into();
        new
    }

    pub fn starting(&mut self, from: &str, version: &str, date: &str, notes: &str, now_ms: u64) {
        let tries = self.started.as_ref().filter(|s| s.version == version).map_or(0, |s| s.tries) + 1;
        let notes = notes.chars().take(MOST_NOTES).collect();
        self.started = Some(Release { version: version.into(), from: from.into(), date: date.into(), notes, at_ms: now_ms, tries, seen: false });
    }

    /// Called once when the program starts: did the installer of the last run bring its version?
    pub fn arrive(&mut self, running: &str, now_ms: u64) -> Arrival {
        let Some(started) = self.started.clone() else { return Arrival::Nothing };
        if started.version != running {
            return Arrival::Failed(started);
        }
        self.started = None;
        self.installed = Some(Release { at_ms: now_ms, tries: 0, ..started });
        Arrival::Installed
    }

    /// Whether this version has failed to install too often to be fetched again without being asked.
    pub fn gave_up(&self, version: &str) -> bool {
        self.started.as_ref().is_some_and(|s| s.version == version && s.tries >= MOST_TRIES)
    }

    /// The pause before the next question. `spread` (0 to 1) moves it by up to a fifth either way, so that not every
    /// copy that started with its computer at nine o'clock asks at the same second.
    pub fn pause(&self, spread: f64) -> Duration {
        let base = match self.failures {
            0 => INTERVAL,
            n => RETRY.saturating_mul(1 << (n - 1).min(5)).min(INTERVAL),
        };
        base.mul_f64(0.8 + 0.4 * spread.clamp(0.0, 1.0))
    }
}

/// Room an update needs on the drive: the package, what it unpacks to, and some air.
pub fn room_for(package: u64) -> u64 {
    package.saturating_mul(4).saturating_add(200 * 1024 * 1024)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_longer_after_each_failure_but_never_longer_than_after_success() {
        let mut j = Journal::default();
        assert_eq!(j.pause(0.5), INTERVAL);
        let mut last = Duration::ZERO;
        for _ in 0..5 {
            j.failed();
            assert!(j.pause(0.5) > last && j.pause(0.5) < INTERVAL + Duration::from_secs(1));
            last = j.pause(0.5);
        }
        j.failures = u32::MAX;
        assert_eq!(j.pause(0.5), INTERVAL);
        assert!(j.pause(0.0) < j.pause(1.0));
        assert_eq!(j.pause(9.0), j.pause(1.0));
        j.answered(7);
        assert_eq!((j.checked_ms, j.failures), (7, 0));
    }

    #[test]
    fn knows_whether_the_installer_brought_its_version_and_stops_trying() {
        let mut j = Journal::default();
        assert_eq!(j.arrive("3.0.0", 1), Arrival::Nothing);
        for tries in 1..=MOST_TRIES {
            assert!(!j.gave_up("3.0.1"));
            j.starting("1.0.0", "3.0.1", "2026-12-24", &"ş".repeat(9000), 5);
            assert!(matches!(j.arrive("3.0.0", 6), Arrival::Failed(r) if r.tries == tries && r.notes.chars().count() == 4000));
        }
        assert!(j.gave_up("3.0.1") && !j.gave_up("3.0.2"));
        // Installed by hand after all.
        assert_eq!(j.arrive("3.0.1", 9), Arrival::Installed);
        assert_eq!(j.installed.as_ref().map(|r| (r.version.as_str(), r.at_ms)), Some(("3.0.1", 9)));
        assert!(j.started.is_none() && !j.gave_up("3.0.1"));
    }

    #[test]
    fn says_a_version_once_and_survives_a_damaged_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("updates.json");
        let mut j = Journal::read(&path);
        assert!(j.announce("3.0.1"));
        j.write(&path).unwrap();
        let mut j = Journal::read(&path);
        assert!(!j.announce("3.0.1") && j.announce("3.0.2"));
        std::fs::write(&path, b"{\"checked_ms\":").unwrap();
        assert_eq!(Journal::read(&path), Journal::default());
        assert!(room_for(u64::MAX) == u64::MAX && room_for(10) > 200 * 1024 * 1024);
    }
}
