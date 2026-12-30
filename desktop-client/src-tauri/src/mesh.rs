//! The device bridge in the shell: one session with the user's other device,
//! opened with a one-time code. It carries copied text, project boards and
//! "summarize this" tasks and what the user sends on purpose (KUZGUN Drop), and ends on lock, on request or with the connection.

use crate::{local_ai, now_ms, pairing, tools, AppState, CmdError, CmdResult};
use core_vault::boards;
use core_vault::mesh::{self, Channel, Message};
use parking_lot::Mutex;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

mod clipboard;
pub mod dropbox;

const EVT_MESH: &str = "kuzgun://mesh";
const HOST_SECONDS: u64 = 5 * 60;
const MAX_FAILURES: u32 = 5;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(6);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(20);
const TASK_TIMEOUT: Duration = Duration::from_secs(200);

struct Session {
    id: u64,
    out: Arc<Mutex<(TcpStream, Channel)>>,
    /// Closing it ends the reader too.
    stream: TcpStream,
    /// Boards that go across whenever they are saved.
    shared: HashSet<String>,
    clip: bool,
    tasks: bool,
    working: bool,
    waiting: HashMap<u64, mpsc::Sender<(bool, String)>>,
    /// The text that came last, so it is not sent back.
    received: String,
    watcher: Option<clipboard::Watcher>,
    /// What the other device sent on purpose (KUZGUN Drop).
    drops: dropbox::Dropbox,
}

static SESSION: Mutex<Option<Session>> = Mutex::new(None);
/// Set while a code is waiting to be used; closing it ends the wait.
static HOSTING: Mutex<Option<(u16, Arc<AtomicBool>)>> = Mutex::new(None);
static IDS: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Serialize)]
struct Event {
    /// `connected`, `closed`, `board`, `clip` or `drop`.
    kind: &'static str,
    id: String,
}

fn emit(app: &AppHandle, kind: &'static str, id: &str) {
    let _ = app.emit_to("main", EVT_MESH, Event { kind, id: id.into() });
}

fn unreachable_device(e: impl ToString) -> CmdError {
    CmdError::new("sync_unreachable", e.to_string())
}

fn closed() -> CmdError {
    CmdError::new("not_found", "no device is connected")
}

/// Send to the connected device. Not under the session lock: a slow peer must not
/// hold up the lock button.
fn send(message: &Message) -> CmdResult<()> {
    let out = SESSION.lock().as_ref().map(|s| s.out.clone()).ok_or_else(closed)?;
    let mut out = out.lock();
    let (stream, channel) = &mut *out;
    channel.send(stream, message).map_err(Into::into)
}

fn stop_hosting() {
    if let Some((port, stopped)) = HOSTING.lock().take() {
        stopped.store(true, Ordering::SeqCst);
        // Wakes the waiting `accept`.
        let _ = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), CONNECT_TIMEOUT);
    }
}

/// Whether the bridge is open or waiting for the other device.
pub fn connected() -> bool {
    SESSION.lock().is_some() || HOSTING.lock().is_some()
}

pub fn stop() {
    stop_hosting();
    if let Some(session) = SESSION.lock().take() {
        let _ = session.stream.shutdown(Shutdown::Both);
    }
}

fn open(app: &AppHandle, stream: TcpStream, out: Channel, back: Channel) -> std::io::Result<()> {
    stream.set_read_timeout(None)?;
    let id = IDS.fetch_add(1, Ordering::SeqCst);
    let reader = stream.try_clone()?;
    let session = Session {
        id,
        out: Arc::new(Mutex::new((stream.try_clone()?, out))),
        stream,
        shared: HashSet::new(),
        clip: false,
        tasks: true,
        working: false,
        waiting: HashMap::new(),
        received: String::new(),
        watcher: None,
        drops: dropbox::Dropbox::default(),
    };
    if let Some(old) = SESSION.lock().replace(session) {
        let _ = old.stream.shutdown(Shutdown::Both);
    }
    let app = app.clone();
    emit(&app, "connected", "");
    std::thread::spawn(move || read(app, id, reader, back));
    Ok(())
}

fn read(app: AppHandle, id: u64, mut stream: TcpStream, mut channel: Channel) {
    while let Ok(message) = channel.receive(&mut stream) {
        // A session that has been closed takes nothing more in.
        if !SESSION.lock().as_ref().is_some_and(|s| s.id == id) {
            return;
        }
        take(&app, id, message);
    }
    let mut session = SESSION.lock();
    if session.as_ref().is_some_and(|s| s.id == id) {
        *session = None;
        drop(session);
        emit(&app, "closed", "");
    }
}

