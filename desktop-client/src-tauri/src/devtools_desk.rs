//! The studio's developer desk. A SQLite file is opened from memory, read only.
//! The API station sends exactly the one request the user wrote: no cookies, no
//! redirects followed, the reply capped.

use crate::{ocr, tools, CmdError, CmdResult};
use base64::Engine;
use rusqlite::{types::ValueRef, Connection, MAIN_DB};
use serde::{Deserialize, Serialize};
use std::{io::Read, time::Duration};

const MAX_DATABASE_BYTES: usize = 100 * 1024 * 1024;
const MAX_ROWS: usize = 500;
const MAX_CELL: usize = 500;
const MAX_TABLES: u32 = 200;
const MAX_REPLY_BYTES: u64 = 2 * 1024 * 1024;
const MAX_BODY_BYTES: usize = 1024 * 1024;
const MAX_PICTURE_BYTES: usize = 60 * 1024 * 1024;
/// The interface stops at 300 MB; a little room for the last piece.
const MAX_RECORDING_BYTES: usize = 320 * 1024 * 1024;
const METHODS: [&str; 7] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

#[derive(Serialize, Debug)]
pub struct Sheet {
    tables: Vec<String>,
    /// The shown table: its column names, then up to `MAX_ROWS` rows.
    rows: Vec<Vec<String>>,
    total: i64,
}

fn broken(e: impl ToString) -> CmdError {
    CmdError::new("bad_database", e.to_string())
}

