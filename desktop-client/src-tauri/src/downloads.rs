//! Zero-trace download manager.
//!
//! Files land in a session cache inside the app's data directory. Nothing
//! reaches the user's folders until they press "Kaydet"; the cache and the list
//! are wiped on start, on exit and by "Oturumu Temizle". Files the user saved
//! are theirs and are never touched again. The list lives only in RAM.

use parking_lot::Mutex;
use serde::Serialize;
use std::{
    fs, io,
    path::{Path, PathBuf},
};

const MAX_ITEMS: usize = 200;
const MAX_NAME_CHARS: usize = 150;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadState {
    Active,
    /// Complete, waiting in the session cache.
    Ready,
    /// Moved to the user's download folder.
    Saved,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DownloadItem {
    pub id: u64,
    pub pane: String,
    pub file_name: String,
    /// Host only: the full address may carry tokens.
    pub host: String,
    pub received: u64,
    /// `0` when the server did not say.
    pub total: u64,
    pub state: DownloadState,
    #[serde(skip)]
    pub path: PathBuf,
}

/// A file name that is safe on every desktop file system. Server-provided names
/// never escape the directory they are placed in.
pub fn sanitize_file_name(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or_default();
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control() && !matches!(*c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        // Bidirectional overrides disguise extensions ("txt.exe" shown as "exe.txt").
        .filter(|c| !matches!(*c, '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
        .collect();
    let trimmed = cleaned.trim_matches([' ', '.']);
    if trimmed.is_empty() {
        return "indirme".into();
    }
    let mut name: String = trimmed.chars().take(MAX_NAME_CHARS).collect();
    if name.len() < trimmed.len() {
        // Keep the extension of an over-long name.
        if let Some((_, ext)) = trimmed.rsplit_once('.').filter(|(_, e)| e.len() <= 10) {
            name = trimmed.chars().take(MAX_NAME_CHARS - ext.len() - 1).collect::<String>() + "." + ext;
        }
    }
    let stem = name.split('.').next().unwrap_or_default().trim().to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.ends_with(|c: char| c.is_ascii_digit()));
    if reserved {
        format!("_{name}")
    } else {
        name
    }
}

/// `dir/name`, or `dir/name (n).ext` if that is taken (on disk or by `taken`).
pub fn unique_path(dir: &Path, name: &str, taken: impl Fn(&Path) -> bool) -> PathBuf {
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
        _ => (name, String::new()),
    };
    let mut candidate = dir.join(name);
    let mut n = 1u32;
    while candidate.exists() || taken(&candidate) {
        candidate = dir.join(format!("{stem} ({n}){ext}"));
        n += 1;
    }
    candidate
}

#[derive(Default)]
struct Inner {
    next_id: u64,
    items: Vec<DownloadItem>,
}

pub struct Downloads {
    cache_dir: PathBuf,
    inner: Mutex<Inner>,
}

impl Downloads {
    /// Starts empty: whatever a previous (possibly killed) session left is deleted.
    pub fn new(cache_dir: PathBuf) -> Self {
        let _ = fs::remove_dir_all(&cache_dir);
        Self { cache_dir, inner: Mutex::new(Inner::default()) }
    }

    /// Register a download and return its id and the cache path to write to.
    pub fn begin(&self, pane: &str, suggested: &str, host: &str, total: u64) -> io::Result<(u64, PathBuf)> {
        fs::create_dir_all(&self.cache_dir)?;
        let name = sanitize_file_name(suggested);
        let mut inner = self.inner.lock();
        let path = unique_path(&self.cache_dir, &name, |p| inner.items.iter().any(|i| i.path == p));
        inner.next_id += 1;
        let id = inner.next_id;
        inner.items.push(DownloadItem {
            id,
            pane: pane.to_string(),
            file_name: name,
            host: host.to_string(),
            received: 0,
            total,
            state: DownloadState::Active,
            path: path.clone(),
        });
        if inner.items.len() > MAX_ITEMS {
            if let Some(i) = inner.items.iter().position(|i| i.state != DownloadState::Active) {
                let old = inner.items.remove(i);
                self.delete_cached(&old);
            }
        }
        Ok((id, path))
    }

    /// Record progress. Returns `true` when the visible percentage (or, for
    /// unknown sizes, the megabyte count) changed and the UI should be told.
    pub fn progress(&self, id: u64, received: u64, total: u64) -> bool {
        let mut inner = self.inner.lock();
        let Some(item) = inner.items.iter_mut().find(|i| i.id == id && i.state == DownloadState::Active) else {
            return false;
        };
        let step = |r: u64, t: u64| r.saturating_mul(100).checked_div(t).unwrap_or(r >> 20);
        let before = (step(item.received, item.total), item.total);
        item.received = received;
        item.total = total;
        before != (step(received, total), total)
    }

    /// Move an active download to a final state; partial files are removed.
    pub fn finish(&self, id: u64, state: DownloadState) -> bool {
        let mut inner = self.inner.lock();
        let Some(item) = inner.items.iter_mut().find(|i| i.id == id && i.state == DownloadState::Active) else {
            return false;
        };
        item.state = state;
        if state == DownloadState::Ready {
            if item.total == 0 {
                item.total = item.received;
            }
            item.received = item.total;
        } else {
            self.delete_cached(item);
        }
        true
    }

    pub fn list(&self) -> Vec<DownloadItem> {
        self.inner.lock().items.iter().rev().cloned().collect()
    }

    pub fn get(&self, id: u64) -> Option<DownloadItem> {
        self.inner.lock().items.iter().find(|i| i.id == id).cloned()
    }

    /// Move a finished file into `dest_dir` (never overwriting anything).
    pub fn save(&self, id: u64, dest_dir: &Path) -> io::Result<PathBuf> {
        let mut inner = self.inner.lock();
        let item = inner
            .items
            .iter_mut()
            .find(|i| i.id == id && i.state == DownloadState::Ready)
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "download is not ready"))?;
        fs::create_dir_all(dest_dir)?;
        let dest = unique_path(dest_dir, &item.file_name, |_| false);
        // `rename` fails across drives; copying keeps Windows' mark-of-the-web stream.
        if fs::rename(&item.path, &dest).is_err() {
            fs::copy(&item.path, &dest)?;
            let _ = fs::remove_file(&item.path);
        }
        item.path = dest.clone();
        item.state = DownloadState::Saved;
        Ok(dest)
    }

    /// Forget one entry (a cached file is deleted, a saved one is kept).
    pub fn remove(&self, id: u64) {
        let mut inner = self.inner.lock();
        if let Some(i) = inner.items.iter().position(|i| i.id == id) {
            let item = inner.items.remove(i);
            self.delete_cached(&item);
        }
    }

    /// Drop the whole list and the session cache.
    pub fn wipe(&self) {
        self.inner.lock().items.clear();
        let _ = fs::remove_dir_all(&self.cache_dir);
    }

    fn delete_cached(&self, item: &DownloadItem) {
        if item.path.starts_with(&self.cache_dir) {
            let _ = fs::remove_file(&item.path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("kuzgun-dl-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn hostile_names_are_neutralised() {
        for (raw, want) in [
            ("report.pdf", "report.pdf"),
            ("../../Windows/evil.dll", "evil.dll"),
            ("C:\\x\\y.txt", "y.txt"),
            ("a<b>c:d\"e|f?g*.txt", "abcdefg.txt"),
            ("  ..hidden..  ", "hidden"),
            ("", "indirme"),
            ("...", "indirme"),
            ("CON.txt", "_CON.txt"),
            ("lpt1", "_lpt1"),
            ("invoice\u{202e}fdp.exe", "invoicefdp.exe"),
            ("rapor şubat.pdf", "rapor şubat.pdf"),
        ] {
            assert_eq!(sanitize_file_name(raw), want, "{raw:?}");
        }
        let long = sanitize_file_name(&format!("{}.tar", "a".repeat(400)));
        assert!(long.chars().count() <= MAX_NAME_CHARS && long.ends_with(".tar"));
    }

    #[test]
    fn lifecycle_cache_then_save_without_overwriting() {
        let root = scratch("life");
        let cache = root.join("cache");
        let dest = root.join("Downloads");
        let d = Downloads::new(cache.clone());

        let (a, path_a) = d.begin("t1", "r.txt", "x.example", 10).unwrap();
        let (b, path_b) = d.begin("t1", "r.txt", "x.example", 0).unwrap();
        assert_ne!(path_a, path_b);
        assert!(d.progress(a, 5, 10));
        assert!(!d.progress(a, 5, 10), "no visible change");
        assert!(d.save(a, &dest).is_err(), "still downloading");

        fs::write(&path_a, b"0123456789").unwrap();
        assert!(d.finish(a, DownloadState::Ready));
        assert!(!d.finish(a, DownloadState::Failed), "already final");

        fs::create_dir_all(&dest).unwrap();
        fs::write(dest.join("r.txt"), b"old").unwrap();
        let saved = d.save(a, &dest).unwrap();
        assert_eq!(saved, dest.join("r (1).txt"));
        assert_eq!(fs::read(dest.join("r.txt")).unwrap(), b"old");
        assert!(!path_a.exists());
        assert_eq!(d.get(a).unwrap().state, DownloadState::Saved);

        fs::write(&path_b, b"partial").unwrap();
        assert!(d.finish(b, DownloadState::Cancelled));
        assert!(!path_b.exists(), "partial file removed");
        assert_eq!(d.list().len(), 2);
        assert_eq!(d.list()[0].id, b, "newest first");

        d.remove(a);
        assert!(saved.exists(), "removing the entry keeps the user's file");
        d.wipe();
        assert!(d.list().is_empty() && !cache.exists() && saved.exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn a_new_session_starts_with_an_empty_cache() {
        let root = scratch("fresh");
        let cache = root.join("cache");
        fs::create_dir_all(&cache).unwrap();
        fs::write(cache.join("left-over.bin"), b"x").unwrap();
        let _d = Downloads::new(cache.clone());
        assert!(!cache.exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn the_local_path_is_never_sent_to_the_ui() {
        let root = scratch("wire");
        let d = Downloads::new(root.join("cache"));
        d.begin("t1", "a.bin", "x.example", 4).unwrap();
        let json = serde_json::to_string(&d.list()).unwrap();
        assert!(json.contains(r#""state":"active""#) && !json.contains("cache"));
        let _ = fs::remove_dir_all(root);
    }
}
