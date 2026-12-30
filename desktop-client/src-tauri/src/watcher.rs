//! "Değişince haber ver": a value on a page is fetched now and then. A thread
//! exists only while the vault is open and something is watched; it sleeps until
//! the next check is due.

use crate::{local_ai, now_ms, panes, pagetools, AppState, CmdError, CmdResult};
use core_vault::{
    ai,
    automation::{self, Change, Macro, Watcher, WatcherInput},
};
use parking_lot::Mutex;
use scraper::{Html, Selector};
use serde::Serialize;
use std::{
    io::{Read, Write},
    sync::mpsc,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State, Url};
use tauri_plugin_notification::NotificationExt;

const EVT_WATCH: &str = "kuzgun://watch";
const MAX_PAGE_BYTES: u64 = 4 * 1024 * 1024;
const HOPS: usize = 5;
const LOG_FILE: &str = "watch-events.jsonl";
const MAX_LOG_BYTES: u64 = 1024 * 1024;

/// Dropping the sender ends the waiting thread.
#[derive(Default)]
pub struct WatchState(Mutex<Option<mpsc::Sender<()>>>);

impl WatchState {
    pub fn waiting(&self) -> bool {
        self.0.lock().is_some()
    }

    pub fn stop(&self) {
        *self.0.lock() = None;
    }
}

/// Start, restart or stop the waiting thread to match the open vault.
pub fn refresh(app: &AppHandle, state: &AppState) {
    state.watch.stop();
    if state.with_vault(|v| Ok(automation::next_due_ms(v.data()))).ok().flatten().is_none() {
        return;
    }
    let (stop, stopped) = mpsc::channel::<()>();
    *state.watch.0.lock() = Some(stop);
    let app = app.clone();
    std::thread::spawn(move || loop {
        let state = app.state::<AppState>();
        let Ok(Some(due)) = state.with_vault(|v| Ok(automation::next_due_ms(v.data()))) else { break };
        let wait = Duration::from_millis(due.saturating_sub(now_ms()).max(1000));
        if stopped.recv_timeout(wait) != Err(mpsc::RecvTimeoutError::Timeout) {
            break;
        }
        // Not while a game runs or memory is short; look again in a minute.
        if state.pulse.active() || crate::governor::strained() {
            if stopped.recv_timeout(Duration::from_secs(60)) != Err(mpsc::RecvTimeoutError::Timeout) {
                break;
            }
            continue;
        }
        let now = now_ms();
        let Ok(ready) = state.with_vault(|v| {
            Ok(v.data().watchers.iter().filter(|w| w.checked_ms + u64::from(w.every_min) * 60_000 <= now).cloned().collect::<Vec<_>>())
        }) else {
            break;
        };
        for watcher in ready {
            check(&app, &state, &watcher);
        }
    });
}

/// The same rule as link previews: a redirect must not lead into the local network.
pub(crate) fn fetch(state: &AppState, address: &str) -> Option<String> {
    fetch_bytes(state, address, MAX_PAGE_BYTES).map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
}

/// No cookies are sent; the shield applies; at most `limit` bytes are read.
pub(crate) fn fetch_bytes(state: &AppState, address: &str, limit: u64) -> Option<Vec<u8>> {
    let page = Url::parse(address).ok()?;
    let mut target = page.clone();
    let config = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(15))).max_redirects(0).build();
    let agent = ureq::Agent::new_with_config(config);
    for _ in 0..HOPS {
        let allowed = target.origin() == page.origin() || (matches!(target.scheme(), "http" | "https") && !ai::is_local(&target));
        if !allowed || pagetools::blocked(&state.shield, &target) {
            return None;
        }
        let mut response = agent.get(target.as_str()).header("user-agent", "Mozilla/5.0 (compatible; KUZGUN)").call().ok()?;
        if response.status().is_redirection() {
            let to = response.headers().get("location")?.to_str().ok()?.to_string();
            target = target.join(&to).ok()?;
            continue;
        }
        let mut bytes = Vec::new();
        response.body_mut().as_reader().take(limit).read_to_end(&mut bytes).ok()?;
        return Some(bytes);
    }
    None
}