fn take(app: &AppHandle, session_id: u64, message: Message) {
    let state = app.state::<AppState>();
    match message {
        Message::Clip { text } => {
            let wanted = SESSION.lock().as_mut().filter(|s| s.id == session_id && s.clip).map(|s| s.received = text.clone()).is_some();
            if wanted && crate::clipboard::set(&text).is_ok() {
                emit(app, "clip", "");
            }
        }
        Message::Board { board } => {
            let id = board.id.clone();
            if let Ok((true, _)) = state.edit(|d| boards::receive(d, board, now_ms())) {
                if let Some(s) = SESSION.lock().as_mut().filter(|s| s.id == session_id) {
                    s.shared.insert(id.clone());
                }
                emit(app, "board", &id);
            }
        }
        Message::Task { id, text } => {
            let refusal = match SESSION.lock().as_mut().filter(|s| s.id == session_id) {
                Some(s) if !s.tasks => Some("refused"),
                Some(s) if s.working => Some("busy"),
                Some(s) => {
                    s.working = true;
                    None
                }
                None => return,
            };
            if let Some(why) = refusal {
                let _ = send(&Message::Done { id, ok: false, text: why.into() });
                return;
            }
            let app = app.clone();
            std::thread::spawn(move || {
                let answer = app
                    .state::<AppState>()
                    .with_vault(|v| Ok(v.data().local.clone()))
                    .and_then(|config| local_ai::chat(&config, &mesh::summary_prompt(&text)));
                // Only to the session that asked.
                let current = SESSION.lock().as_mut().filter(|s| s.id == session_id).map(|s| s.working = false).is_some();
                if current {
                    let _ = send(&match answer {
                        Ok(text) => Message::Done { id, ok: true, text },
                        Err(e) => Message::Done { id, ok: false, text: e.code.into() },
                    });
                }
            });
        }
        Message::Drop { .. } | Message::DropAnswer { .. } | Message::DropPart { .. } => dropbox::take(app, session_id, message),
        Message::Done { id, ok, text } => {
            if let Some(waiting) = SESSION.lock().as_mut().and_then(|s| s.waiting.remove(&id)) {
                let _ = waiting.send((ok, text));
            }
        }
    }
}

#[derive(Serialize)]
pub struct Offer {
    address: String,
    code: String,
    link: String,
    qr: tools::QrMatrix,
    expires_in: u64,
}

fn wait_for_device(app: AppHandle, listener: TcpListener, code: zeroize::Zeroizing<String>, stopped: Arc<AtomicBool>) {
    let mut failures = 0;
    while failures < MAX_FAILURES {
        let Ok((mut stream, _)) = listener.accept() else { break };
        if stopped.load(Ordering::SeqCst) {
            return;
        }
        let _ = stream.set_read_timeout(Some(HANDSHAKE_TIMEOUT));
        let _ = stream.set_write_timeout(Some(HANDSHAKE_TIMEOUT));
        match mesh::accept(&mut stream, &code) {
            Ok((out, back)) => {
                // The code is used up.
                if stopped.swap(true, Ordering::SeqCst) {
                    return;
                }
                HOSTING.lock().take();
                let _ = open(&app, stream, out, back);
                return;
            }
            Err(_) => failures += 1,
        }
    }
    if !stopped.swap(true, Ordering::SeqCst) {
        HOSTING.lock().take();
        emit(&app, "closed", "");
    }
}

#[tauri::command]
pub async fn mesh_host(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Offer> {
    state.with_vault(|_| Ok(()))?;
    stop();
    let (listener, address) = pairing::listen().map_err(unreachable_device)?;
    let code = core_vault::sync::new_code()?;
    let link = mesh::pairing_link(address, &code);
    let offer = Offer { address: address.to_string(), code: code.to_string(), qr: tools::qr_matrix(&link).map_err(CmdError::internal)?, link, expires_in: HOST_SECONDS };
    let stopped = Arc::new(AtomicBool::new(false));
    *HOSTING.lock() = Some((address.port(), stopped.clone()));
    let (waiting, timer_app, timer) = (stopped.clone(), app.clone(), address.port());
    std::thread::spawn(move || wait_for_device(app, listener, code, waiting));
    // One sleep, not a loop: closes the door if nobody came.
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(HOST_SECONDS));
        if HOSTING.lock().as_ref().is_some_and(|(port, s)| *port == timer && Arc::ptr_eq(s, &stopped)) {
            stop_hosting();
            emit(&timer_app, "closed", "");
        }
    });
    Ok(offer)
}

