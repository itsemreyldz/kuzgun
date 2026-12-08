//! The built-in add-ons in the shell. Every command that acts for one asks first
//! whether it is switched on.

use crate::{tools, AppState, CmdError, CmdResult};
use core_vault::addons::{self, Addons, Flashcard, Source};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn addons_get(state: State<'_, AppState>) -> CmdResult<Addons> {
    state.with_vault(|v| Ok(v.data().addons.clone()))
}

#[tauri::command]
pub async fn addons_set(state: State<'_, AppState>, id: String, on: bool) -> CmdResult<Addons> {
    state.edit(|d| addons::set_on(d, &id, on))?;
    addons_get(state).await
}

/// Read the page of tab `tab` for a page add-on.
#[tauri::command]
pub async fn addon_read(app: AppHandle, state: State<'_, AppState>, tab: String, id: String) -> CmdResult<serde_json::Value> {
    state.with_vault(|v| Ok(addons::require(v.data(), &id)?))?;
    let script = addons::page_script(&id).ok_or_else(|| CmdError::new("not_found", "this add-on reads no pages"))?;
    tools::evaluate_quietly(&tools::page(&app, &tab)?, script, false)
}

#[tauri::command]
pub async fn addon_source_save(state: State<'_, AppState>, source: Source) -> CmdResult<Addons> {
    state.edit(|d| addons::require(d, "cite").and_then(|()| addons::save_source(d, source)))?;
    addons_get(state).await
}

#[tauri::command]
pub async fn addon_source_remove(state: State<'_, AppState>, url: String) -> CmdResult<Addons> {
    state.edit(|d| {
        addons::remove_source(d, &url);
        Ok(())
    })?;
    addons_get(state).await
}

#[tauri::command]
pub async fn addon_cards_add(state: State<'_, AppState>, cards: Vec<Flashcard>) -> CmdResult<Addons> {
    state.edit(|d| addons::require(d, "cards").and_then(|()| addons::add_cards(d, cards)))?;
    addons_get(state).await
}

#[tauri::command]
pub async fn addon_card_remove(state: State<'_, AppState>, front: String, back: String) -> CmdResult<Addons> {
    state.edit(|d| {
        addons::remove_card(d, &front, &back);
        Ok(())
    })?;
    addons_get(state).await
}
