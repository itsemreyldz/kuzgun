//! Saved sessions: the interface sends and gets plain tabs, the vault keeps them.

use crate::{now_ms, AppState, CmdResult};
use core_vault::capsules::{self, Card, Version};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::State;

/// Whether this is the first session save since the vault was opened.
pub(crate) fn first_save(state: &AppState) -> bool {
    static SEEN: AtomicU64 = AtomicU64::new(u64::MAX);
    let epoch = state.vault_epoch.load(Ordering::SeqCst);
    SEEN.swap(epoch, Ordering::SeqCst) != epoch
}

#[tauri::command]
pub async fn capsules_list(state: State<'_, AppState>) -> CmdResult<Vec<Card>> {
    state.with_vault(|v| Ok(capsules::cards(v.data())))
}

/// One version, to look at or to open.
#[tauri::command]
pub async fn capsule_open(state: State<'_, AppState>, id: String, version: usize) -> CmdResult<Version> {
    state.with_vault(|v| Ok(capsules::version(v.data(), &id, version)?))
}

#[tauri::command]
pub async fn capsule_save(state: State<'_, AppState>, name: String, version: Version) -> CmdResult<Vec<Card>> {
    let ((), _) = state.edit(|d| capsules::save(d, &name, version, now_ms()).map(|_| ()))?;
    state.with_vault(|v| Ok(capsules::cards(v.data())))
}

/// Deleting a session is meant to remove its trace from the older copies of the vault too.
#[tauri::command]
pub async fn capsule_remove(state: State<'_, AppState>, id: String) -> CmdResult<Vec<Card>> {
    state.erase(|d| capsules::remove(d, &id))?;
    state.with_vault(|v| Ok(capsules::cards(v.data())))
}
