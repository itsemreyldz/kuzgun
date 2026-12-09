//! KUZGUN Drop in the shell. What the other device sends on purpose waits here until the user
//! decides: a tab is opened, text copied, a file saved. A file is written only after the user
//! accepts it, under a temporary name in the download folder, and takes its real name only when
//! it has arrived whole.

use super::{emit, send, IDS, SESSION};
use crate::downloads::{sanitize_file_name, unique_path};
use crate::{tools, AppState, CmdError, CmdResult};
use core_vault::mesh::handoff::{self, Incoming, Item};
use core_vault::mesh::Message;
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::mpsc;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

/// How long the other device's owner has to say yes to a file.
const ANSWER_WAIT: Duration = Duration::from_secs(120);
/// Things that can wait at once.
const MAX_ITEMS: usize = 20;

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FileState {
    Offered,
    Receiving,
    Done,
    Failed,
}

enum What {
    Tab { url: String, title: String },
    Text { text: String },
    File { name: String, size: u64, state: FileState, saved: Option<String> },
}

struct Arrived {
    id: u64,
    what: What,
}

/// A file that is arriving. The partial file goes if this goes before it is finished.
struct Receiving {
    temp: PathBuf,
    target: PathBuf,
    out: Option<BufWriter<File>>,
    state: Incoming,
}

impl Drop for Receiving {
    fn drop(&mut self) {
        // Closed first, so the delete works on Windows.
        self.out = None;
        let _ = fs::remove_file(&self.temp);
    }
}

/// Whether the screen has to be refreshed.
#[derive(Debug, PartialEq, Eq)]
enum Changed {
    Yes,
    No,
}

#[derive(Default)]
pub struct Dropbox {
    items: Vec<Arrived>,
    receiving: HashMap<u64, Receiving>,
    /// Offers of ours waiting for a yes or a no.
    answers: HashMap<u64, mpsc::Sender<bool>>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Arrival {
    Tab { id: u64, url: String, title: String },
    Text { id: u64, text: String },
    File { id: u64, name: String, size: u64, state: FileState, saved: Option<String> },
}

impl Dropbox {
    /// Something arrived. `false` when a file offer does not fit and is turned down.
    fn arrive(&mut self, id: u64, item: Item) -> bool {
        if self.items.iter().any(|a| a.id == id) {
            return true;
        }
        let is_file = matches!(item, Item::File { .. });
        if self.items.len() >= MAX_ITEMS {
            // Make room by forgetting the oldest one that is not in the middle of arriving.
            let old = self.items.iter().position(|a| !matches!(a.what, What::File { state: FileState::Offered | FileState::Receiving, .. }));
            match old {
                Some(i) => {
                    self.items.remove(i);
                }
                None if is_file => return false,
                None => return true,
            }
        }
        let what = match item {
            Item::Tab { url, title } => What::Tab { url, title },
            Item::Text { text } => What::Text { text },
            Item::File { name, size } => What::File { name: sanitize_file_name(&name), size, state: FileState::Offered, saved: None },
        };
        self.items.push(Arrived { id, what });
        true
    }

    /// Accept the offer `id`: from now on its parts are written into `folder`.
    fn accept(&mut self, id: u64, folder: &Path) -> CmdResult<()> {
        let file = self.items.iter_mut().find(|a| a.id == id).ok_or_else(|| CmdError::new("not_found", "no such offer"))?;
        let What::File { name, size, state, .. } = &mut file.what else { return Err(CmdError::new("invalid_input", "not a file")) };
        if *state != FileState::Offered {
            return Err(CmdError::new("invalid_input", "already answered"));
        }
        let incoming = Incoming::new(*size)?;
        fs::create_dir_all(folder).map_err(CmdError::internal)?;
        let target = unique_path(folder, name, |_| false);
        let temp = folder.join(format!("{}.kuzgun-drop-{id}", target.file_name().unwrap_or_default().to_string_lossy()));
        let out = BufWriter::new(File::create(&temp).map_err(CmdError::internal)?);
        *state = FileState::Receiving;
        self.receiving.insert(id, Receiving { temp, target, out: Some(out), state: incoming });
        Ok(())
    }

    /// A part of an accepted file.
    fn part(&mut self, id: u64, seq: u32, last: bool, data: &str) -> Changed {
        let Some(receiving) = self.receiving.get_mut(&id) else { return Changed::No };
        let step = handoff::decode_part(data).and_then(|bytes| {
            let done = receiving.state.push(seq, last, bytes.len())?;
            let out = receiving.out.as_mut().ok_or(core_vault::Error::InvalidInput("closed"))?;
            out.write_all(&bytes).map_err(|_| core_vault::Error::InvalidInput("the file cannot be written"))?;
            Ok(done)
        });
        match step {
            Ok(false) => Changed::No,
            Ok(true) => {
                let mut done = self.receiving.remove(&id).expect("it was just found");
                let saved = done.out.take().is_some_and(|mut out| out.flush().is_ok()) && fs::rename(&done.temp, &done.target).is_ok();
                // The partial name is gone (renamed) or must go (`Drop`).
                self.finish(id, saved.then(|| done.target.file_name().unwrap_or_default().to_string_lossy().into_owned()));
                Changed::Yes
            }
            Err(_) => {
                self.receiving.remove(&id);
                self.finish(id, None);
                Changed::Yes
            }
        }
    }

    fn finish(&mut self, id: u64, saved: Option<String>) {
        if let Some(Arrived { what: What::File { state, saved: slot, .. }, .. }) = self.items.iter_mut().find(|a| a.id == id) {
            *state = if saved.is_some() { FileState::Done } else { FileState::Failed };
            *slot = saved;
        }
    }