fn quoted(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

fn cell(value: ValueRef<'_>) -> String {
    match value {
        ValueRef::Null => String::new(),
        ValueRef::Integer(n) => n.to_string(),
        ValueRef::Real(n) => n.to_string(),
        ValueRef::Text(t) => String::from_utf8_lossy(t).chars().take(MAX_CELL).collect(),
        ValueRef::Blob(b) => format!("[{} B]", b.len()),
    }
}

fn read_database(bytes: &[u8], wanted: Option<&str>) -> CmdResult<Sheet> {
    if !bytes.starts_with(b"SQLite format 3\0") {
        return Err(broken("not a SQLite file"));
    }
    let mut db = Connection::open_in_memory().map_err(broken)?;
    db.deserialize_read_exact(MAIN_DB, bytes, bytes.len(), true).map_err(broken)?;
    // A file from elsewhere: its schema gets no trust.
    db.execute_batch("PRAGMA trusted_schema = OFF; PRAGMA cell_size_check = ON;").map_err(broken)?;

    // Plain tables only: a view or a virtual table can be written to run for ever.
    let tables: Vec<String> = db
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND upper(sql) NOT LIKE 'CREATE VIRTUAL%' ORDER BY name LIMIT ?1")
        .and_then(|mut q| q.query_map([MAX_TABLES], |r| r.get(0))?.collect())
        .map_err(broken)?;
    let Some(name) = wanted.and_then(|w| tables.iter().find(|t| *t == w)).or_else(|| tables.first()) else {
        return Ok(Sheet { tables, rows: Vec::new(), total: 0 });
    };
    let total = db.query_row(&format!("SELECT count(*) FROM {}", quoted(name)), [], |r| r.get(0)).map_err(broken)?;
    let mut query = db.prepare(&format!("SELECT * FROM {} LIMIT {MAX_ROWS}", quoted(name))).map_err(broken)?;
    let width = query.column_count();
    let mut rows = vec![query.column_names().map(str::to_string).collect::<Vec<_>>()];
    let mut found = query.query([]).map_err(broken)?;
    while let Some(row) = found.next().map_err(broken)? {
        rows.push((0..width).map(|i| row.get_ref(i).map(cell).unwrap_or_default()).collect());
    }
    drop(found);
    drop(query);
    Ok(Sheet { tables, rows, total })
}

#[tauri::command]
pub async fn studio_sqlite(file: String, table: Option<String>) -> CmdResult<Sheet> {
    if file.len() > MAX_DATABASE_BYTES / 3 * 4 {
        return Err(CmdError::new("invalid_input", "the file is too large"));
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(file).map_err(broken)?;
    tauri::async_runtime::spawn_blocking(move || read_database(&bytes, table.as_deref())).await.map_err(CmdError::internal)?
}

#[derive(Deserialize)]
pub struct Ask {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: String,
}

#[derive(Serialize, Debug)]
pub struct Answer {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
    millis: u64,
    truncated: bool,
}

fn send(ask: Ask) -> CmdResult<Answer> {
    let invalid = |why: &str| CmdError::new("invalid_input", why);
    if !METHODS.contains(&ask.method.as_str()) {
        return Err(invalid("unknown method"));
    }
    let url = tauri::Url::parse(&ask.url).map_err(|_| invalid("not an address"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(invalid("only http and https"));
    }
    if ask.body.len() > MAX_BODY_BYTES || ask.headers.len() > 50 {
        return Err(invalid("the request is too large"));
    }
    let config = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(30)))
        .max_redirects(0)
        .http_status_as_error(false)
        .allow_non_standard_methods(true)
        .build();
    let agent = ureq::Agent::new_with_config(config);
    let mut request = ureq::http::Request::builder().method(ask.method.as_str()).uri(url.as_str());
    for (name, value) in &ask.headers {
        if !name.trim().is_empty() {
            request = request.header(name.trim(), value.trim());
        }
    }
    let started = std::time::Instant::now();
    let failed = |e: ureq::Error| CmdError::new("network", e.to_string());
    let mut response = if ask.body.is_empty() {
        agent.run(request.body(()).map_err(|_| invalid("a header is not valid"))?).map_err(failed)?
    } else {
        agent.run(request.body(ask.body).map_err(|_| invalid("a header is not valid"))?).map_err(failed)?
    };
    let headers = response.headers().iter().map(|(n, v)| (n.to_string(), String::from_utf8_lossy(v.as_bytes()).into_owned())).collect();
    let mut bytes = Vec::new();
    response.body_mut().as_reader().take(MAX_REPLY_BYTES + 1).read_to_end(&mut bytes).map_err(|e| CmdError::new("network", e.to_string()))?;
    let truncated = bytes.len() as u64 > MAX_REPLY_BYTES;
    bytes.truncate(MAX_REPLY_BYTES as usize);
    Ok(Answer {
        status: response.status().as_u16(),
        headers,
        body: String::from_utf8_lossy(&bytes).into_owned(),
        millis: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
        truncated,
    })
}

#[tauri::command]
pub async fn studio_request(state: tauri::State<'_, crate::AppState>, request: Ask) -> CmdResult<Answer> {
    state.with_vault(|_| Ok(()))?;
    tauri::async_runtime::spawn_blocking(move || send(request)).await.map_err(CmdError::internal)?
}

/// A project holds its picture as text, a third larger than the picture itself.
const MAX_TEXT_BYTES: usize = 200 * 1024 * 1024;

/// A table, or a drawing as an SVG or a project; nothing else can be written this way.
fn table_file(name: &str) -> CmdResult<(String, &'static str)> {
    let (stem, extension) = name.rsplit_once('.').unwrap_or((name, ""));
    let extension = ["csv", "json", "svg", "kzdraw"].into_iter().find(|e| *e == extension).ok_or_else(|| CmdError::new("invalid_input", "only CSV, JSON, SVG or a drawing"))?;
    Ok((tools::safe_name(stem, extension), extension))
}

#[tauri::command]
pub async fn studio_save_text(app: tauri::AppHandle, name: String, content: String) -> CmdResult<Option<String>> {
    if content.len() > MAX_TEXT_BYTES {
        return Err(CmdError::new("invalid_input", "the file is too large"));
    }
    let (name, extension) = table_file(&name)?;
    let Some(path) = tools::pick_save(&app, &name, &extension.to_uppercase(), extension).await else { return Ok(None) };
    std::fs::write(&path, content).map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(Some(path.display().to_string()))
}

/// The writing in the chosen part of a picture, read by Windows.
#[tauri::command]
pub async fn studio_read_picture(png: String, region: ocr::Region) -> CmdResult<String> {
    if png.len() > MAX_PICTURE_BYTES / 3 * 4 {
        return Err(CmdError::new("invalid_input", "the picture is too large"));
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(png).map_err(|_| CmdError::new("invalid_input", "not a picture"))?;
    tauri::async_runtime::spawn_blocking(move || ocr::read_text(&bytes, region))
        .await
        .map_err(CmdError::internal)?
        .map_err(|e| match e.as_str() {
            "no_ocr_language" => CmdError::new("no_ocr_language", e),
            _ => CmdError::new("ocr", e),
        })
}

/// A WebM file (the recorder's), written where the user chooses.
#[tauri::command]
pub async fn studio_save_recording(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> CmdResult<Option<String>> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err(CmdError::new("invalid_input", "not a recording")) };
    if !is_webm(bytes) {
        return Err(CmdError::new("invalid_input", "not a recording"));
    }
    let Some(path) = tools::pick_save(&app, "KUZGUN.webm", core_vault::lang::tr("Medya"), "webm").await else { return Ok(None) };
    std::fs::write(&path, bytes).map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(Some(path.display().to_string()))
}

fn is_webm(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) && bytes.len() <= MAX_RECORDING_BYTES
}

#[cfg(test)]
mod tests;