#[tauri::command]
pub async fn mesh_join(app: AppHandle, state: State<'_, AppState>, target: String, code: String) -> CmdResult<Status> {
    state.with_vault(|_| Ok(()))?;
    let (address, code) = mesh::parse_target(&target, &code)?;
    stop();
    let mut stream = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT).map_err(unreachable_device)?;
    stream.set_read_timeout(Some(HANDSHAKE_TIMEOUT)).map_err(unreachable_device)?;
    stream.set_write_timeout(Some(HANDSHAKE_TIMEOUT)).map_err(unreachable_device)?;
    let (out, back) = mesh::join(&mut stream, &code).map_err(|_| CmdError::new("sync_refused", "the code was not accepted"))?;
    open(&app, stream, out, back).map_err(unreachable_device)?;
    Ok(status())
}

#[derive(Serialize)]
pub struct Status {
    /// `off`, `waiting` or `connected`.
    state: &'static str,
    clip: bool,
    tasks: bool,
    shared: Vec<String>,
}

fn status() -> Status {
    let waiting = HOSTING.lock().is_some();
    match SESSION.lock().as_ref() {
        Some(s) => Status { state: "connected", clip: s.clip, tasks: s.tasks, shared: s.shared.iter().cloned().collect() },
        None => Status { state: if waiting { "waiting" } else { "off" }, clip: false, tasks: true, shared: Vec::new() },
    }
}

#[tauri::command]
pub fn mesh_status() -> Status {
    status()
}

#[tauri::command]
pub fn mesh_stop() -> Status {
    stop();
    status()
}

/// Something was copied: send it, if the user asked for that.
pub fn copied() {
    // The clipboard may be held by another program for a while: the session is not kept waiting for it.
    let Some(id) = SESSION.lock().as_ref().filter(|s| s.clip).map(|s| s.id) else { return };
    let Some(text) = crate::clipboard::text().filter(|t| !t.is_empty()) else { return };
    if SESSION.lock().as_ref().is_some_and(|s| s.id == id && s.clip && *text != s.received) {
        let _ = send(&Message::Clip { text: text.to_string() });
    }
}

#[tauri::command]
pub fn mesh_options(clip: bool, tasks: bool) -> CmdResult<Status> {
    {
        let mut session = SESSION.lock();
        let s = session.as_mut().ok_or_else(closed)?;
        s.clip = clip;
        s.tasks = tasks;
        // The clipboard is only listened to while its switch is on.
        if !clip {
            s.watcher = None;
        } else if s.watcher.is_none() {
            s.watcher = clipboard::Watcher::start(copied);
        }
    }
    Ok(status())
}

/// A saved board goes across if it is one of the shared ones.
pub fn board_saved(state: &AppState, id: &str) {
    if !SESSION.lock().as_ref().is_some_and(|s| s.shared.contains(id)) {
        return;
    }
    let Ok(Some(board)) = state.with_vault(|v| Ok(v.data().boards.iter().find(|b| b.id == id).cloned())) else { return };
    let _ = send(&Message::Board { board });
}

#[tauri::command]
pub async fn mesh_share(state: State<'_, AppState>, id: String) -> CmdResult<Status> {
    SESSION.lock().as_mut().ok_or_else(closed)?.shared.insert(id.clone());
    board_saved(&state, &id);
    Ok(status())
}

/// Ask the other device to summarize `text`.
#[tauri::command]
pub async fn mesh_summarize(state: State<'_, AppState>, text: String) -> CmdResult<String> {
    state.with_vault(|_| Ok(()))?;
    let id = IDS.fetch_add(1, Ordering::SeqCst);
    let (tx, rx) = mpsc::channel();
    SESSION.lock().as_mut().ok_or_else(closed)?.waiting.insert(id, tx);
    send(&Message::Task { id, text })?;
    let (ok, text) = tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(TASK_TIMEOUT))
        .await
        .map_err(CmdError::internal)?
        // The session ended, or the other side never answered.
        .map_err(unreachable_device)?;
    match ok {
        true => Ok(text),
        false => Err(CmdError::new(reason(&text), "the other device did not do it")),
    }
}

/// The peer's words become one of our own error codes.
fn reason(theirs: &str) -> &'static str {
    match theirs {
        "refused" => "mesh_refused",
        "busy" => "mesh_busy",
        "ai_offline" => "ai_offline",
        "ai_no_model" => "ai_no_model",
        _ => "mesh_failed",
    }
}
