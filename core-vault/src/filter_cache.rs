//! Offline cache of the last verified filter list.
//!
//! Hot-reloaded lists are written next to the vault so the next start (which
//! may be offline) begins with the newest list instead of the built-in
//! baseline. Shared by every client so desktop and mobile behave identically.

use crate::shield::Shield;
use std::path::Path;

const DIR: &str = "filters";
const LIST_FILE: &str = "active.txt";
const SERIAL_FILE: &str = "active.serial";

/// Write `bytes` to `path` through a sibling temp file + rename, so a crash
/// can never leave a half-written cache.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(tmp, path)
}

/// Persist a verified list and its manifest serial under `dir/filters/`.
/// The list is written first: a crash in between leaves a newer list with an
/// older serial, which merely causes one redundant re-download.
pub fn persist_filters(dir: &Path, text: &str, serial: u64) -> std::io::Result<()> {
    let base = dir.join(DIR);
    write_atomic(&base.join(LIST_FILE), text.as_bytes())?;
    write_atomic(&base.join(SERIAL_FILE), serial.to_string().as_bytes())
}

/// Load the cached list into `shield`. Returns the cached serial, or `0` when
/// there is no usable cache (the built-in baseline stays active).
pub fn load_persisted_filters(shield: &Shield, dir: &Path) -> u64 {
    let base = dir.join(DIR);
    let (Ok(text), Ok(serial)) = (
        std::fs::read_to_string(base.join(LIST_FILE)),
        std::fs::read_to_string(base.join(SERIAL_FILE)),
    ) else {
        return 0;
    };
    match (serial.trim().parse::<u64>(), shield.hot_reload(&text)) {
        (Ok(serial), Ok(_)) => serial,
        _ => 0, // unreadable cache: keep the built-in baseline
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shield::{Request, ResourceType};
    use tempfile::tempdir;

    #[test]
    fn persisted_filters_round_trip_and_survive_garbage() {
        let d = tempdir().unwrap();
        let shield = Shield::with_defaults();
        assert_eq!(load_persisted_filters(&shield, d.path()), 0, "nothing persisted yet");

        persist_filters(d.path(), "||cached-tracker.net^\n", 77).unwrap();
        let fresh = Shield::new_empty();
        assert_eq!(load_persisted_filters(&fresh, d.path()), 77);
        assert!(fresh
            .check(&Request {
                url: "https://cached-tracker.net/x",
                source_url: None,
                resource_type: ResourceType::Script
            })
            .is_blocked());

        std::fs::write(d.path().join("filters/active.txt"), "! nothing usable\n").unwrap();
        let kept = Shield::with_defaults();
        let before = kept.stats().rules;
        assert_eq!(load_persisted_filters(&kept, d.path()), 0);
        assert_eq!(kept.stats().rules, before, "bad cache must not wipe the baseline");

        std::fs::write(d.path().join("filters/active.serial"), "not-a-number").unwrap();
        assert_eq!(load_persisted_filters(&Shield::with_defaults(), d.path()), 0);
    }

    #[test]
    fn write_atomic_replaces_and_leaves_no_temp_file() {
        let d = tempdir().unwrap();
        let p = d.path().join("a/b/file.txt");
        write_atomic(&p, b"one").unwrap();
        write_atomic(&p, b"two").unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"two");
        assert!(!p.with_extension("tmp").exists());
    }
}
