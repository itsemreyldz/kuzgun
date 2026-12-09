//! Commands for secure notes, payment cards, the password health check and
//! snoozed tabs. As with passwords, a secret leaves the core only for the one
//! entry the user asked about.

use crate::{now_ms, pagetools, panes, tools, AppState, CmdError, CmdResult, VaultView};
use core_vault::{
    accounts,
    boards::{self, Board},
    migrator::SnoozedTab,
    page_scripts,
    passwords::{self, HealthIssue},
    persona,
    records::{self, CardInput, CardMeta, NoteMeta},
    workflows::{self, Workflow},
};
use serde::Serialize;
use tauri::{AppHandle, State};
use zeroize::Zeroizing;

#[tauri::command]
pub async fn passwords_health(state: State<'_, AppState>) -> CmdResult<Vec<HealthIssue>> {
    state.with_vault(|v| Ok(passwords::health(v.data())))
}

/// Fill a sign-up form with a made-up person that stays the same for this site.
/// Answers how many boxes were filled.
#[tauri::command]
pub async fn persona_fill(app: AppHandle, state: State<'_, AppState>, pane: String) -> CmdResult<u64> {
    let wv = panes::webview(&app, &pane).ok_or_else(|| CmdError::new("not_found", "the page is not open"))?;
    let url = wv.url().map_err(CmdError::internal)?;
    let origin = passwords::origin_of(url.as_str()).ok_or_else(|| CmdError::new("not_found", "not a web page"))?;
    let (seed, _) = state.edit(|d| {
        if d.persona_seed == 0 {
            d.persona_seed = core_vault::identity::random_seed()?;
        }
        Ok(d.persona_seed)
    })?;
    let who = serde_json::to_value(persona::persona(seed, &origin)).map_err(CmdError::internal)?;
    Ok(pagetools::call(&wv, "fillIdentity", &[who])?.as_u64().unwrap_or(0))
}

/// The account closing page of a well-known service, from a list on this device.
#[tauri::command]
pub fn account_closing_page(url: String) -> Option<&'static str> {
    accounts::closing_page(&url)
}

#[tauri::command]
pub async fn notes_list(state: State<'_, AppState>) -> CmdResult<Vec<NoteMeta>> {
    state.with_vault(|v| Ok(records::list_notes(v.data())))
}

#[tauri::command]
pub async fn notes_get(state: State<'_, AppState>, id: String) -> CmdResult<String> {
    state.with_vault(|v| Ok(records::note(v.data(), &id)?.body.clone()))
}

#[tauri::command]
pub async fn notes_save(state: State<'_, AppState>, id: Option<String>, title: String, body: String) -> CmdResult<String> {
    let body = Zeroizing::new(body);
    Ok(state.edit(|d| records::save_note(d, id.as_deref(), &title, &body, now_ms()))?.0)
}

#[tauri::command]
pub async fn notes_add_page(state: State<'_, AppState>, url: String, title: String, body: String) -> CmdResult<String> {
    let body = Zeroizing::new(body);
    Ok(state.edit(|d| records::save_page_note(d, &url, &title, &body, now_ms()))?.0)
}

#[tauri::command]
pub async fn notes_remove(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.edit(|d| {
        records::remove_note(d, &id);
        Ok(())
    })?;
    Ok(())
}

#[tauri::command]
pub async fn cards_list(state: State<'_, AppState>) -> CmdResult<Vec<CardMeta>> {
    state.with_vault(|v| Ok(records::list_cards(v.data())))
}

#[tauri::command]
pub async fn cards_add(state: State<'_, AppState>, input: CardInput) -> CmdResult<String> {
    Ok(state.edit(|d| records::add_card(d, input))?.0)
}

#[tauri::command]
pub async fn cards_remove(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.edit(|d| {
        records::remove_card(d, &id);
        Ok(())
    })?;
    Ok(())
}

/// Copy a card number; it leaves the clipboard like a password does.
#[tauri::command]
pub async fn cards_copy(state: State<'_, AppState>, id: String) -> CmdResult<u32> {
    let number = state.with_vault(|v| Ok(Zeroizing::new(records::card(v.data(), &id)?.number.clone())))?;
    state.copied.copy(&number, crate::passwords::clipboard_setting(&state)?)
}

/// Fill the open page's payment form (secure pages only).
#[tauri::command]
pub async fn cards_fill(app: AppHandle, state: State<'_, AppState>, pane: String, id: String) -> CmdResult<()> {
    let wv = panes::webview(&app, &pane).ok_or_else(|| CmdError::new("not_found", "the page is not open"))?;
    let script = state.with_vault(|v| {
        let c = records::card(v.data(), &id)?;
        Ok(Zeroizing::new(page_scripts::card_fill(&c.holder, &c.number, c.exp_month, c.exp_year)))
    })?;
    let answer: String = serde_json::from_str(&tools::evaluate(&wv, script.to_string())?).unwrap_or_default();
    match answer.as_str() {
        "ok" => Ok(()),
        "insecure" => Err(CmdError::new("insecure_page", "cards are filled on secure pages only")),
        _ => Err(CmdError::new("no_form", "no payment form on this page")),
    }
}

#[tauri::command]
pub async fn snooze_tab(state: State<'_, AppState>, url: String, title: String, wake_ms: u64) -> CmdResult<VaultView> {
    Ok(state.edit(|d| records::snooze(d, &url, &title, wake_ms, now_ms()))?.1)
}

#[derive(Serialize)]
pub struct Woken {
    tabs: Vec<SnoozedTab>,
    view: VaultView,
}

/// Hand back the tabs whose time has come.
#[tauri::command]
pub async fn snooze_wake_due(state: State<'_, AppState>) -> CmdResult<Woken> {
    let (tabs, view) = state.edit(|d| Ok(records::wake_due(d, now_ms())))?;
    Ok(Woken { tabs, view })
}

#[tauri::command]
pub async fn snooze_remove(state: State<'_, AppState>, id: String) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            records::remove_snoozed(d, &id);
            Ok(())
        })?
        .1)
}

// ───────────────────────────── project boards ─────────────────────────────

/// Boards stay out of the vault view: they are read when the canvas is opened.
#[tauri::command]
pub async fn boards_list(state: State<'_, AppState>) -> CmdResult<Vec<Board>> {
    state.with_vault(|v| Ok(v.data().boards.clone()))
}

#[tauri::command]
pub async fn board_save(state: State<'_, AppState>, board: Board) -> CmdResult<()> {
    let id = board.id.clone();
    state.edit(|d| boards::save(d, board, now_ms()))?;
    crate::mesh::board_saved(&state, &id);
    Ok(())
}

#[tauri::command]
pub async fn board_remove(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.edit(|d| {
        boards::remove(d, &id);
        Ok(())
    })?;
    Ok(())
}

// ───────────────────────────── workflows ─────────────────────────────

#[tauri::command]
pub async fn workflows_list(state: State<'_, AppState>) -> CmdResult<Vec<Workflow>> {
    state.with_vault(|v| Ok(v.data().workflows.clone()))
}

#[tauri::command]
pub async fn workflow_save(state: State<'_, AppState>, flow: Workflow) -> CmdResult<()> {
    state.edit(|d| workflows::save(d, flow))?;
    Ok(())
}

#[tauri::command]
pub async fn workflow_remove(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.edit(|d| {
        workflows::remove(d, &id);
        Ok(())
    })?;
    Ok(())
}