    /// Forget an item; the partial file of one still arriving goes too. `Some(true)` when it was an
    /// offer nobody had answered, which the sender is still waiting on.
    fn dismiss(&mut self, id: u64) -> Option<bool> {
        let at = self.items.iter().position(|a| a.id == id)?;
        self.receiving.remove(&id);
        let item = self.items.remove(at);
        Some(matches!(item.what, What::File { state: FileState::Offered, .. }))
    }

    fn views(&self) -> Vec<Arrival> {
        self.items
            .iter()
            .map(|a| match &a.what {
                What::Tab { url, title } => Arrival::Tab { id: a.id, url: url.clone(), title: title.clone() },
                What::Text { text } => Arrival::Text { id: a.id, text: text.clone() },
                What::File { name, size, state, saved } => Arrival::File { id: a.id, name: name.clone(), size: *size, state: *state, saved: saved.clone() },
            })
            .collect()
    }
}

/// Something came over the bridge for Drop.
pub(super) fn take(app: &AppHandle, session_id: u64, message: Message) {
    let mut turned_down = None;
    let mut changed = false;
    {
        let mut guard = SESSION.lock();
        let Some(session) = guard.as_mut().filter(|s| s.id == session_id) else { return };
        let dropbox = &mut session.drops;
        match message {
            Message::Drop { id, item } => {
                if dropbox.arrive(id, item) {
                    changed = true;
                } else {
                    turned_down = Some(id);
                }
            }
            Message::DropAnswer { id, accept } => {
                if let Some(waiting) = dropbox.answers.remove(&id) {
                    let _ = waiting.send(accept);
                }
            }
            Message::DropPart { id, seq, last, data } => changed = dropbox.part(id, seq, last, &data) == Changed::Yes,
            _ => {}
        }
    }
    if let Some(id) = turned_down {
        let _ = send(&Message::DropAnswer { id, accept: false });
    }
    if changed {
        emit(app, "drop", "");
    }
}

fn with_box<T>(f: impl FnOnce(&mut Dropbox) -> T) -> CmdResult<T> {
    let mut guard = SESSION.lock();
    let session = guard.as_mut().ok_or_else(super::closed)?;
    Ok(f(&mut session.drops))
}

#[tauri::command]
pub fn drop_inbox() -> Vec<Arrival> {
    with_box(|b| b.views()).unwrap_or_default()
}

/// Accept an offered file: it is saved in the download folder.
#[tauri::command]
pub fn drop_accept(app: AppHandle, state: State<'_, AppState>, id: u64) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    let folder = app.path().download_dir().map_err(CmdError::internal)?;
    with_box(|b| b.accept(id, &folder))??;
    if let Err(e) = send(&Message::DropAnswer { id, accept: true }) {
        let _ = with_box(|b| b.dismiss(id));
        return Err(e);
    }
    Ok(())
}

/// Forget an item. An offer not accepted is declined, so the other device stops waiting.
#[tauri::command]
pub fn drop_dismiss(id: u64) -> CmdResult<()> {
    if with_box(|b| b.dismiss(id))? == Some(true) {
        let _ = send(&Message::DropAnswer { id, accept: false });
    }
    Ok(())
}

fn next_id() -> u64 {
    IDS.fetch_add(1, Ordering::SeqCst)
}

#[tauri::command]
pub fn drop_send_tab(state: State<'_, AppState>, url: String, title: String) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    send(&Message::Drop { id: next_id(), item: Item::tab(&url, &title)? })
}

#[tauri::command]
pub fn drop_send_text(state: State<'_, AppState>, text: String) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    let item = Item::Text { text };
    if !item.within_limits() {
        return Err(CmdError::new("invalid_input", "too long to send"));
    }
    send(&Message::Drop { id: next_id(), item })
}

/// Choose a file and offer it; once the other device accepts, send it. Returns the file's name,
/// or nothing if no file was chosen.
#[tauri::command]
pub async fn drop_send_file(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Option<String>> {
    state.with_vault(|_| Ok(()))?;
    let Some(path) = tools::pick_file(&app, core_vault::lang::tr("Cihaza gönderilecek dosya"), &["*"]).await else { return Ok(None) };
    let name = sanitize_file_name(&path.file_name().unwrap_or_default().to_string_lossy());
    let sent = name.clone();
    tauri::async_runtime::spawn_blocking(move || send_file(&path, &name)).await.map_err(CmdError::internal)??;
    Ok(Some(sent))
}

fn send_file(path: &Path, name: &str) -> CmdResult<()> {
    let metadata = fs::metadata(path).map_err(CmdError::internal)?;
    if !metadata.is_file() {
        return Err(CmdError::new("invalid_input", "not a file"));
    }
    let size = metadata.len();
    let item = Item::file(name, size)?;
    let id = next_id();
    let (answer, waiting) = mpsc::channel();
    with_box(|b| b.answers.insert(id, answer))?;
    if let Err(e) = send(&Message::Drop { id, item }) {
        let _ = with_box(|b| b.answers.remove(&id));
        return Err(e);
    }
    match waiting.recv_timeout(ANSWER_WAIT) {
        Ok(true) => {}
        Ok(false) => return Err(CmdError::new("mesh_refused", "the other device did not accept the file")),
        Err(_) => {
            let _ = with_box(|b| b.answers.remove(&id));
            return Err(CmdError::new("mesh_failed", "the other device did not answer"));
        }
    }
    let mut reader = std::io::BufReader::new(File::open(path).map_err(CmdError::internal)?);
    let out = SESSION.lock().as_ref().map(|s| s.out.clone()).ok_or_else(super::closed)?;
    let mut out = out.lock();
    let (stream, channel) = &mut *out;
    handoff::send_file(channel, stream, id, &mut reader, size, &mut |_| true).map_err(Into::into)
}

#[cfg(test)]
mod tests;