/// The text of the first element the selector finds.
fn value_in(html: &str, selector: &str) -> Option<String> {
    let selector = Selector::parse(selector).ok()?;
    let document = Html::parse_document(html);
    let element = document.select(&selector).next()?;
    let text = automation::tidy(&element.text().collect::<String>());
    // `<meta itemprop="price" content="…">` and friends carry it in an attribute.
    let value = if text.is_empty() { automation::tidy(element.value().attr("content").unwrap_or_default()) } else { text };
    (!value.is_empty()).then_some(value)
}

fn tell(app: &AppHandle, state: &AppState, watcher: &Watcher, change: &Change) {
    // In quiet hours the change is only listed inside KUZGUN.
    if !state.quiet_notices.load(std::sync::atomic::Ordering::Relaxed) {
        // Windows keeps notices and may show them on its own lock screen: what changed is told inside.
        let _ = app.notification().builder().title(core_vault::lang::DISPLAY_NAME).body(core_vault::lang::tr("İzlediğiniz bir sayfa değişti")).show();
    }
    let _ = app.emit_to(panes::MAIN_LABEL, EVT_WATCH, change);

    // A line per change, for the user's own tools to read.
    let log = state.data_dir.join(LOG_FILE);
    let fresh = log.metadata().map_or(true, |m| m.len() > MAX_LOG_BYTES);
    let line = serde_json::json!({ "time_ms": now_ms(), "label": change.label, "url": change.url, "before": change.before, "after": change.after });
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).write(true).append(!fresh).truncate(fresh).open(&log) {
        let _ = writeln!(file, "{line}");
    }
    if !watcher.webhook.is_empty() {
        local_ai::post_json(&watcher.webhook, &line);
    }
}

/// Fetch one watched page and record what it shows. Answers whether it could be read.
fn check(app: &AppHandle, state: &AppState, watcher: &Watcher) -> bool {
    let seen = fetch(state, &watcher.url).and_then(|html| value_in(&html, &watcher.selector));
    let now = now_ms();
    let change = state
        .edit(|d| Ok(d.watchers.iter_mut().find(|w| w.id == watcher.id).and_then(|w| automation::observe(w, seen.as_deref().unwrap_or(""), now))))
        .ok()
        .and_then(|(change, _)| change);
    if let Some(change) = &change {
        tell(app, state, watcher, change);
    }
    seen.is_some()
}

// ───────────────────────────── commands ─────────────────────────────

#[derive(Serialize)]
pub struct Target {
    url: String,
    title: String,
    selector: String,
    value: String,
}

/// What the user selected on the page, and whether it can be watched at all.
#[tauri::command]
pub async fn watch_target(app: AppHandle, state: State<'_, AppState>, pane: String) -> CmdResult<Target> {
    state.with_vault(|_| Ok(()))?;
    // A watch is fetched by KUZGUN later, past any tunnel.
    state.panes.refuse_tunnelled(&pane)?;
    // Nothing of a private tab is written down, so none is looked at later.
    if !state.panes.allows_direct_dns(&pane) {
        return Err(CmdError::new("private_page", "a private page is not watched"));
    }
    let wv = panes::webview(&app, &pane).ok_or_else(|| CmdError::new("not_found", "the page is not open"))?;
    let url = wv.url().map_err(CmdError::internal)?.to_string();
    let title = wv.url().ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default();
    let found = pagetools::call(&wv, "watchTarget", &[])?;
    let selector = found["selector"].as_str().ok_or_else(|| CmdError::new("nothing_selected", "select the value first"))?.to_string();
    // Only offer it if a plain fetch sees the same element.
    let value = fetch(&state, &url)
        .and_then(|html| value_in(&html, &selector))
        .ok_or_else(|| CmdError::new("not_watchable", "the value is not in the page as served"))?;
    Ok(Target { url, title, selector, value })
}

