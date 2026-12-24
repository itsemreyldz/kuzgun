//! Local memory: keeping the text of pages read and finding them again. The text
//! is read from the page on screen; the address comes from the engine. Nothing is
//! kept while a game runs or memory is short.

use crate::{governor, local_ai, local_files, now_ms, panes, tools, watcher, AppState, CmdError, CmdResult};
use core_vault::{
    migrator::LocalConfig,
    recall::{self, Page, Store, MAX_PAGES},
    summarize::{extract_quietly, Extract},
};
use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, State, Url};

mod index;

/// Built at the first search; gone when the vault locks.
static INDEX: Mutex<Option<index::Index>> = Mutex::new(None);

const MAX_PDF_BYTES: u64 = 20 * 1024 * 1024;
const MAX_PDF_PAGES: usize = 200;
const HITS: usize = 30;
/// What the page is, before its text is read.
const PROBE_JS: &str = "({ pdf: document.contentType === 'application/pdf', secret: !!document.querySelector('input[type=password]') })";

/// Drop the index, for locking and for burning traces.
pub fn close() {
    *INDEX.lock() = None;
}

/// The page store of the open vault; its key is made on first use.
fn store(state: &AppState) -> CmdResult<Store> {
    state.with_vault(|v| {
        if v.data().recall_key.is_empty() {
            v.data_mut().recall_key = recall::new_key()?;
            v.save()?;
        }
        Ok(Store::new(&v.dir().join("recall"), &v.data().recall_key)?)
    })
}

fn failed(e: rusqlite::Error) -> CmdError {
    CmdError::internal(e)
}

fn with_index<T>(state: &AppState, f: impl FnOnce(&mut index::Index) -> CmdResult<T>) -> CmdResult<T> {
    let store = store(state)?;
    let mut guard = INDEX.lock();
    if guard.is_none() {
        *guard = Some(index::Index::new(store.all()).map_err(failed)?);
    }
    f(guard.as_mut().ok_or_else(|| CmdError::internal("no index"))?)
}

fn pdf_text(bytes: &[u8]) -> Option<String> {
    let document = lopdf::Document::load_mem(bytes).ok()?;
    let pages: Vec<u32> = document.get_pages().keys().copied().take(MAX_PDF_PAGES).collect();
    // A page whose fonts cannot be read must not lose the others.
    let text: String = pages.iter().filter_map(|n| document.extract_text(&[*n]).ok()).collect();
    (!text.trim().is_empty()).then_some(text)
}

/// A PDF the user opened from disk, or one on the web fetched once more without cookies.
fn read_pdf(state: &AppState, url: &Url) -> Option<String> {
    let bytes = if url.scheme() == "file" {
        let path = url.to_file_path().ok().filter(|_| local_files::allowed(url))?;
        std::fs::metadata(&path).ok().filter(|m| m.len() <= MAX_PDF_BYTES)?;
        std::fs::read(path).ok()?
    } else {
        watcher::fetch_bytes(state, url.as_str(), MAX_PDF_BYTES)?
    };
    pdf_text(&bytes)
}

fn vector_of(config: &LocalConfig, text: &str) -> Option<Vec<f32>> {
    if config.ai_embed_model.is_empty() {
        return None;
    }
    local_ai::embed(config, text).ok()
}

/// Keep the page in `pane`, if memory is on and there is something to read.
#[tauri::command]
pub async fn recall_keep(app: AppHandle, state: State<'_, AppState>, pane: String) -> CmdResult<bool> {
    let (wanted, config) = state.with_vault(|v| {
        let settings = &v.data().settings;
        Ok((settings.recall && settings.save_history, v.data().local.clone()))
    })?;
    if !wanted || state.pulse.active() || governor::strained() || state.panes.tunnelled(&pane) {
        return Ok(false);
    }
    let Some(wv) = panes::webview(&app, &pane) else { return Ok(false) };
    let mut url = wv.url().map_err(CmdError::internal)?;
    url.set_fragment(None);
    if !matches!(url.scheme(), "http" | "https" | "file") {
        return Ok(false);
    }
    let probe = tools::evaluate_quietly(&wv, PROBE_JS, false)?;
    // A page asking for a password is somebody's account, not reading matter.
    if probe["secret"].as_bool() == Some(true) {
        return Ok(false);
    }
    let (title, text) = if probe["pdf"].as_bool() == Some(true) {
        let name = url.path_segments().and_then(|mut s| s.next_back()).unwrap_or_default().to_string();
        match read_pdf(&state, &url) {
            Some(text) => (name, text),
            None => return Ok(false),
        }
    } else {
        let page: Extract = serde_json::from_value(tools::evaluate_awaiting(&wv, &extract_quietly(), false)?).map_err(CmdError::internal)?;
        let text = [page.description.as_str(), page.text.as_str(), page.transcript.as_str()].join("\n").trim().to_string();
        (page.title.clone(), text)
    };
    if !recall::worth_keeping(url.as_str(), &text) {
        return Ok(false);
    }
    // The page may have moved on while it was read.
    let now = wv.url().map(|mut u| {
        u.set_fragment(None);
        u
    });
    if now.ok().as_ref() != Some(&url) {
        return Ok(false);
    }
    let vector = vector_of(&config, &format!("{title}\n{text}")).unwrap_or_default();
    let model = if vector.is_empty() { String::new() } else { config.ai_embed_model.clone() };
    let page = Page { url: url.to_string(), title: title.chars().take(200).collect(), text, seen_ms: now_ms(), vector, model };
    let store = store(&state)?;
    store.put(&page)?;
    let full = store.files() > MAX_PAGES + 200;
    if full {
        store.all();
        close();
    } else if let Some(index) = INDEX.lock().as_mut() {
        // What is searched is what was written, cut to its cap.
        if let Some(kept) = store.get(&page.url) {
            index.add(kept).map_err(failed)?;
        }
    }
    Ok(true)
}

