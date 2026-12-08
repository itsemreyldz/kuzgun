//! A sign-up form filled with an alias of the user's address and a new strong
//! password, both kept in the vault. Only when the user asks.

use crate::passwords::page_origin;
use crate::{now_ms, tools, AppState, CmdError, CmdResult, VaultView};
use core_vault::passwords::{self, CredentialInput, GeneratorOptions};
use core_vault::{page_scripts, privacy};
use serde::Serialize;
use tauri::{AppHandle, State};
use zeroize::Zeroizing;

#[derive(Serialize)]
pub struct AliasFilled {
    address: String,
    /// Mail sent to the address reaches the user.
    deliverable: bool,
    /// The form had a password box; otherwise the password waits in the vault.
    with_password: bool,
}

#[tauri::command]
pub async fn alias_address_set(state: State<'_, AppState>, address: String) -> CmdResult<VaultView> {
    let (_, out) = state.edit(|d| privacy::set_alias_address(d, &address))?;
    Ok(out)
}

fn answer(wv: &tauri::Webview, script: &str) -> CmdResult<serde_json::Value> {
    let json = tools::evaluate(wv, script.to_string())?;
    match serde_json::from_str(&json).unwrap_or_default() {
        serde_json::Value::String(s) if s == "origin" => Err(CmdError::new("origin_mismatch", "the page changed")),
        serde_json::Value::String(s) if s == "no_form" => Err(CmdError::new("no_form", "no sign-up form on this page")),
        other => Ok(other),
    }
}

#[tauri::command]
pub async fn alias_fill(app: AppHandle, state: State<'_, AppState>, pane: String) -> CmdResult<AliasFilled> {
    let (wv, origin) = page_origin(&app, &pane)?;
    // Look first: nothing is made or saved for a page without a form.
    let limit = answer(&wv, &page_scripts::signup_fill(&origin, "", ""))?.as_u64().ok_or_else(|| CmdError::new("no_form", "no sign-up form on this page"))?;
    let site = privacy::site_key(&origin).ok_or_else(|| CmdError::new("not_found", "not a web page"))?;
    let tag = privacy::random_tag()?;
    let own = state.with_vault(|v| Ok(v.data().alias_address.clone()))?;
    let mine = privacy::alias(&own, &site, &tag);
    let deliverable = mine.is_some();
    let address = mine.unwrap_or_else(|| format!("kz-{tag}@kuzgun.invalid"));
    let length = if limit == 0 { 20 } else { usize::try_from(limit).unwrap_or(20).clamp(8, 20) };
    let password = passwords::generate(&GeneratorOptions {
        length,
        lowercase: true,
        uppercase: true,
        digits: true,
        symbols: true,
        exclude_ambiguous: true,
    })?;
    // Saved before it is typed, so a password that reaches a site is never lost.
    let input = CredentialInput {
        title: site,
        url: origin.clone(),
        username: address.clone(),
        password: password.to_string(),
        totp_secret: None,
        notes: String::new(),
    };
    let (id, _) = state.edit(|d| passwords::add(d, input, now_ms()))?;
    let script = Zeroizing::new(page_scripts::signup_fill(&origin, &address, &password));
    match answer(&wv, &script) {
        Ok(done) => Ok(AliasFilled { address, deliverable, with_password: done == "ok" }),
        Err(e) => {
            // The page moved on before anything was typed.
            let _ = state.edit(|d| Ok(passwords::remove(d, &id, now_ms())));
            Err(e)
        }
    }
}
