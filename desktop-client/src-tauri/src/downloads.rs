//! Session download manager.
//!
//! Files are staged under the profile, or the AppContainer's temporary
//! directory. Only "Kaydet" moves them to the user's download folder.
//! Cleanup runs at startup, on exit and on "Oturumu Temizle". The list
//! lives only in memory. Saved files are outside the cache.

pub mod segmented;
pub mod why;

use parking_lot::Mutex;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc,
    },
};
use segmented::Job;
use why::Why;

const MAX_ITEMS: usize = 200;
const MAX_NAME_CHARS: usize = 150;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadState {
    Active,
    /// The connection broke; what has arrived is kept and it can go on from there.
    Interrupted,
    /// Held by the user, or by the lock; goes on only when asked to.
    Paused,
    /// Complete, waiting in the session cache.
    Ready,
    /// Moved to the user's download folder.
    Saved,
    Failed,
    Cancelled,
}

#[derive(Clone, Serialize)]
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
    /// Of a failed one, when it is known.
    pub why: Option<Why>,
    #[serde(skip)]
    pub path: PathBuf,
    /// The full address, kept in memory only and never sent to the interface.
    #[serde(skip)]
    source: String,
    /// Connections of a download KUZGUN fetches itself; 0 for the engine's.
    pub parts: u8,
    /// Whether the server hands out the rest of the same file later; `None` until it was asked.
    pub resumable: Option<bool>,
    /// From a page that leaves nothing behind (private, temporary or tunnelled).
    #[serde(skip)]
    ephemeral: bool,
    /// Which vault was open when it began.
    #[serde(skip)]
    decoy: bool,
    /// Paused by the lock, so opening the vault lets it go on.
    #[serde(skip)]
    by_lock: bool,
    #[serde(skip)]
    job: Option<Arc<Job>>,
}

impl DownloadItem {
    fn stop(&self) {
        if let Some(job) = &self.job {
            job.stop();
        }
    }
}

/// A download that has not ended, as the lock sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unfinished {
    pub id: u64,
    pub pane: String,
    pub ephemeral: bool,
    pub decoy: bool,
    pub by_lock: bool,
    pub resumable: bool,
    /// The engine fetches it, so its page's webview has to stay.
    pub engine: bool,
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

/// SHA-256 of a file, as lowercase hexadecimal.
pub fn sha256_of(path: &Path) -> io::Result<String> {
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut chunk = vec![0u8; 256 * 1024];
    loop {
        let n = io::Read::read(&mut file, &mut chunk)?;
        if n == 0 {
            break;
        }
        hasher.update(&chunk[..n]);
    }
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

fn running(state: DownloadState) -> bool {
    matches!(state, DownloadState::Active | DownloadState::Interrupted | DownloadState::Paused)
}

pub struct Downloads {
    cache_dir: PathBuf,
    inner: Mutex<Inner>,
    /// The user's speed limit in bytes per second; 0 means none.
    limit: AtomicU64,
    /// The vault that is open is the second one.
    decoy: AtomicBool,
}

/// WebView2 in an AppContainer can reject a destination that the host itself
/// can write to. Keep staging in the container's own temporary storage. A
/// stable, profile-specific child lets the next launch clear an unclean exit.
fn cache_path(data: &Path, scoped_temp: Option<&Path>) -> PathBuf {
    match scoped_temp {
        Some(temp) => {
            let digest = Sha256::digest(data.as_os_str().as_encoded_bytes());
            let profile = u64::from_le_bytes(digest[..8].try_into().expect("SHA-256 prefix"));
            temp.join(format!("kuzgun-downloads-{profile:016x}"))
        }
        None => data.join("downloads-cache"),
    }
}

#[cfg(windows)]
fn in_app_container() -> bool {
    use windows::Win32::{
        Foundation::{CloseHandle, HANDLE},
        Security::{GetTokenInformation, TokenIsAppContainer, TOKEN_QUERY},
        System::Threading::{GetCurrentProcess, OpenProcessToken},
    };
    // SAFETY: query only our own process. The result is a DWORD, and the
    // handle is released on both success and failure of the query.
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut flag = 0u32;
        let mut len = 0;
        let result = GetTokenInformation(
            token, TokenIsAppContainer, Some(std::ptr::from_mut(&mut flag).cast()),
            std::mem::size_of_val(&flag) as u32, &mut len,
        );
        let _ = CloseHandle(token);
        result.is_ok() && flag != 0
    }
}

impl Downloads {
    pub fn for_profile(data: &Path) -> Self {
        #[cfg(windows)]
        let temp = in_app_container().then(std::env::temp_dir);
        #[cfg(not(windows))]
        let temp: Option<PathBuf> = None;
        Self::new(cache_path(data, temp.as_deref()))
    }

