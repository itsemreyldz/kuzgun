//! The offline bag: articles saved without adverts, each copy encrypted. Saving a
//! page again keeps the older copy, so earlier versions stay readable.

use crate::{now_ms, pagetools, panes, AppState, CmdError, CmdResult};
use core_vault::{
    blobs, diff,
    records::{self, SnapshotMeta},
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

/// What all copies together may take on this computer.
const ROOM: u64 = 200 * 1024 * 1024;

/// Whether one more copy of `one_more` bytes still finds its place.
fn fits(kept: impl Iterator<Item = u64>, one_more: usize) -> bool {
    kept.sum::<u64>().saturating_add(one_more as u64) <= ROOM
}

#[derive(Serialize, Deserialize)]
pub struct Block {
    tag: String,
    text: String,
}

#[derive(Serialize)]
pub struct Article {
    url: String,
    title: String,
    saved_ms: u64,
    blocks: Vec<Block>,
}

/// A saved copy and the room it takes on this computer.
#[derive(Serialize)]
pub struct Kept {
    #[serde(flatten)]
    meta: SnapshotMeta,
    bytes: u64,
}

#[derive(Deserialize)]
struct Read {
    title: String,
    blocks: Vec<Block>,
}

#[tauri::command]
pub async fn bag_save(app: AppHandle, state: State<'_, AppState>, pane: String) -> CmdResult<()> {
    let (dir, kept) = state.with_vault(|v| Ok((v.dir().join("blobs"), records::list_snapshots(v.data()))))?;
    // Nothing of a private tab is written down. A guest's vault goes with the session.
    if !state.guest && state.panes.entries.lock().get(&pane).is_some_and(|e| e.private) {
        return Err(CmdError::new("private_kept", "a private page is not kept"));
    }
    let wv = panes::webview(&app, &pane).ok_or_else(|| CmdError::new("not_found", "the page is not open"))?;
    // The address comes from the engine, never from the page.
    let url = wv.url().map_err(CmdError::internal)?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(CmdError::new("not_found", "not a web page"));
    }
    let read: Read = serde_json::from_value(pagetools::call(&wv, "reader", &[])?)
        .map_err(|_| CmdError::new("nothing_to_save", "no readable text"))?;
    let excerpt = read.blocks.iter().find(|b| b.tag == "p").or(read.blocks.first()).map(|b| b.text.clone()).unwrap_or_default();
    if excerpt.trim().is_empty() {
        return Err(CmdError::new("nothing_to_save", "no readable text"));
    }
    let text = serde_json::to_vec(&read.blocks).map_err(CmdError::internal)?;
    if kept.len() >= records::MAX_SNAPSHOTS || !fits(kept.iter().map(|c| blobs::size(&dir, &c.id)), text.len()) {
        return Err(CmdError::new("bag_full", "the bag is full"));
    }
    let blob = blobs::seal(&dir, &text)?;
    let id = blob.id.clone();
    let (dropped, _) = state
        .edit(|d| records::add_snapshot(d, url.as_str(), &read.title, &excerpt, blob, now_ms()))
        .inspect_err(|_| blobs::remove(&dir, &id))?;
    for old in dropped {
        blobs::remove(&dir, &old);
    }
    Ok(())
}

#[tauri::command]
pub async fn bag_list(state: State<'_, AppState>) -> CmdResult<Vec<Kept>> {
    let (dir, list) = state.with_vault(|v| Ok((v.dir().join("blobs"), records::list_snapshots(v.data()))))?;
    Ok(list.into_iter().map(|meta| Kept { bytes: blobs::size(&dir, &meta.id), meta }).collect())
}

#[tauri::command]
pub async fn bag_read(state: State<'_, AppState>, id: String) -> CmdResult<Article> {
    state.with_vault(|v| {
        let copy = records::snapshot(v.data(), &id)?;
        let bytes = blobs::open(&v.dir().join("blobs"), &copy.blob)?;
        let blocks = serde_json::from_slice(&bytes).map_err(CmdError::internal)?;
        Ok(Article { url: copy.url.clone(), title: copy.title.clone(), saved_ms: copy.saved_ms, blocks })
    })
}

/// The saved copy beside the page as it is now, line by line.
#[tauri::command]
pub async fn bag_compare(app: AppHandle, state: State<'_, AppState>, pane: String, id: String) -> CmdResult<Vec<diff::Line>> {
    let (url, saved) = state.with_vault(|v| {
        let copy = records::snapshot(v.data(), &id)?;
        let bytes = blobs::open(&v.dir().join("blobs"), &copy.blob)?;
        let blocks: Vec<Block> = serde_json::from_slice(&bytes).map_err(CmdError::internal)?;
        Ok((copy.url.clone(), blocks))
    })?;
    let wv = panes::webview(&app, &pane).ok_or_else(|| CmdError::new("not_found", "the page is not open"))?;
    if wv.url().map_err(CmdError::internal)?.as_str() != url {
        return Err(CmdError::new("other_page", "open the saved page first"));
    }
    let now: Read = serde_json::from_value(pagetools::call(&wv, "reader", &[])?)
        .map_err(|_| CmdError::new("nothing_to_save", "no readable text"))?;
    let text = |blocks: Vec<Block>| blocks.into_iter().map(|b| b.text).collect::<Vec<_>>();
    Ok(diff::lines(&text(saved), &text(now.blocks)))
}

#[tauri::command]
pub async fn bag_remove(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let dir = state.with_vault(|v| Ok(v.dir().join("blobs")))?;
    state.edit(|d| {
        records::remove_snapshot(d, &id);
        Ok(())
    })?;
    blobs::remove(&dir, &id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{fits, ROOM};

    #[test]
    fn copies_share_one_limit_and_the_last_byte_still_fits() {
        assert!(fits([].into_iter(), 1));
        assert!(fits([ROOM - 10].into_iter(), 10));
        assert!(!fits([ROOM - 10, 1].into_iter(), 10));
    }
}
