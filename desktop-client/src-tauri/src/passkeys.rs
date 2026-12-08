//! Passkeys kept in the vault, offered to a site only when the user asks.
//!
//! While armed, one tab gets a virtual authenticator (DevTools `WebAuthn`) that
//! holds this site's keys and nothing else. It is taken away after one use, when
//! the tab leaves the origin, when the vault locks, or after two minutes. At all
//! other times pages use the system's own authenticators, untouched.

use crate::passwords::page_origin;
use crate::{now_ms, panes, tools, AppState, CmdError, CmdResult};
use core_vault::passwords::origin_of;
use core_vault::privacy::{self, Passkey, PasskeyMeta};
use parking_lot::Mutex;
use serde::Serialize;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use zeroize::Zeroizing;

const WAIT: Duration = Duration::from_secs(120);
/// The engine reports a new or used key before the page has its answer.
const SETTLE: Duration = Duration::from_millis(1500);
const EVENTS: [(&str, &str); 2] = [("WebAuthn.credentialAdded", "added"), ("WebAuthn.credentialAsserted", "used")];
const EVT_PASSKEY: &str = "kuzgun://passkey";

struct Armed {
    turn: u32,
    pane: String,
    origin: String,
    authenticator: String,
}

static ARMED: Mutex<Option<Armed>> = Mutex::new(None);
static TURNS: AtomicU32 = AtomicU32::new(0);

#[derive(Clone, Serialize)]
struct Told {
    /// `added`, `used`, `expired` or `left`.
    state: &'static str,
    site: String,
}

fn tell(app: &AppHandle, state: &'static str, site: &str) {
    let _ = app.emit_to("main", EVT_PASSKEY, Told { state, site: site.to_string() });
}

/// Take the authenticator away (blocks; not for the main thread).
fn take_away(app: &AppHandle, armed: Armed) {
    if let Some(wv) = panes::webview(app, &armed.pane) {
        let params = serde_json::json!({ "authenticatorId": armed.authenticator });
        let _ = tools::devtools(&wv, "WebAuthn.removeVirtualAuthenticator", params.to_string());
        let _ = tools::devtools(&wv, "WebAuthn.disable", "{}".into());
    }
}

/// Disarm whatever is armed; safe to call from the main thread.
pub fn disarm(app: &AppHandle) {
    if let Some(armed) = ARMED.lock().take() {
        let app = app.clone();
        std::thread::spawn(move || take_away(&app, armed));
    }
}

/// Disarm turn `turn` (if it is still the armed one) after `delay`.
fn disarm_later(app: &AppHandle, turn: u32, delay: Duration, say: Option<&'static str>) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(delay);
        let armed = ARMED.lock().take_if(|a| a.turn == turn);
        if let Some(armed) = armed {
            if let Some(say) = say {
                tell(&app, say, &armed.origin);
            }
            take_away(&app, armed);
        }
    });
}

/// The tab is going to `url`: anywhere else than where it was armed ends it.
pub fn moved(app: &AppHandle, pane: &str, url: &str) {
    let left = ARMED.lock().take_if(|a| a.pane == pane && origin_of(url).as_deref() != Some(a.origin.as_str()));
    if let Some(armed) = left {
        tell(app, "left", &armed.origin);
        let app = app.clone();
        std::thread::spawn(move || take_away(&app, armed));
    }
}

/// The tab's page is gone, and the authenticator with it.
pub fn closed(app: &AppHandle, pane: &str) {
    if let Some(armed) = ARMED.lock().take_if(|a| a.pane == pane) {
        tell(app, "left", &armed.origin);
    }
}

/// The engine made or used a key on the armed tab.
fn heard(app: &AppHandle, turn: u32, what: &'static str, json: Zeroizing<String>) {
    let Some(pane) = ARMED.lock().as_ref().filter(|a| a.turn == turn).map(|a| a.pane.clone()) else { return };
    let Some(key) = serde_json::from_str::<serde_json::Value>(&json).ok().and_then(|v| Passkey::from_engine(v.get("credential")?)) else { return };
    let url = panes::webview(app, &pane).and_then(|wv| wv.url().ok()).map(|u| u.to_string()).unwrap_or_default();
    // A frame of another site may have asked; its key is not kept.
    if !privacy::fits(&url, &key.rp_id) {
        return;
    }
    let site = key.rp_id.clone();
    let state = app.state::<AppState>();
    if state.edit(|d| Ok(privacy::keep_passkeys(d, vec![key], now_ms()))).is_ok() {
        tell(app, what, &site);
        disarm_later(app, turn, SETTLE, None);
    }
}