#[derive(Serialize)]
pub struct Found {
    hits: Vec<index::Hit>,
    /// Ranked by meaning as well, with the user's model.
    semantic: bool,
}

/// `utc_offset_min` places "today" and "yesterday" where the user is.
#[tauri::command]
pub async fn recall_search(state: State<'_, AppState>, text: String, utc_offset_min: i32) -> CmdResult<Found> {
    let config = state.with_vault(|v| Ok(v.data().local.clone()))?;
    let query = recall::parse_query(&text, now_ms(), utc_offset_min.clamp(-840, 840));
    let vector = if query.terms.is_empty() { None } else { vector_of(&config, &text) };
    let semantic = vector.is_some();
    let hits = with_index(&state, |index| {
        index.search(&query, vector.as_deref().map(|v| (v, config.ai_embed_model.as_str())), HITS).map_err(failed)
    })?;
    Ok(Found { hits, semantic })
}

#[tauri::command]
pub async fn recall_count(state: State<'_, AppState>) -> CmdResult<usize> {
    if state.with_vault(|v| Ok(v.data().recall_key.is_empty()))? {
        return Ok(0);
    }
    with_index(&state, |index| Ok(index.len()))
}

/// Forget one address, when it leaves the history.
pub fn forget(state: &AppState, url: &str) {
    if state.with_vault(|v| Ok(v.data().recall_key.is_empty())).unwrap_or(true) {
        return;
    }
    if let Ok(store) = store(state) {
        store.remove(url);
        if let Some(index) = INDEX.lock().as_mut() {
            let _ = index.remove(url);
        }
    }
}

/// Forget every page of this vault.
pub fn forget_all(state: &AppState) -> usize {
    if state.with_vault(|v| Ok(v.data().recall_key.is_empty())).unwrap_or(true) {
        return 0;
    }
    close();
    store(state).map_or(0, |store| store.clear())
}

#[tauri::command]
pub async fn recall_forget(state: State<'_, AppState>, url: String) -> CmdResult<()> {
    forget(&state, &url);
    Ok(())
}

#[tauri::command]
pub async fn recall_clear(state: State<'_, AppState>) -> CmdResult<usize> {
    Ok(forget_all(&state))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_words_of_a_pdf_are_read() {
        use lopdf::{content::Content, content::Operation, dictionary, Document, Object, Stream};
        let mut doc = Document::with_version("1.5");
        let pages = doc.new_object_id();
        let font = doc.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Courier" });
        let resources = doc.add_object(dictionary! { "Font" => dictionary! { "F1" => font } });
        let body = Content {
            operations: vec![
                Operation::new("BT", vec![]),
                Operation::new("Tf", vec!["F1".into(), 12.into()]),
                Operation::new("Td", vec![50.into(), 700.into()]),
                Operation::new("Tj", vec![Object::string_literal("kahve raporu")]),
                Operation::new("ET", vec![]),
            ],
        };
        let content = doc.add_object(Stream::new(dictionary! {}, body.encode().unwrap()));
        let page = doc.add_object(dictionary! { "Type" => "Page", "Parent" => pages, "Contents" => content, "Resources" => resources });
        doc.objects.insert(pages, Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => vec![page.into()], "Count" => 1 }));
        let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages });
        doc.trailer.set("Root", catalog);
        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        assert!(pdf_text(&bytes).unwrap().contains("kahve raporu"));
        assert_eq!(pdf_text(b"not a pdf"), None);
    }
}
