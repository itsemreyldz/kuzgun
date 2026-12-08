//! Saving a page as an integrity proof (one zip: the page, its picture, a signed
//! manifest) and checking such a file.

use crate::{now_ms, tools, AppState, CmdError, CmdResult};
use base64::{engine::general_purpose::STANDARD, Engine};
use core_vault::proof::{self, Manifest, MANIFEST, PARTS, SIGNATURE};
use serde::Serialize;
use std::io::{Cursor, Read, Write};
use tauri::{AppHandle, State};

const MAX_PART_BYTES: u64 = 80 * 1024 * 1024;
const MAX_FILE_BYTES: usize = 100 * 1024 * 1024;

fn engine(e: impl ToString) -> CmdError {
    CmdError::new("engine", e.to_string())
}

fn broken(why: impl ToString) -> CmdError {
    CmdError::new("proof_broken", why.to_string())
}

/// The vault's signing key, made the first time it is needed.
fn key(state: &AppState) -> CmdResult<String> {
    let existing = state.with_vault(|v| Ok(v.data().proof_key.clone()))?;
    if !existing.is_empty() {
        return Ok(existing);
    }
    let made = proof::new_key()?;
    Ok(state.edit(|d| {
        if d.proof_key.is_empty() {
            d.proof_key = made;
        }
        Ok(d.proof_key.clone())
    })?.0)
}

fn pack(archive: &[u8], picture: &[u8], sealed: &proof::Sealed) -> CmdResult<Vec<u8>> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, bytes) in [(PARTS[0], archive), (PARTS[1], picture), (MANIFEST, &sealed.manifest), (SIGNATURE, sealed.signature.as_bytes())] {
        zip.start_file(name, options).map_err(engine)?;
        zip.write_all(bytes).map_err(engine)?;
    }
    Ok(zip.finish().map_err(engine)?.into_inner())
}

/// The manifest of an untouched proof. Anything beside the four files is refused:
/// it would not be covered by the signature.
fn unpack(bytes: &[u8]) -> CmdResult<Manifest> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(broken)?;
    if zip.len() != 4 {
        return Err(broken("a proof holds four files"));
    }
    let mut read = |name: &str| -> CmdResult<Vec<u8>> {
        let mut out = Vec::new();
        zip.by_name(name).map_err(broken)?.take(MAX_PART_BYTES + 1).read_to_end(&mut out).map_err(broken)?;
        if out.len() as u64 > MAX_PART_BYTES {
            return Err(broken("a file in it is too large"));
        }
        Ok(out)
    };
    let (manifest, signature, archive, picture) = (read(MANIFEST)?, read(SIGNATURE)?, read(PARTS[0])?, read(PARTS[1])?);
    proof::check(&manifest, &String::from_utf8_lossy(&signature), &archive, &picture).map_err(broken)
}

/// Save the page in tab `id`, which must be on screen, as a proof.
#[tauri::command]
pub async fn studio_proof(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Option<String>> {
    let key = key(&state)?;
    let page = tools::page(&app, &id)?;
    let address = page.url().map_err(engine)?;
    if !matches!(address.scheme(), "http" | "https") {
        return Err(CmdError::new("invalid_input", "only web pages can be sealed"));
    }
    let title = tools::evaluate_quietly(&page, "document.title", false)?.as_str().unwrap_or_default().to_string();
    let snapshot: serde_json::Value =
        serde_json::from_str(&tools::devtools(&page, "Page.captureSnapshot", r#"{"format":"mhtml"}"#.into())?).map_err(CmdError::internal)?;
    let archive = snapshot["data"].as_str().ok_or_else(|| engine("the page could not be saved"))?.as_bytes().to_vec();
    let picture = STANDARD.decode(tools::pane_screenshot(app.clone(), id, true).await?).map_err(CmdError::internal)?;
    // Both must be of the same page.
    if page.url().map_err(engine)? != address {
        return Err(engine("the page changed while it was being saved"));
    }
    let sealed = proof::seal(&key, address.as_str(), &title, now_ms(), &archive, &picture)?;
    let file = pack(&archive, &picture, &sealed)?;
    let name = tools::safe_name(&format!("kanit {}", address.host_str().unwrap_or_default().replace('.', "-")), "zip");
    let Some(path) = tools::pick_save(&app, &name, "ZIP", "zip").await else { return Ok(None) };
    std::fs::write(&path, file).map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(Some(path.display().to_string()))
}

#[derive(Serialize)]
pub struct Checked {
    url: String,
    title: String,
    taken_ms: u64,
    fingerprint: String,
    /// Signed with this vault's key.
    ours: bool,
}

#[tauri::command]
pub async fn studio_proof_check(state: State<'_, AppState>, file: String) -> CmdResult<Checked> {
    let key = state.with_vault(|v| Ok(v.data().proof_key.clone()))?;
    if file.len() > MAX_FILE_BYTES / 3 * 4 {
        return Err(CmdError::new("invalid_input", "the file is too large"));
    }
    let bytes = STANDARD.decode(file).map_err(broken)?;
    let manifest = tauri::async_runtime::spawn_blocking(move || unpack(&bytes)).await.map_err(CmdError::internal)??;
    Ok(Checked {
        ours: !key.is_empty() && proof::public_of(&key)? == manifest.public_key,
        fingerprint: proof::fingerprint(&manifest.public_key),
        url: manifest.url,
        title: manifest.title,
        taken_ms: manifest.taken_ms,
    })
}

#[cfg(test)]
mod tests;
