//! The local model hub: fetch a pinned model and engine (resumable, checked by
//! SHA-256) and run `llama-server` on this computer only. The engine is stopped
//! on lock, on exit, in game mode, and dies with KUZGUN in any case.

use crate::{AppState, CmdError, CmdResult};
use core_vault::models::{self, Download, Fit, Hardware, Model};
use parking_lot::Mutex;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

pub(crate) mod engine;
mod fetch;

const EVT_HUB: &str = "kuzgun://hub";
/// Between two progress messages.
const REPORT_EVERY: Duration = Duration::from_millis(400);

/// The id of the model being fetched.
static FETCHING: Mutex<Option<&'static str>> = Mutex::new(None);
static CANCEL: AtomicBool = AtomicBool::new(false);

pub use engine::{running, stop};

fn model_dir(state: &AppState) -> PathBuf {
    state.data_dir.join("models")
}

fn model_path(state: &AppState, model: &Model) -> PathBuf {
    model_dir(state).join(format!("{}.gguf", model.id))
}

/// One folder per build, so a new engine version never mixes with an old one.
fn engine_dir(state: &AppState, engine: &Download) -> PathBuf {
    state.data_dir.join("engine").join(&engine.sha256[..16])
}

#[derive(Serialize)]
pub struct Entry {
    id: &'static str,
    name: &'static str,
    license: &'static str,
    bytes: u64,
    fit: Fit,
    /// Bytes already on disk.
    have: u64,
    ready: bool,
}

#[derive(Serialize)]
pub struct Status {
    hardware: Hardware,
    recommended: Option<&'static str>,
    models: Vec<Entry>,
    /// What else the first download fetches; 0 once the engine is here.
    engine_bytes: u64,
    fetching: Option<&'static str>,
    running: Option<&'static str>,
}

fn status(state: &AppState) -> Status {
    let hardware = engine::hardware();
    let models = models::MODELS
        .iter()
        .map(|m| {
            let path = model_path(state, m);
            let ready = path.is_file();
            let have = if ready { m.download.bytes } else { std::fs::metadata(fetch::part_of(&path)).map(|d| d.len()).unwrap_or(0) };
            Entry { id: m.id, name: m.name, license: m.license, bytes: m.download.bytes, fit: models::fit(m, hardware), have, ready }
        })
        .collect();
    let build = hardware.engine();
    Status {
        hardware,
        recommended: models::recommend(hardware).map(|m| m.id),
        models,
        engine_bytes: if engine::installed(&engine_dir(state, build)).is_some() { 0 } else { build.bytes },
        fetching: *FETCHING.lock(),
        running: engine::running_model(),
    }
}

fn find(id: &str) -> CmdResult<&'static Model> {
    models::find(id).ok_or_else(|| CmdError::new("not_found", "unknown model"))
}

fn unlocked(state: &AppState) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))
}

#[tauri::command]
pub fn hub_status(state: State<'_, AppState>) -> CmdResult<Status> {
    unlocked(&state)?;
    Ok(status(&state))
}

#[derive(Clone, Serialize)]
struct Progress {
    id: &'static str,
    done: u64,
    total: u64,
}

#[tauri::command]
pub async fn hub_download(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Status> {
    unlocked(&state)?;
    let model = find(&id)?;
    {
        let mut fetching = FETCHING.lock();
        if fetching.is_some() {
            return Err(CmdError::new("busy", "another model is being fetched"));
        }
        *fetching = Some(model.id);
        CANCEL.store(false, Ordering::SeqCst);
    }
    let build = engine::hardware().engine();
    let (engine_folder, path) = (engine_dir(&state, build), model_path(&state, model));
    let done = tauri::async_runtime::spawn_blocking(move || {
        let with_engine = engine::installed(&engine_folder).is_none();
        let total = model.download.bytes + if with_engine { build.bytes } else { 0 };
        let mut last = Instant::now();
        let mut report = |done: u64| {
            if last.elapsed() >= REPORT_EVERY || done == total {
                last = Instant::now();
                let _ = app.emit(EVT_HUB, Progress { id: model.id, done, total });
            }
        };
        let agent = fetch::agent();
        let mut before = 0;
        if with_engine {
            let zip = engine_folder.with_extension("zip");
            fetch::fetch(&agent, build, &zip, &CANCEL, &mut report)?;
            engine::unpack(&zip, &engine_folder)?;
            let _ = std::fs::remove_file(zip);
            before = build.bytes;
        }
        fetch::fetch(&agent, &model.download, &path, &CANCEL, &mut |n| report(before + n))
    })
    .await
    .map_err(CmdError::internal);
    *FETCHING.lock() = None;
    done??;
    Ok(status(&state))
}

#[tauri::command]
pub fn hub_cancel() {
    CANCEL.store(true, Ordering::SeqCst);
}

fn remove(path: &Path) -> CmdResult<()> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(CmdError::new("io", e.to_string())),
        _ => Ok(()),
    }
}

#[tauri::command]
pub fn hub_delete(state: State<'_, AppState>, id: String) -> CmdResult<Status> {
    unlocked(&state)?;
    let model = find(&id)?;
    if engine::running_model() == Some(model.id) {
        stop();
    }
    let path = model_path(&state, model);
    remove(&path)?;
    remove(&fetch::part_of(&path))?;
    Ok(status(&state))
}

#[tauri::command]
pub async fn hub_start(state: State<'_, AppState>, id: String) -> CmdResult<Status> {
    unlocked(&state)?;
    let model = find(&id)?;
    if state.pulse.active() {
        return Err(CmdError::new("busy", "game mode is on"));
    }
    let hardware = engine::hardware();
    let program = engine::installed(&engine_dir(&state, hardware.engine())).ok_or_else(|| CmdError::new("not_found", "the engine is not here yet"))?;
    let path = model_path(&state, model);
    if !path.is_file() {
        return Err(CmdError::new("not_found", "the model is not here yet"));
    }
    let layers = if hardware.on_gpu(model) { 999 } else { 0 };
    tauri::async_runtime::spawn_blocking(move || engine::start(&program, &path, model.id, layers)).await.map_err(CmdError::internal)??;
    Ok(status(&state))
}

#[tauri::command]
pub fn hub_stop(state: State<'_, AppState>) -> CmdResult<Status> {
    unlocked(&state)?;
    stop();
    Ok(status(&state))
}