    /// Starts empty: whatever a previous (possibly killed) session left is deleted.
    pub fn new(cache_dir: PathBuf) -> Self {
        // Saved files have a different parent and are outside this cleanup.
        let _ = fs::remove_dir_all(&cache_dir);
        Self { cache_dir, inner: Mutex::new(Inner::default()), limit: AtomicU64::new(0), decoy: AtomicBool::new(false) }
    }

    pub fn set_limit(&self, bytes_per_second: u64) {
        self.limit.store(bytes_per_second, Ordering::SeqCst);
    }

    /// The speed a download may have now, given the limit a running game asks for.
    pub fn limit(&self, game: Option<u64>) -> Option<u64> {
        let own = Some(self.limit.load(Ordering::SeqCst)).filter(|&n| n > 0);
        match (own, game) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        }
    }

    fn change(&self, id: u64, from: DownloadState, to: DownloadState) -> bool {
        let mut inner = self.inner.lock();
        let item = inner.items.iter_mut().find(|i| i.id == id && i.state == from);
        item.map(|i| i.state = to).is_some()
    }

    pub fn interrupt(&self, id: u64) -> bool {
        self.change(id, DownloadState::Active, DownloadState::Interrupted)
    }

    /// Let a broken off or paused download go on.
    pub fn resume(&self, id: u64) -> bool {
        self.change(id, DownloadState::Interrupted, DownloadState::Active) || self.change(id, DownloadState::Paused, DownloadState::Active)
    }

    pub fn pause(&self, id: u64, by_lock: bool) -> bool {
        let mut inner = self.inner.lock();
        let Some(item) = inner.items.iter_mut().find(|i| i.id == id && running(i.state) && i.state != DownloadState::Paused) else { return false };
        item.state = DownloadState::Paused;
        item.by_lock = by_lock;
        item.stop();
        true
    }

    pub fn is_paused(&self, id: u64) -> bool {
        self.get(id).is_some_and(|i| i.state == DownloadState::Paused)
    }

    /// Downloads begun from now on belong to this vault.
    pub fn belong_to(&self, decoy: bool) {
        self.decoy.store(decoy, Ordering::SeqCst);
    }

    /// Whether the open vault may know about `id`.
    pub fn is_mine(&self, id: u64) -> bool {
        self.get(id).is_some_and(|i| i.decoy == self.decoy.load(Ordering::SeqCst))
    }

    pub fn unfinished(&self) -> Vec<Unfinished> {
        let inner = self.inner.lock();
        let open = inner.items.iter().filter(|i| running(i.state));
        open.map(|i| Unfinished {
            id: i.id,
            pane: i.pane.clone(),
            ephemeral: i.ephemeral,
            decoy: i.decoy,
            by_lock: i.by_lock && i.state == DownloadState::Paused,
            // One that broke off was already found to be resumable.
            resumable: i.state == DownloadState::Interrupted || i.job.as_ref().map_or(i.resumable == Some(true), |j| j.resumable()),
            engine: i.job.is_none(),
        })
        .collect()
    }

    pub fn set_resumable(&self, id: u64, can: bool) {
        if let Some(item) = self.inner.lock().items.iter_mut().find(|i| i.id == id) {
            item.resumable = Some(can);
        }
    }

    pub fn interrupted(&self) -> Vec<u64> {
        let inner = self.inner.lock();
        inner.items.iter().filter(|i| i.state == DownloadState::Interrupted).map(|i| i.id).collect()
    }

    /// Register a download KUZGUN fetches itself.
    pub fn begin_own(&self, name: &str, host: &str, job: Arc<Job>) -> io::Result<(u64, PathBuf)> {
        let (id, path) = self.begin("", name, host, job.total())?;
        if let Some(item) = self.inner.lock().items.iter_mut().find(|i| i.id == id) {
            item.parts = job.connections();
            item.resumable = Some(job.resumable());
            item.job = Some(job);
        }
        Ok((id, path))
    }

    pub fn job(&self, id: u64) -> Option<(Arc<Job>, PathBuf)> {
        self.inner.lock().items.iter().find(|i| i.id == id).and_then(|i| Some((i.job.clone()?, i.path.clone())))
    }

    /// The tab a download came from; empty for KUZGUN's own.
    pub fn pane_of(&self, id: u64) -> String {
        self.inner.lock().items.iter().find(|i| i.id == id).map_or_else(String::new, |i| i.pane.clone())
    }

    /// Address and size of a running download that a page started.
    pub fn page_source(&self, id: u64) -> Option<(String, u64)> {
        let inner = self.inner.lock();
        let item = inner.items.iter().find(|i| i.id == id && running(i.state) && i.job.is_none() && !i.source.is_empty())?;
        Some((item.source.clone(), item.total))
    }

    /// Remember the address a download comes from, to know it again.
    pub fn set_source(&self, id: u64, url: &str, ephemeral: bool) {
        if let Some(item) = self.inner.lock().items.iter_mut().find(|i| i.id == id) {
            item.source = url.to_string();
            item.ephemeral = ephemeral;
        }
    }

    /// When the engine picks a broken download up by itself it announces it as a
    /// new one that already has bytes. That is the running download it continues.
    pub fn continuation(&self, pane: &str, url: &str, received: u64) -> Option<(u64, PathBuf)> {
        if received == 0 {
            return None;
        }
        let mut inner = self.inner.lock();
        let item = inner
            .items
            .iter_mut()
            .find(|i| running(i.state) && i.pane == pane && i.source == url && received >= i.received)?;
        item.state = DownloadState::Active;
        Some((item.id, item.path.clone()))
    }

    /// Register a download and return its id and the cache path to write to.
    pub fn begin(&self, pane: &str, suggested: &str, host: &str, total: u64) -> io::Result<(u64, PathBuf)> {
        let name = sanitize_file_name(suggested);
        let mut inner = self.inner.lock();
        // Record a failed start too. The UI gets the status, never the cache
        // path or the OS error. No file is associated with a failed setup.
        let prepared = fs::create_dir_all(&self.cache_dir);
        let path = if prepared.is_ok() {
            unique_path(&self.cache_dir, &name, |p| inner.items.iter().any(|i| i.path == p))
        } else {
            PathBuf::new()
        };
        inner.next_id += 1;
        let id = inner.next_id;
        inner.items.push(DownloadItem {
            id,
            pane: pane.to_string(),
            file_name: name,
            host: host.to_string(),
            received: 0,
            total,
            state: if prepared.is_ok() { DownloadState::Active } else { DownloadState::Failed },
            why: prepared.as_ref().err().map(Why::from),
            path: path.clone(),
            source: String::new(),
            parts: 0,
            resumable: None,
            ephemeral: false,
            decoy: self.decoy.load(Ordering::SeqCst),
            by_lock: false,
            job: None,
        });
        if inner.items.len() > MAX_ITEMS {
            if let Some(i) = inner.items.iter().position(|i| !running(i.state)) {
                let old = inner.items.remove(i);
                self.delete_cached(&old);
            }
        }
        prepared.map(|()| (id, path))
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

    /// Move a running download to a final state; partial files are removed. One that says it is
    /// complete is so only if the disk holds every byte that was counted.
    pub fn finish(&self, id: u64, state: DownloadState) -> bool {
        let mut inner = self.inner.lock();
        let Some(item) = inner.items.iter_mut().find(|i| i.id == id && running(i.state)) else {
            return false;
        };
        let short = || item.job.is_none() && !item.source.is_empty() && fs::metadata(&item.path).map_or(0, |m| m.len()) != item.received;
        let state = if state == DownloadState::Ready && short() { DownloadState::Failed } else { state };
        item.state = state;
        if state == DownloadState::Ready {
            if item.total == 0 {
                item.total = item.received;
            }
            item.received = item.total;
        } else {
            item.stop();
            self.delete_cached(item);
        }
        true
    }

    /// The download ended without its file, for this reason.
    pub fn fail(&self, id: u64, why: Option<Why>) -> bool {
        if let Some(item) = self.inner.lock().items.iter_mut().find(|i| i.id == id && running(i.state)) {
            item.why = why;
        }
        self.finish(id, DownloadState::Failed)
    }

    /// The open vault's downloads, newest first.
    pub fn list(&self) -> Vec<DownloadItem> {
        let decoy = self.decoy.load(Ordering::SeqCst);
        self.inner.lock().items.iter().rev().filter(|i| i.decoy == decoy).cloned().collect()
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
            if let Err(e) = fs::copy(&item.path, &dest) {
                // Half a file under the right name would pass for the whole one. The cached one is still here.
                let _ = fs::remove_file(&dest);
                return Err(e);
            }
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
            item.stop();
            self.delete_cached(&item);
        }
    }

    /// Drop the whole list and the session cache.
    pub fn wipe(&self) {
        // Serialize with begin/save. A new transfer must not start between
        // draining the session list and removing the old directory.
        let mut inner = self.inner.lock();
        inner.items.drain(..).for_each(|i| i.stop());
        let _ = fs::remove_dir_all(&self.cache_dir);
    }

    fn delete_cached(&self, item: &DownloadItem) {
        if item.path.starts_with(&self.cache_dir) {
            let _ = fs::remove_file(&item.path);
        }
    }
}

#[cfg(test)]
mod tests;
