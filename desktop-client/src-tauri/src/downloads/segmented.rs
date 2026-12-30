//! KUZGUN's own downloader: one file over several connections. The engine does
//! not split downloads, so this asks for pieces with range requests. It sends no
//! cookies, so it only serves files that are open to anyone with the address.

use super::why::Why;
use crate::gamer::Throttle;
use parking_lot::Mutex;
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::time::{Duration, Instant};
use tauri::Url;

const CONNECTIONS: u64 = 4;
const MIN_PIECE: u64 = 512 * 1024;
const MAX_PIECE: u64 = 8 * 1024 * 1024;
const MAX_FILE: u64 = 64 * 1024 * 1024 * 1024;
const HOPS: usize = 5;
/// Failures in a row, without a byte arriving, before giving up for now.
const PATIENCE: u32 = 3;

pub type Response = ureq::http::Response<ureq::Body>;

/// A client with no cookies and no redirects of its own. `proxy` is the local
/// DoH / fragmentation proxy when this run uses it.
pub fn agent(proxy: Option<u16>) -> ureq::Agent {
    let mut config = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        // For one piece; a stalled connection is dropped and the piece asked again.
        .timeout_recv_body(Some(Duration::from_secs(180)))
        .max_redirects(0);
    if let Some(proxy) = proxy.and_then(|port| ureq::Proxy::new(&format!("http://127.0.0.1:{port}")).ok()) {
        config = config.proxy(Some(proxy));
    }
    ureq::Agent::new_with_config(config.build())
}

#[derive(Debug)]
pub enum Fault {
    /// The Shield or the local-network guard said no.
    Refused,
    Network(String),
}

/// What the server said about a file.
pub struct Found {
    /// The address after redirects.
    pub url: Url,
    pub name: String,
    /// `0` when the server did not say.
    pub total: u64,
    pub ranged: bool,
    validator: Option<String>,
    /// The answer itself, when it is the whole file.
    whole: Mutex<Option<Response>>,
}

impl Found {
    /// The rest can be asked for later, and it is certain to be of the same file.
    pub fn can_go_on(&self) -> bool {
        self.ranged && self.validator.is_some()
    }

    pub fn response_for_whole(&self) -> Option<Response> {
        self.whole.lock().take()
    }
}

fn header<'a>(response: &'a Response, name: &str) -> Option<&'a str> {
    response.headers().get(name).and_then(|v| v.to_str().ok())
}

pub fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let code = (bytes[at] == b'%').then(|| text.get(at + 1..at + 3)).flatten().and_then(|h| u8::from_str_radix(h, 16).ok());
        out.push(code.unwrap_or(bytes[at]));
        at += if code.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The name from `Content-Disposition`, or the last part of the address.
fn file_name(disposition: Option<&str>, url: &Url) -> String {
    let parts = || disposition.unwrap_or_default().split(';').filter_map(|p| p.trim().split_once('='));
    let find = |key: &str| parts().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v.trim_matches('"'));
    find("filename*")
        .and_then(|v| v.split_once("''"))
        .map(|(_, v)| percent_decoded(v))
        .or_else(|| find("filename").map(str::to_string))
        .or_else(|| url.path_segments()?.next_back().map(percent_decoded))
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| "indirme".into())
}

/// `bytes 0-0/1234` → 1234.
fn length_in_range(response: &Response) -> Option<u64> {
    header(response, "content-range")?.rsplit_once('/')?.1.trim().parse().ok()
}