#[tauri::command]
pub async fn watchers_list(state: State<'_, AppState>) -> CmdResult<Vec<Watcher>> {
    state.with_vault(|v| Ok(v.data().watchers.clone()))
}

#[tauri::command]
pub async fn watchers_add(app: AppHandle, state: State<'_, AppState>, input: WatcherInput) -> CmdResult<()> {
    state.edit(|d| automation::add_watcher(d, input, now_ms()))?;
    refresh(&app, &state);
    Ok(())
}

#[tauri::command]
pub async fn watchers_remove(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.edit(|d| {
        automation::remove_watcher(d, &id);
        Ok(())
    })?;
    refresh(&app, &state);
    Ok(())
}

/// "Şimdi denetle".
#[tauri::command]
pub async fn watchers_check(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Vec<Watcher>> {
    let watcher = state
        .with_vault(|v| Ok(v.data().watchers.iter().find(|w| w.id == id).cloned()))?
        .ok_or_else(|| CmdError::new("not_found", "no longer watched"))?;
    if !check(&app, &state, &watcher) {
        return Err(CmdError::new("network", "the page could not be read"));
    }
    state.with_vault(|v| Ok(v.data().watchers.clone()))
}

#[tauri::command]
pub async fn macro_save(state: State<'_, AppState>, value: Macro) -> CmdResult<crate::VaultView> {
    Ok(state.edit(|d| automation::save_macro(d, value))?.1)
}

#[tauri::command]
pub async fn macro_remove(state: State<'_, AppState>, name: String) -> CmdResult<crate::VaultView> {
    Ok(state
        .edit(|d| {
            automation::remove_macro(d, &name);
            Ok(())
        })?
        .1)
}

/// Put the window where a macro wants it: one screen, or across all of them.
#[tauri::command]
pub fn window_place(app: AppHandle, screen: String) -> CmdResult<()> {
    if screen.is_empty() {
        return Ok(());
    }
    let window = app.get_window(panes::MAIN_LABEL).ok_or_else(|| CmdError::internal("main window missing"))?;
    let screens = window.available_monitors().map_err(CmdError::internal)?;
    let areas: Vec<_> = screens.iter().map(|m| *m.work_area()).collect();
    let chosen: Vec<_> = if screen == "all" {
        areas.clone()
    } else {
        screen.parse::<usize>().ok().and_then(|i| areas.get(i).copied()).into_iter().collect()
    };
    let (Some(left), Some(top)) = (chosen.iter().map(|a| a.position.x).min(), chosen.iter().map(|a| a.position.y).min()) else {
        return Err(CmdError::new("not_found", "that screen is not connected"));
    };
    let right = chosen.iter().map(|a| a.position.x + a.size.width as i32).max().unwrap_or(left);
    let bottom = chosen.iter().map(|a| a.position.y + a.size.height as i32).max().unwrap_or(top);
    window.unmaximize().map_err(CmdError::internal)?;
    window.set_position(tauri::PhysicalPosition::new(left, top)).map_err(CmdError::internal)?;
    if screen == "all" && areas.len() > 1 {
        window
            .set_size(tauri::PhysicalSize::new((right - left) as u32, (bottom - top) as u32))
            .map_err(CmdError::internal)?;
    } else {
        window.maximize().map_err(CmdError::internal)?;
    }
    Ok(())
}

/// How many screens a macro can choose from.
#[tauri::command]
pub fn window_screens(app: AppHandle) -> usize {
    app.get_window(panes::MAIN_LABEL).and_then(|w| w.available_monitors().ok()).map_or(1, |m| m.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_watched_element_from_served_html() {
        let html = r#"<html><body><div id="urun"><span class="fiyat">1.299,90
            TL</span></div><meta itemprop="price" content="1299.90"></body></html>"#;
        assert_eq!(value_in(html, "#urun > span.fiyat").as_deref(), Some("1.299,90 TL"));
        assert_eq!(value_in(html, "meta[itemprop=price]").as_deref(), Some("1299.90"));
        assert_eq!(value_in(html, "#yok"), None);
        assert_eq!(value_in(html, ":::"), None);
    }
}
