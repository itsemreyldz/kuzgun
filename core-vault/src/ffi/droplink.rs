//! KUZGUN Drop from the phone: one open, encrypted link to the user's computer. It joins a bridge
//! the computer is hosting (the same QR code and one-time code as the live bridge), and then
//! the two sides hand each other tabs, text and files. Nothing is kept: the link ends with the
//! connection, with `hang_up` or when the vault is locked, and a file is only written after the
//! phone has accepted it.

use super::{FfiResult, KuzgunCore, KuzgunError};
use crate::mesh::{self, handoff, Channel, Message};
use parking_lot::{Condvar, Mutex};
use std::collections::{HashMap, VecDeque};
use std::fs::File;
use std::io::{BufReader, BufWriter, Write};
use std::net::{Shutdown, TcpStream};
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    mpsc, Arc,
};
use std::time::Duration;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(6);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(20);
/// How long the computer's owner has to say yes to a file.
const ANSWER_WAIT: Duration = Duration::from_secs(120);
const MAX_PENDING_OFFERS: usize = 16;

fn failed(code: &str, detail: impl Into<String>) -> KuzgunError {
    KuzgunError::Failed { code: code.into(), detail: detail.into() }
}

/// Something that arrived, or the end of the link.
#[derive(Debug, Clone, uniffi::Enum)]
pub enum DropEvent {
    /// A page to open (ask the user first).
    Tab { url: String, title: String },
    /// Words to copy (ask the user first).
    Text { text: String },
    /// An offer of a file: answer with `answer_file`.
    File { id: u64, name: String, size: u64 },
    /// An accepted file is complete, saved at `path`.
    FileDone { id: u64, path: String },
    /// An accepted file did not arrive as offered; nothing of it is kept.
    FileFailed { id: u64 },
    /// The link has ended.
    Closed,
}

struct Receiving {
    path: PathBuf,
    out: BufWriter<File>,
    state: handoff::Incoming,
}

#[derive(uniffi::Object)]
pub struct DropLink {
    writer: Mutex<(TcpStream, Channel)>,
    stream: TcpStream,
    events: Mutex<VecDeque<DropEvent>>,
    arrived: Condvar,
    /// Senders waiting for the computer's yes or no, by offer.
    answers: Mutex<HashMap<u64, mpsc::Sender<bool>>>,
    /// Offers from the computer that have not been answered yet.
    offers: Mutex<HashMap<u64, (String, u64)>>,
    receiving: Mutex<HashMap<u64, Receiving>>,
    ids: AtomicU64,
    closed: AtomicBool,
}

impl DropLink {
    fn push(&self, event: DropEvent) {
        self.events.lock().push_back(event);
        self.arrived.notify_all();
    }

    fn end(&self) {
        if self.closed.swap(true, Ordering::SeqCst) {
            return;
        }
        let _ = self.stream.shutdown(Shutdown::Both);
        // What was half written is not worth keeping.
        for (_, partial) in self.receiving.lock().drain() {
            drop(partial.out);
            let _ = std::fs::remove_file(partial.path);
        }
        self.answers.lock().clear();
        self.push(DropEvent::Closed);
    }

    fn send(&self, message: &Message) -> FfiResult<()> {
        if self.closed.load(Ordering::SeqCst) {
            return Err(failed("closed", "the link has ended"));
        }
        let mut writer = self.writer.lock();
        let (stream, channel) = &mut *writer;
        channel.send(stream, message).map_err(Into::into)
    }

    fn take(&self, message: Message) {
        match message {
            Message::Drop { id, item } => match item {
                handoff::Item::Tab { url, title } => self.push(DropEvent::Tab { url, title }),
                handoff::Item::Text { text } => self.push(DropEvent::Text { text }),
                handoff::Item::File { name, size } => {
                    let mut offers = self.offers.lock();
                    // An offer too many is turned down without bothering the user.
                    if offers.len() >= MAX_PENDING_OFFERS {
                        drop(offers);
                        let _ = self.send(&Message::DropAnswer { id, accept: false });
                        return;
                    }
                    offers.insert(id, (name.clone(), size));
                    drop(offers);
                    self.push(DropEvent::File { id, name, size });
                }
            },
            Message::DropAnswer { id, accept } => {
                if let Some(waiting) = self.answers.lock().remove(&id) {
                    let _ = waiting.send(accept);
                }
            }
            Message::DropPart { id, seq, last, data } => self.part(id, seq, last, &data),
            // Boards, clipboard and tasks belong to the live bridge of the computer, not to a drop.
            _ => {}
        }
    }

