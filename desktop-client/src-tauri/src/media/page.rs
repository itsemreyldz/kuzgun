//! The pictures, sounds and videos of the open page, saved to a folder the user
//! picks. Only what was listed for that page can be saved.

use super::{open, store, without_fragment};
use crate::{downloads, panes, tools, AppState, CmdError, CmdResult};
use core_vault::shield::Shield;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State, Url};

const SCRIPT: &str = core_vault::page_scripts::PAGE_FILES_JS;
const MOST: usize = 300;

/// pane id → (page address, listed addresses).
static LISTED: Mutex<BTreeMap<String, (String, Vec<String>)>> = Mutex::new(BTreeMap::new());

pub fn forget() {
    LISTED.lock().clear();
}

#[derive(Deserialize)]
struct Seen {
    kind: String,
    url: String,
    #[serde(default)]
    width: u32,
    #[serde(default)]
    height: u32,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct PageFile {
    /// `image`, `audio` or `video`.
    pub kind: String,
    pub url: String,
    pub name: String,
    pub host: String,
    pub width: u32,
    pub height: u32,
}

fn name_in(url: &Url) -> String {
    let last = url.path_segments().and_then(|mut s| s.next_back()).unwrap_or_default();
    downloads::segmented::percent_decoded(last)
}

/// Keep what may be asked for: web addresses that pass the Shield and do not
/// lead from a public page into the local network.
fn accept(shield: &Shield, page: &Url, answer: serde_json::Value) -> Vec<PageFile> {
    let seen: Vec<Seen> = serde_json::from_value(answer).unwrap_or_default();
    seen.into_iter()
        .filter(|s| matches!(s.kind.as_str(), "image" | "audio" | "video"))
        .filter_map(|s| {
            let url = Url::parse(&s.url).ok().filter(|u| super::reachable(shield, u, page))?;
            let name = Some(name_in(&url)).filter(|n| !n.is_empty()).unwrap_or_else(|| s.kind.clone());
            let host = url.host_str().unwrap_or_default().to_string();
            Some(PageFile { kind: s.kind, url: url.into(), name, host, width: s.width, height: s.height })
        })
        .take(MOST)
        .collect()
}

fn current_page(app: &AppHandle, id: &str) -> CmdResult<(tauri::Webview, Url)> {
    let wv = app.get_webview(&panes::label(id)).ok_or_else(|| CmdError::new("not_found", "the tab has no page"))?;
    let url = wv.url().map_err(CmdError::internal)?;
    Ok((wv, url))
}

#[tauri::command]
pub async fn page_files(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Vec<PageFile>> {
    let (wv, page) = current_page(&app, &id)?;
    let files = accept(&state.shield, &page, tools::evaluate_quietly(&wv, SCRIPT, false)?);
    let urls = files.iter().map(|f| f.url.clone()).collect();
    LISTED.lock().insert(id, (without_fragment(page.as_str()).to_string(), urls));
    Ok(files)
}

fn extension_for(content_type: &str) -> Option<&'static str> {
    Some(match content_type.split(';').next()?.trim() {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/avif" => "avif",
        "image/svg+xml" => "svg",
        "audio/mpeg" => "mp3",
        "audio/mp4" => "m4a",
        "audio/ogg" => "ogg",
        "audio/wav" | "audio/x-wav" => "wav",
        "video/mp4" => "mp4",
        "video/webm" => "webm",
        _ => return None,
    })
}

/// A safe name whose ending matches what the server says it sent.
fn name_for(url: &Url, content_type: &str) -> String {
    let name = downloads::sanitize_file_name(&name_in(url));
    let Some(extension) = extension_for(content_type) else { return name };
    let ending = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase());
    if ending.as_deref().is_some_and(|e| e == extension || (e == "jpeg" && extension == "jpg")) {
        return name;
    }
    // An address ending in `.php` or in nothing is not the file's type.
    let stem = name.rsplit_once('.').map_or(name.as_str(), |(s, _)| s);
    format!("{stem}.{extension}")
}

fn save_one(shield: &Shield, url: &str, page: &Url, folder: &Path) -> CmdResult<()> {
    let (target, response) = open(shield, url, page)?;
    let kind = response.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or_default();
    // A login or error page handed out instead of the file is not the file.
    if kind.starts_with("text/html") {
        return Err(CmdError::new("blocked", "the server did not send the file"));
    }
    let name = name_for(&target, kind);
    if core_vault::protect::deceptive_file_name(&name) {
        return Err(CmdError::new("deceptive_name", "the file name hides what it is"));
    }
    store(response, &downloads::unique_path(folder, &name, |_| false))
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Saved {
    pub saved: usize,
    pub failed: usize,
}

fn save_all(shield: &Shield, urls: &[String], page: &Url, folder: &Path) -> Saved {
    let saved = urls.iter().filter(|url| save_one(shield, url, page, folder).is_ok()).count();
    Saved { saved, failed: urls.len() - saved }
}

#[tauri::command]
pub async fn page_files_save(app: AppHandle, state: State<'_, AppState>, id: String, urls: Vec<String>) -> CmdResult<Option<Saved>> {
    state.panes.refuse_tunnelled(&id)?;
    let (_, page) = current_page(&app, &id)?;
    let listed = LISTED.lock().get(&id).filter(|(of, _)| of == without_fragment(page.as_str())).map(|(_, l)| l.clone());
    let listed = listed.ok_or_else(|| CmdError::new("not_found", "list the page's files first"))?;
    let urls: Vec<String> = urls.into_iter().filter(|u| listed.contains(u)).take(MOST).collect();
    if urls.is_empty() {
        return Err(CmdError::new("invalid_input", "nothing to save"));
    }
    let Some(folder): Option<PathBuf> = tools::pick_folder(&app, core_vault::lang::tr("Kaydedilecek klasör")).await else {
        return Ok(None);
    };
    let shield = state.shield.clone();
    tauri::async_runtime::spawn_blocking(move || save_all(&shield, &urls, &page, &folder))
        .await
        .map(Some)
        .map_err(CmdError::internal)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn url(u: &str) -> Url {
        Url::parse(u).unwrap()
    }

    #[test]
    fn the_pages_word_is_checked_before_anything_is_listed() {
        let answer = json!([
            { "kind": "image", "url": "https://cdn.example/foto%201.jpg", "width": 800, "height": 600 },
            { "kind": "audio", "url": "https://cdn.example/ses.mp3" },
            { "kind": "image", "url": "http://192.168.1.1/kamera.jpg" },
            { "kind": "image", "url": "file:///C:/gizli.png" },
            { "kind": "script", "url": "https://cdn.example/a.js" },
            { "kind": "image", "url": "https://cdn.example/" },
        ]);
        let files = accept(&Shield::with_defaults(), &url("https://a.example/"), answer);
        assert_eq!(files.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), ["foto 1.jpg", "ses.mp3", "image"]);
        assert_eq!((files[0].width, files[0].host.as_str()), (800, "cdn.example"));
        assert!(accept(&Shield::with_defaults(), &url("https://a.example/"), json!("not a list")).is_empty());
    }

    #[test]
    fn the_name_ends_as_the_content_does() {
        assert_eq!(name_for(&url("https://a.example/x/foto.jpeg?s=2"), "image/jpeg"), "foto.jpeg");
        assert_eq!(name_for(&url("https://a.example/resim.php?id=4"), "image/png"), "resim.png");
        assert_eq!(name_for(&url("https://a.example/a1b2c3"), "image/webp; q=1"), "a1b2c3.webp");
        assert_eq!(name_for(&url("https://a.example/belge.bin"), "application/octet-stream"), "belge.bin");
    }
}