#[cfg(windows)]
fn listen(app: &AppHandle, wv: &tauri::Webview, turn: u32) -> CmdResult<()> {
    let app = app.clone();
    wv.with_webview(move |platform| {
        for (event, what) in EVENTS {
            let app = app.clone();
            crate::webview2::on_devtools_event(&platform, event, move |json| {
                let (app, json) = (app.clone(), Zeroizing::new(json));
                // Saving writes the vault and disarming waits for the engine: not on its own thread.
                std::thread::spawn(move || heard(&app, turn, what, json));
            });
        }
    })
    .map_err(CmdError::internal)
}

#[cfg(not(windows))]
fn listen(_: &AppHandle, _: &tauri::Webview, _: u32) -> CmdResult<()> {
    Err(CmdError::new("unsupported", "passkeys need the Windows engine"))
}

fn authenticator(wv: &tauri::Webview, keys: &[serde_json::Value]) -> CmdResult<String> {
    tools::devtools(wv, "WebAuthn.enable", r#"{"enableUI":false}"#.into())?;
    // The vault was opened with the master password, which is the user's verification.
    let options = r#"{"options":{"protocol":"ctap2","ctap2Version":"ctap2_1","transport":"internal","hasResidentKey":true,"hasUserVerification":true,"isUserVerified":true,"automaticPresenceSimulation":true,"defaultBackupEligibility":true,"defaultBackupState":true}}"#;
    let reply: serde_json::Value = serde_json::from_str(&tools::devtools(wv, "WebAuthn.addVirtualAuthenticator", options.into())?).map_err(CmdError::internal)?;
    let id = reply["authenticatorId"].as_str().ok_or_else(|| CmdError::new("engine", "no authenticator"))?.to_string();
    for key in keys {
        let params = Zeroizing::new(serde_json::json!({ "authenticatorId": id, "credential": key }).to_string());
        tools::devtools(wv, "WebAuthn.addCredential", params.to_string())?;
    }
    Ok(id)
}

#[derive(Serialize)]
pub struct Offered {
    /// Saved keys of this site now within its reach (0: it can only make a new one).
    keys: usize,
}

#[tauri::command]
pub async fn passkey_arm(app: AppHandle, state: State<'_, AppState>, pane: String) -> CmdResult<Offered> {
    let previous = ARMED.lock().take();
    if let Some(armed) = previous {
        take_away(&app, armed);
    }
    let (wv, origin) = page_origin(&app, &pane)?;
    if !privacy::secure_for_passkeys(&origin) {
        return Err(CmdError::new("insecure_page", "passkeys need an https page of a named site"));
    }
    let keys: Vec<serde_json::Value> =
        state.with_vault(|v| Ok(privacy::passkeys_for(&v.data().passkeys, &origin).into_iter().map(Passkey::to_engine).collect()))?;
    let turn = TURNS.fetch_add(1, Ordering::SeqCst) + 1;
    // Before the authenticator exists, so nothing it does goes unheard.
    listen(&app, &wv, turn)?;
    let authenticator = authenticator(&wv, &keys).inspect_err(|_| {
        let _ = tools::devtools(&wv, "WebAuthn.disable", "{}".into());
    })?;
    *ARMED.lock() = Some(Armed { turn, pane, origin, authenticator });
    disarm_later(&app, turn, WAIT, Some("expired"));
    Ok(Offered { keys: keys.len() })
}

#[tauri::command]
pub fn passkey_disarm(app: AppHandle) {
    disarm(&app);
}

#[tauri::command]
pub async fn passkeys_list(state: State<'_, AppState>) -> CmdResult<Vec<PasskeyMeta>> {
    state.with_vault(|v| Ok(privacy::list_passkeys(v.data())))
}

#[tauri::command]
pub async fn passkeys_remove(state: State<'_, AppState>, credential_id: String) -> CmdResult<()> {
    state.edit(|d| Ok(privacy::remove_passkey(d, &credential_id)))?;
    Ok(())
}