    fn part(&self, id: u64, seq: u32, last: bool, data: &str) {
        let mut receiving = self.receiving.lock();
        // Only a file that was accepted can be written; anything else is ignored.
        let Some(file) = receiving.get_mut(&id) else { return };
        let written = handoff::decode_part(data).and_then(|bytes| {
            let done = file.state.push(seq, last, bytes.len())?;
            file.out.write_all(&bytes).map_err(|_| crate::Error::InvalidInput("the file cannot be written"))?;
            Ok(done)
        });
        match written {
            Ok(false) => {}
            Ok(true) => {
                let Some(mut file) = receiving.remove(&id) else { return };
                drop(receiving);
                if file.out.flush().is_ok() {
                    self.push(DropEvent::FileDone { id, path: file.path.to_string_lossy().into_owned() });
                } else {
                    let _ = std::fs::remove_file(&file.path);
                    self.push(DropEvent::FileFailed { id });
                }
            }
            Err(_) => {
                let Some(file) = receiving.remove(&id) else { return };
                drop(receiving);
                drop(file.out);
                let _ = std::fs::remove_file(file.path);
                self.push(DropEvent::FileFailed { id });
            }
        }
    }
}

fn run(link: Arc<DropLink>, mut stream: TcpStream, mut back: Channel) {
    while let Ok(message) = back.receive(&mut stream) {
        if link.closed.load(Ordering::SeqCst) {
            break;
        }
        link.take(message);
    }
    link.end();
}

/// `name` in `folder`, or `name (1)`, `name (2)`… when something is already there.
fn free_path(folder: &std::path::Path, name: &str) -> PathBuf {
    let first = folder.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, dot) = match name.rfind('.').filter(|&i| i > 0) {
        Some(i) => (&name[..i], &name[i..]),
        None => (name, ""),
    };
    (1u32..).map(|n| folder.join(format!("{stem} ({n}){dot}"))).find(|p| !p.exists()).expect("a free name")
}

#[uniffi::export]
impl KuzgunCore {
    /// Join the bridge the computer is hosting (its link, or `ip:port` and the typed code) and keep
    /// the connection for drops. Blocking: call from a background thread.
    pub fn drop_join(self: Arc<Self>, target: String, code: String) -> FfiResult<Arc<DropLink>> {
        self.with_vault(|_| Ok(()))?;
        let (address, code) = mesh::parse_target(&target, &code)?;
        let mut stream = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT).map_err(|e| failed("sync_unreachable", e.to_string()))?;
        stream.set_read_timeout(Some(HANDSHAKE_TIMEOUT)).map_err(|e| failed("sync_unreachable", e.to_string()))?;
        stream.set_write_timeout(Some(HANDSHAKE_TIMEOUT)).map_err(|e| failed("sync_unreachable", e.to_string()))?;
        let (out, back) = mesh::join(&mut stream, &code).map_err(|_| failed("sync_refused", "the code was not accepted"))?;
        stream.set_read_timeout(None).map_err(|e| failed("sync_unreachable", e.to_string()))?;
        let reader = stream.try_clone().map_err(|e| failed("sync_unreachable", e.to_string()))?;
        let link = Arc::new(DropLink {
            writer: Mutex::new((stream.try_clone().map_err(|e| failed("sync_unreachable", e.to_string()))?, out)),
            stream,
            events: Mutex::new(VecDeque::new()),
            arrived: Condvar::new(),
            answers: Mutex::new(HashMap::new()),
            offers: Mutex::new(HashMap::new()),
            receiving: Mutex::new(HashMap::new()),
            ids: AtomicU64::new(1),
            closed: AtomicBool::new(false),
        });
        if let Some(old) = self.link.lock().replace(link.clone()) {
            old.end();
        }
        let running = link.clone();
        std::thread::spawn(move || run(running, reader, back));
        Ok(link)
    }
}