/// Ask for the first byte: the answer tells the size, the name and whether
/// pieces can be asked for. `allowed` is consulted for every address.
pub fn probe(agent: &ureq::Agent, url: &Url, allowed: &dyn Fn(&Url) -> bool) -> Result<Found, Fault> {
    let mut target = url.clone();
    for _ in 0..HOPS {
        if !matches!(target.scheme(), "http" | "https") || !allowed(&target) {
            return Err(Fault::Refused);
        }
        let response = agent
            .get(target.as_str())
            .header("range", "bytes=0-0")
            .header("accept-encoding", "identity")
            .call()
            .map_err(|e| Fault::Network(e.to_string()))?;
        if response.status().is_redirection() {
            let next = header(&response, "location").and_then(|to| target.join(to).ok());
            target = next.ok_or(Fault::Refused)?;
            continue;
        }
        let name = file_name(header(&response, "content-disposition"), &target);
        // A weak tag cannot promise the same bytes.
        let validator = header(&response, "etag")
            .filter(|tag| !tag.starts_with("W/"))
            .or_else(|| header(&response, "last-modified"))
            .map(str::to_string);
        let length = length_in_range(&response).filter(|&n| response.status().as_u16() == 206 && n <= MAX_FILE);
        let (total, ranged, whole) = match length {
            Some(total) => (total, true, None),
            None => {
                let total = header(&response, "content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
                (total, false, Some(response))
            }
        };
        return Ok(Found { url: target, name, total, ranged, validator, whole: Mutex::new(whole) });
    }
    Err(Fault::Refused)
}

struct Piece {
    /// The first byte not yet written.
    next: AtomicU64,
    end: u64,
}

fn pieces(total: u64) -> Vec<Piece> {
    let size = (total / 32).clamp(MIN_PIECE, MAX_PIECE);
    (0..total).step_by(size as usize).map(|start| Piece { next: AtomicU64::new(start), end: (start + size).min(total) }).collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Done,
    /// Asked to stop; what arrived is kept.
    Stopped,
    /// The connection kept failing; it can go on later.
    Broken,
    /// Nothing is left to go on from: another file on the server, no way to ask for the rest, or a disk that refused.
    Failed(Why),
}

/// One download: what is wanted and how far it has come.
pub struct Job {
    url: Url,
    total: u64,
    ranged: bool,
    validator: Option<String>,
    pieces: Vec<Piece>,
    received: AtomicU64,
    stop: AtomicBool,
    /// Counts the starts and stops, so that a start that was taken back never runs.
    orders: AtomicU64,
    /// One run at a time: a new one waits until the last has let go of the file.
    turn: Mutex<()>,
}

impl Job {
    pub fn new(found: &Found) -> Self {
        Self {
            url: found.url.clone(),
            total: found.total,
            ranged: found.ranged,
            validator: found.validator.clone(),
            pieces: if found.ranged { pieces(found.total) } else { Vec::new() },
            received: AtomicU64::new(0),
            stop: AtomicBool::new(false),
            orders: AtomicU64::new(0),
            turn: Mutex::new(()),
        }
    }

    pub fn url(&self) -> &Url {
        &self.url
    }

    pub fn total(&self) -> u64 {
        self.total
    }

    pub fn ranged(&self) -> bool {
        self.ranged
    }

    /// The rest can be asked for later, and it is certain to be of the same file.
    pub fn resumable(&self) -> bool {
        self.ranged && self.validator.is_some()
    }

    /// Said before a run, by whoever wants it.
    pub fn order(&self) -> u64 {
        self.orders.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn received(&self) -> u64 {
        self.received.load(Ordering::SeqCst)
    }

    pub fn connections(&self) -> u8 {
        (self.pieces.len() as u64).clamp(1, CONNECTIONS) as u8
    }

    pub fn stop(&self) {
        self.orders.fetch_add(1, Ordering::SeqCst);
        self.stop.store(true, Ordering::SeqCst);
    }

    fn stopped(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }

    /// Fetch what is still missing into `to`. May be called again after
    /// `Stopped` or `Broken`. `limit` is the speed allowed right now.
    pub fn run(
        &self,
        order: u64,
        agent: &ureq::Agent,
        whole: Option<Response>,
        to: &Path,
        limit: &(dyn Fn() -> Option<u64> + Sync),
        progress: &(dyn Fn(u64) + Sync),
    ) -> Outcome {
        let _turn = self.turn.lock();
        self.stop.store(false, Ordering::SeqCst);
        if self.orders.load(Ordering::SeqCst) != order {
            return Outcome::Stopped;
        }
        if let Err(e) = self.prepare(to) {
            return Outcome::Failed(Why::from(&e));
        }
        let pace = Pace { job: self, limit, progress, throttle: Mutex::new(Throttle::new(Instant::now(), self.received())) };
        if !self.ranged {
            let response = whole.map(Ok).unwrap_or_else(|| agent.get(self.url.as_str()).header("accept-encoding", "identity").call());
            return match response.map_err(|_| Why::Server).and_then(|r| pace.copy_whole(r, to)) {
                _ if self.stopped() => Outcome::Stopped,
                Ok(()) if self.total == 0 || self.received() == self.total => Outcome::Done,
                // Without ranges there is no way to ask for the rest.
                Ok(()) => Outcome::Failed(Why::Cut),
                Err(why) => Outcome::Failed(why),
            };
        }
        let queue = AtomicUsize::new(0);
        let trouble = Mutex::new(None);
        std::thread::scope(|scope| {
            for _ in 0..self.connections() {
                scope.spawn(|| {
                    while let Some(piece) = self.pieces.get(queue.fetch_add(1, Ordering::SeqCst)) {
                        if let Err(outcome) = pace.fetch(agent, piece, to) {
                            trouble.lock().get_or_insert(outcome);
                            // The others stop too: the whole download has the same fate.
                            self.stop.store(true, Ordering::SeqCst);
                            return;
                        }
                    }
                });
            }
        });
        match trouble.into_inner() {
            Some(outcome) => outcome,
            None if self.pieces.iter().any(|p| p.next.load(Ordering::SeqCst) < p.end) => Outcome::Stopped,
            None => Outcome::Done,
        }
    }

    /// Make the file, at its full size, and mark it as from the internet.
    fn prepare(&self, to: &Path) -> io::Result<()> {
        if self.ranged && to.exists() {
            return Ok(());
        }
        let file = File::create(to)?;
        self.received.store(0, Ordering::SeqCst);
        if self.ranged {
            file.set_len(self.total)?;
        }
        drop(file);
        mark_from_web(to);
        Ok(())
    }
}

/// Windows asks before running a downloaded program because of this note. The
/// address is left out of it. A disk without streams has no such note.
pub fn mark_from_web(path: &Path) {
    #[cfg(windows)]
    {
        let mut stream = path.as_os_str().to_owned();
        stream.push(":Zone.Identifier");
        let _ = std::fs::write(std::path::PathBuf::from(stream), "[ZoneTransfer]\r\nZoneId=3\r\n");
    }
    #[cfg(not(windows))]
    let _ = path;
}

/// What the connections of one run share.
struct Pace<'a> {
    job: &'a Job,
    limit: &'a (dyn Fn() -> Option<u64> + Sync),
    progress: &'a (dyn Fn(u64) + Sync),
    throttle: Mutex<Throttle>,
}

impl Pace<'_> {
    fn count(&self, bytes: usize) {
        let received = self.job.received.fetch_add(bytes as u64, Ordering::SeqCst) + bytes as u64;
        (self.progress)(received);
        if let Some(limit) = (self.limit)() {
            let wait = self.throttle.lock().pause_for(Instant::now(), received, limit);
            if let Some(wait) = wait {
                std::thread::sleep(wait);
            }
        }
    }

    fn copy_whole(&self, response: Response, to: &Path) -> Result<(), Why> {
        let mut file = OpenOptions::new().write(true).truncate(true).open(to).map_err(|e| Why::from(&e))?;
        let mut body = response.into_body().into_with_config().limit(MAX_FILE).reader();
        let mut chunk = [0u8; 32 * 1024];
        while !self.job.stopped() {
            let n = body.read(&mut chunk).map_err(|_| Why::Cut)?;
            if n == 0 {
                return Ok(());
            }
            file.write_all(&chunk[..n]).map_err(|e| Why::from(&e))?;
            self.count(n);
        }
        Ok(())
    }

    /// One piece, asked again from where it broke off until it is complete.
    fn fetch(&self, agent: &ureq::Agent, piece: &Piece, to: &Path) -> Result<(), Outcome> {
        let mut failures = 0;
        loop {
            let from = piece.next.load(Ordering::SeqCst);
            if from >= piece.end || self.job.stopped() {
                return Ok(());
            }
            let mut request = agent.get(self.job.url.as_str()).header("range", format!("bytes={from}-{}", piece.end - 1)).header("accept-encoding", "identity");
            if let Some(validator) = &self.job.validator {
                request = request.header("if-range", validator);
            }
            if let Ok(response) = request.call() {
                // Anything but this very piece of the very same file.
                if response.status().as_u16() != 206 || length_in_range(&response) != Some(self.job.total) {
                    return Err(Outcome::Failed(Why::Changed));
                }
                self.copy_piece(response, piece, to)?;
            }
            if piece.next.load(Ordering::SeqCst) > from {
                failures = 0;
                continue;
            }
            failures += 1;
            if failures > PATIENCE {
                return Err(Outcome::Broken);
            }
            std::thread::sleep(Duration::from_millis(300) * failures);
        }
    }

    /// A read that fails ends quietly: the caller asks again for the rest.
    fn copy_piece(&self, response: Response, piece: &Piece, to: &Path) -> Result<(), Outcome> {
        let disk = |e: io::Error| Outcome::Failed(Why::from(&e));
        let mut file = OpenOptions::new().write(true).open(to).map_err(disk)?;
        file.seek(SeekFrom::Start(piece.next.load(Ordering::SeqCst))).map_err(disk)?;
        let mut body = response.into_body().into_with_config().limit(MAX_FILE).reader();
        let mut chunk = [0u8; 32 * 1024];
        loop {
            let left = piece.end - piece.next.load(Ordering::SeqCst);
            if left == 0 || self.job.stopped() {
                return Ok(());
            }
            let take = chunk.len().min(left as usize);
            match body.read(&mut chunk[..take]) {
                Ok(0) | Err(_) => return Ok(()),
                Ok(n) => {
                    file.write_all(&chunk[..n]).map_err(disk)?;
                    piece.next.fetch_add(n as u64, Ordering::SeqCst);
                    self.count(n);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests;
