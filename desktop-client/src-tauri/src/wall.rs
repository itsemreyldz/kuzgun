//! The request wall: which hosts the page of each tab has called, and the
//! user's own blocks. The counts live in memory only.

use super::*;
use core_vault::privacy::{self, HostRow, Traffic};
use std::collections::BTreeMap;

static SEEN: parking_lot::Mutex<BTreeMap<String, Traffic>> = parking_lot::Mutex::new(BTreeMap::new());

pub fn note(pane: &str, page: &str, request: &str, stopped: bool) {
    let mut seen = SEEN.lock();
    match seen.get_mut(pane) {
        Some(traffic) => traffic.note(page, request, stopped),
        None => seen.entry(pane.to_string()).or_default().note(page, request, stopped),
    }
}

/// The tab's page is gone (or, with `None`, all of them).
pub fn forget(pane: Option<&str>) {
    let mut seen = SEEN.lock();
    match pane {
        Some(pane) => drop(seen.remove(pane)),
        None => seen.clear(),
    }
}

#[derive(serde::Serialize)]
pub(crate) struct WallRow {
    #[serde(flatten)]
    row: HostRow,
    /// The user's block covers this host on this site.
    blocked: bool,
}

#[tauri::command]
pub(crate) fn wall_requests(state: State<'_, AppState>, tab: String) -> Vec<WallRow> {
    let (page, rows) = match SEEN.lock().get(&tab) {
        Some(traffic) => (traffic.page().to_string(), traffic.rows()),
        None => return Vec::new(),
    };
    let list = state.vault.lock().as_ref().map(|v| v.data().blocked_hosts.clone()).unwrap_or_default();
    rows.into_iter()
        .map(|row| WallRow { blocked: privacy::blocked(&list, &page, &format!("https://{}/", row.host)), row })
        .collect()
}

#[tauri::command]
pub(crate) async fn wall_block(state: State<'_, AppState>, url: String, host: String, on: bool) -> CmdResult<VaultView> {
    let (_, out) = state.edit(|d| privacy::set_blocked(d, &url, &host, on))?;
    state.shield.set_blocked_hosts(out.data.blocked_hosts.clone());
    Ok(out)
}