#[uniffi::export]
impl DropLink {
    /// The next thing that arrived, waiting up to `wait_ms` for it. Blocking: call from a background thread.
    pub fn next(&self, wait_ms: u64) -> Option<DropEvent> {
        let mut events = self.events.lock();
        if events.is_empty() && !self.closed.load(Ordering::SeqCst) {
            self.arrived.wait_for(&mut events, Duration::from_millis(wait_ms));
        }
        events.pop_front()
    }

    /// Send a page to open. Only a web address can be one.
    pub fn send_tab(&self, url: String, title: String) -> FfiResult<()> {
        let item = handoff::Item::tab(&url, &title)?;
        self.send(&Message::Drop { id: self.ids.fetch_add(1, Ordering::SeqCst), item })
    }

    /// Send some text to copy.
    pub fn send_text(&self, text: String) -> FfiResult<()> {
        let item = handoff::Item::Text { text };
        if !item.within_limits() {
            return Err(failed("invalid_input", "too long to send"));
        }
        self.send(&Message::Drop { id: self.ids.fetch_add(1, Ordering::SeqCst), item })
    }

    /// Offer the file at `path` under `name`; once the computer accepts, send it. Blocking, and no
    /// other send goes out meanwhile. A "no" is the error `mesh_refused`.
    pub fn send_file(&self, path: String, name: String) -> FfiResult<()> {
        let size = std::fs::metadata(&path).map_err(|e| failed("io", e.to_string()))?.len();
        let item = handoff::Item::file(&name, size)?;
        let id = self.ids.fetch_add(1, Ordering::SeqCst);
        let (answer, waiting) = mpsc::channel();
        self.answers.lock().insert(id, answer);
        if let Err(e) = self.send(&Message::Drop { id, item }) {
            self.answers.lock().remove(&id);
            return Err(e);
        }
        match waiting.recv_timeout(ANSWER_WAIT) {
            Ok(true) => {}
            Ok(false) => return Err(failed("mesh_refused", "the other device did not accept the file")),
            Err(_) => {
                self.answers.lock().remove(&id);
                return Err(failed("mesh_failed", "the other device did not answer"));
            }
        }
        let mut reader = BufReader::new(File::open(&path).map_err(|e| failed("io", e.to_string()))?);
        let mut writer = self.writer.lock();
        let (stream, channel) = &mut *writer;
        handoff::send_file(channel, stream, id, &mut reader, size, &mut |_| !self.closed.load(Ordering::SeqCst)).map_err(Into::into)
    }

    /// Answer an offer of a file. Accepted, it is saved in `folder` (never over a file that is there).
    pub fn answer_file(&self, id: u64, accept: bool, folder: String) -> FfiResult<()> {
        let (name, size) = self.offers.lock().remove(&id).ok_or_else(|| failed("not_found", "no such offer"))?;
        if accept {
            let folder = PathBuf::from(folder);
            std::fs::create_dir_all(&folder).map_err(|e| failed("io", e.to_string()))?;
            let state = handoff::Incoming::new(size)?;
            let path = free_path(&folder, &name);
            let out = BufWriter::new(File::create(&path).map_err(|e| failed("io", e.to_string()))?);
            self.receiving.lock().insert(id, Receiving { path, out, state });
        }
        let sent = self.send(&Message::DropAnswer { id, accept });
        if sent.is_err() {
            if let Some(partial) = self.receiving.lock().remove(&id) {
                drop(partial.out);
                let _ = std::fs::remove_file(partial.path);
            }
        }
        sent
    }

    /// End the link.
    pub fn hang_up(&self) {
        self.end();
    }
}

#[cfg(test)]
mod tests;
