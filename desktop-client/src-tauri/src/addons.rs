//! The built-in add-ons in the shell. Every command that acts for one asks first
//! whether it is switched on.

use crate::{now_ms, panes, tools, AppState, CmdError, CmdResult, VaultView};
use core_vault::addons::{self, Addons, Flashcard, Holding, Source, Tunnel};
use core_vault::{automation, protect};
use std::time::{Duration, Instant};

mod online;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn addons_get(state: State<'_, AppState>) -> CmdResult<Addons> {
    // Package code stays in the shell.
    state.with_vault(|v| Ok(Addons { packages: Vec::new(), ..v.data().addons.clone() }))
}

/// One small file from the internet (also what the store asks with).
pub(crate) fn get(url: &str, https_only: bool) -> Option<String> {
    online::get(url, https_only, false)
}

#[tauri::command]
pub async fn addons_set(app: AppHandle, state: State<'_, AppState>, id: String, on: bool) -> CmdResult<Addons> {
    state.edit(|d| addons::set_on(d, &id, on))?;
    if id == "focus" && !on {
        state.panes.guards.set_focus(None);
    }
    if id == "tunnel" {
        remake_tunnelled(&app, &state)?;
    }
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
pub async fn addon_holdings_set(state: State<'_, AppState>, holdings: Vec<Holding>, strip: bool) -> CmdResult<Addons> {
    state.edit(|d| {
        addons::require(d, "market")?;
        addons::set_holdings(d, holdings)?;
        d.addons.strip = strip;
        Ok(())
    })?;
    addons_get(state).await
}

#[tauri::command]
pub async fn addon_market(state: State<'_, AppState>) -> CmdResult<online::Market> {
    let holdings = state.with_vault(|v| {
        addons::require(v.data(), "market")?;
        Ok(v.data().addons.holdings.clone())
    })?;
    tauri::async_runtime::spawn_blocking(move || online::market(&holdings)).await.map_err(CmdError::internal)?
}

#[tauri::command]
pub async fn addon_leaks(state: State<'_, AppState>) -> CmdResult<online::Leaks> {
    // Only hashes leave the vault, and of them only five characters leave the device.
    let queries = state.with_vault(|v| {
        addons::require(v.data(), "leaks")?;
        Ok(addons::leak_queries(v.data()))
    })?;
    tauri::async_runtime::spawn_blocking(move || online::leaks(addons::RANGE_URL, true, queries)).await.map_err(CmdError::internal)?
}

/// Pages that were using a tunnel are made again, to use what it is now.
fn remake_tunnelled(app: &AppHandle, state: &AppState) -> CmdResult<()> {
    panes::reset(app, state, Some(state.panes.tunnelled_pages()))
}

#[tauri::command]
pub async fn addon_tunnels_set(app: AppHandle, state: State<'_, AppState>, tunnels: Vec<Tunnel>) -> CmdResult<Addons> {
    state.edit(|d| {
        addons::require(d, "tunnel")?;
        addons::set_tunnels(d, tunnels)
    })?;
    remake_tunnelled(&app, &state)?;
    addons_get(state).await
}

#[tauri::command]
pub async fn addon_tunnel_space(state: State<'_, AppState>, space: String, tunnel: String) -> CmdResult<VaultView> {
    // Ending a routing must work even with the add-on switched off.
    Ok(state
        .edit(|d| {
            if !tunnel.is_empty() {
                addons::require(d, "tunnel")?;
            }
            addons::set_space_tunnel(d, &space, &tunnel)
        })?
        .1)
}

#[tauri::command]
pub async fn addon_feed_read(state: State<'_, AppState>, urls: Vec<String>) -> CmdResult<Addons> {
    state.edit(|d| {
        addons::require(d, "feeds")?;
        addons::mark_read(d, urls);
        Ok(())
    })?;
    addons_get(state).await
}

#[tauri::command]
pub async fn addon_focus_sites(state: State<'_, AppState>, sites: Vec<String>) -> CmdResult<Addons> {
    state.edit(|d| {
        addons::require(d, "focus")?;
        addons::set_blocked(d, &sites);
        Ok(())
    })?;
    addons_get(state).await
}

#[derive(serde::Serialize)]
pub struct FocusStart {
    until_ms: u64,
    /// For each address asked about: is it closed now?
    closed: Vec<bool>,
}

/// Start (or restart) a session of `minutes`; `open` are the addresses on screen now.
#[tauri::command]
pub async fn addon_focus_start(state: State<'_, AppState>, minutes: u32, open: Vec<String>) -> CmdResult<FocusStart> {
    let sites = state.with_vault(|v| {
        addons::require(v.data(), "focus")?;
        Ok(v.data().addons.blocked.clone())
    })?;
    let minutes = u64::from(minutes.clamp(1, 180));
    let now = Instant::now();
    let until_ms = now_ms() + minutes * 60_000;
    state.panes.guards.set_focus(Some((now + Duration::from_secs(minutes * 60), sites)));
    Ok(FocusStart { until_ms, closed: open.iter().map(|url| state.panes.guards.closed_by_focus(url, now)).collect() })
}

#[tauri::command]
pub fn addon_focus_stop(state: State<'_, AppState>) {
    state.panes.guards.set_focus(None);
}

#[derive(serde::Serialize)]
pub struct PriceLook {
    verdict: addons::Verdict,
    tracked: addons::Tracked,
}

/// Note what the product page of tab `tab` asks today; `None` when it is no product page.
#[tauri::command]
pub async fn addon_price_look(app: AppHandle, state: State<'_, AppState>, tab: String) -> CmdResult<Option<PriceLook>> {
    // A price history is a history.
    if !state.with_vault(|v| Ok(v.data().settings.save_history))? {
        return Ok(None);
    }
    let page = addon_read(app, state.clone(), tab, "prices".into()).await?;
    let text = |key: &str| page[key].as_str().unwrap_or_default().to_string();
    let Some(price) = automation::price(&text("price")) else { return Ok(None) };
    let claimed = automation::price(&text("claimed")).unwrap_or(0.0);
    let url = protect::clean_url(&text("url")).unwrap_or_else(|| text("url"));
    let day = (now_ms() / 86_400_000) as u32;
    let (tracked, _) = state.edit(|d| Ok(addons::observe(d, &url, &text("title"), &text("currency"), price, claimed, day)))?;
    Ok(tracked.map(|tracked| PriceLook { verdict: addons::judge(&tracked), tracked }))
}

#[tauri::command]
pub async fn addon_price_remove(state: State<'_, AppState>, url: String) -> CmdResult<Addons> {
    state.edit(|d| {
        addons::forget(d, &url);
        Ok(())
    })?;
    addons_get(state).await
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
