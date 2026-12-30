//! Native page panes: every tab's website lives in its own Tauri child
//! webview inside the main window, positioned over the UI's content area.
//!
//! Why not an `<iframe>`: sites such as YouTube or Google send
//! `X-Frame-Options` / `frame-ancestors` and refuse to be framed. A child
//! webview is a top-level browsing context, so nothing is refused.
//!
//! The UI describes the *desired* state (which tabs exist, their URLs and
//! where the visible ones go) and calls [`sync`]; [`plan`] diffs that against
//! what exists. The diffing is pure and unit-tested; only [`execute`] touches
//! Tauri.
//!
//! Security model
//! * Page webviews carry no capability, and Tauri denies IPC from non-local
//!   origins, so a site cannot reach vault commands.
//! * [`decide_navigation`] additionally refuses every navigation to the app's
//!   own origin (`tauri.localhost`, the dev server, …) so a page can never
//!   turn itself into a "local" origin, and applies the shield to documents.
//! * Pages talk to the shell by asking for a new window at a private address
//!   with a per-pane secret (`kuzgun-cmd://<token>/…`), which never opens; no
//!   IPC is exposed to them.
//! * On Windows a pane is born empty, gets its engine hooks (request blocking,
//!   downloads, popups — see `webview2.rs`) and only then loads its URL.

use crate::containers;
use crate::{
    guards::{Guards, Place, Verdict},
    pagetools::{self, FormText},
    shortcuts::Shortcut,
    AppState, CmdError, CmdResult,
};
use core_vault::{
    identity::HardwareProfile,
    page_scripts::{self, PageScriptConfig, ToolsConfig},
    protect,
    shield::{Request, ResourceType},
    Shield,
};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::Instant,
};
use tauri::{
    webview::WebviewBuilder, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl,
};

#[cfg(windows)]
mod session;
mod leaving;
mod route;
mod sites;
mod rules;
use rules::*;
pub(crate) use rules::{is_app_origin, valid_id};
pub use rules::{PREVIEW, PaneRect, PaneSpec, PaneEvent, validate, PaneCommand, NavDecision, decide_navigation, Popup, popup_decision, take_middle, PaneEntry, Op, plan, commit};
mod create;
use create::*;

/// Event the UI listens to (sent to the main webview only).
pub const EVT_PANE: &str = "kuzgun://pane";
/// Private scheme pages use to message the shell (always cancelled).
pub const CMD_SCHEME: &str = "kuzgun-cmd";

pub(crate) const MAIN_LABEL: &str = "main";
#[cfg(windows)]
const CLEANER_LABEL: &str = "cleaner";
/// 24 tabs, four pinned apps, four cards, one preview and one small window.
const MAX_PANES: usize = 34;
const MAX_URL_LEN: usize = 2048;
const MAX_TITLE_CHARS: usize = 200;
const MAX_FP_BATCH: usize = 50;
const MAX_FP_QUERY: usize = 64 * 1024;
const DEV_PORT: u16 = 5173;
const APP_HOSTS: [&str; 3] = ["tauri.localhost", "ipc.localhost", "asset.localhost"];
const FALLBACK: PaneRect = PaneRect { x: 0.0, y: 0.0, w: 800.0, h: 600.0 };

// ───────────────────────────── wire types ─────────────────────────────

// ───────────────────────────── runtime ─────────────────────────────

/// Live panes plus the gate that serialises [`sync`] calls. The registry lock
/// is only ever held for short, Tauri-free critical sections (navigation
/// callbacks run on the main thread, which `sync` waits for).
#[derive(Default)]
pub struct Panes {
    pub(crate) entries: Arc<Mutex<HashMap<String, PaneEntry>>>,
    gate: Mutex<bool>, // decoy side of the last synchronized pane set
    last_rect: Mutex<Option<PaneRect>>,
    /// Tabs with forced dark mode; kept while a tab sleeps.
    dark: Mutex<HashSet<String>>,
    /// Tabs the user switched back to light while every page opens dark.
    light: Mutex<HashSet<String>>,
    /// Muted state and loudness (percent) per tab; kept while a tab sleeps.
    audio: Arc<Mutex<HashMap<String, AudioLevel>>>,
    pub guards: Arc<Guards>,
    /// Tabs whose page was last made with a tunnel; remembered after it closes.
    routed: Mutex<HashSet<String>>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AudioLevel {
    pub muted: bool,
    /// Percent of the page's own loudness: 0 to `MAX_VOLUME`, where more than 100 is the booster.
    pub volume: u16,
}

impl Default for AudioLevel {
    fn default() -> Self {
        Self { muted: false, volume: 100 }
    }
}

/// The loudest a tab can be made: three times what the page asks for.
pub const MAX_VOLUME: u16 = 300;

/// The fixed call that applies a loudness; only a number is spliced in.
fn volume_script(percent: u16) -> String {
    format!("window.__kzVolume && window.__kzVolume({})", f64::from(percent.min(MAX_VOLUME)) / 100.0)
}

impl Panes {
    /// Remember how loud tab `id` should be.
    fn set_audio(&self, id: &str, level: AudioLevel) -> CmdResult<()> {
        if !valid_id(id) || level.volume > MAX_VOLUME {
            return Err(CmdError::new("invalid_input", "invalid pane id or volume"));
        }
        let mut audio = self.audio.lock();
        if level == AudioLevel::default() {
            audio.remove(id);
        } else {
            audio.insert(id.to_string(), level);
        }
        Ok(())
    }

    /// Whether KUZGUN must not fetch anything itself on behalf of tab `id`.
    pub fn tunnelled(&self, id: &str) -> bool {
        self.routed.lock().contains(id)
    }

    pub fn allows_direct_dns(&self, id: &str) -> bool {
        // A new tab has no native controller until the first navigation.
        !id.is_empty() && self.entries.lock().get(id).is_none_or(|e| !e.private && e.tunnel.is_empty())
    }

    /// Refuse an action that would go around a tab's tunnel.
    pub fn refuse_tunnelled(&self, id: &str) -> CmdResult<()> {
        if self.tunnelled(id) {
            return Err(CmdError::new("tunnelled", "not available for a tunnelled tab"));
        }
        Ok(())
    }

    /// Tabs with a live tunnelled page.
    pub fn tunnelled_pages(&self) -> Vec<String> {
        self.entries.lock().iter().filter(|(_, e)| !e.tunnel.is_empty()).map(|(id, _)| id.clone()).collect()
    }

    /// `(tab id, address)` of every live page.
    pub fn pages(&self) -> Vec<(String, String)> {
        self.entries.lock().iter().map(|(id, e)| (id.clone(), e.committed.clone())).collect()
    }

    pub fn set_dark(&self, id: &str, on: bool) -> CmdResult<()> {
        if !valid_id(id) {
            return Err(CmdError::new("invalid_input", "invalid pane id"));
        }
        let mut dark = self.dark.lock();
        let mut light = self.light.lock();
        if on {
            dark.insert(id.to_string());
            light.remove(id);
        } else {
            dark.remove(id);
            light.insert(id.to_string());
        }
        Ok(())
    }
}

/// Mute a tab and set its loudness, now and after it reloads.
pub fn set_audio(app: &AppHandle, state: &AppState, id: &str, muted: bool, volume: u16) -> CmdResult<()> {
    state.panes.set_audio(id, AudioLevel { muted, volume })?;
    if let Some(wv) = webview(app, id) {
        #[cfg(windows)]
        wv.with_webview(move |platform| crate::webview2::set_muted(&platform, muted)).map_err(CmdError::internal)?;
        // Ducking happens on its own: it must not count as the user touching the page.
        crate::tools::run_quietly(&wv, volume_script(volume));
    }
    Ok(())
}

/// The native webview of tab `id`, if it has one.
pub fn webview(app: &AppHandle, id: &str) -> Option<tauri::Webview> {
    app.get_webview(&label(id))
}

/// Engine options every page webview shares (WebView2 refuses a second set on
/// the same profile).
fn page_profile<R: tauri::Runtime>(builder: WebviewBuilder<R>, state: &AppState) -> WebviewBuilder<R> {
    let builder = builder.additional_browser_args(&state.browser_args).browser_extensions_enabled(state.extensions_on);
    if state.own_engine_folder() {
        builder.data_directory(state.data_dir.join("webview"))
    } else {
        builder
    }
}

/// An open page that is not private, if there is one.
pub fn public_page(app: &AppHandle, state: &AppState) -> Option<tauri::Webview> {
    let id = state.panes.entries.lock().iter().find(|(_, e)| !e.private && e.container.is_empty() && e.tunnel.is_empty()).map(|(id, _)| id.clone())?;
    webview(app, &id)
}

/// A hidden blank webview in the profile of `container`, to work on its data.
pub fn cleaner(app: &AppHandle, state: &AppState, container: &str, serial: u32) -> CmdResult<tauri::Webview> {
    let _serial = state.panes.gate.lock();
    let window = app.get_window(MAIN_LABEL).ok_or_else(|| CmdError::new("not_found", "no window"))?;
    let blank = Url::parse("about:blank").map_err(CmdError::internal)?;
    let label = format!("{CLEANER_LABEL}-{serial}");
    let mut builder = page_profile(WebviewBuilder::new(label, WebviewUrl::External(blank)), state);
    if let Some(folder) = containers::folder(&state.data_dir, container, "", state.decoy_session.load(std::sync::atomic::Ordering::SeqCst)) {
        builder = builder.data_directory(folder).browser_extensions_enabled(false);
    }
    let wv = window.add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0)).map_err(CmdError::internal)?;
    let _ = wv.hide();
    Ok(wv)
}

/// Pages live in another profile than the UI; clear it
/// through a short-lived webview that stays until the engine is done.
#[cfg(windows)]
fn clear_page_profile(app: &AppHandle) {
    let app = app.clone();
    // Creating a webview waits for the main thread, so not from here.
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let _serial = state.panes.gate.lock();
        let (Some(window), Ok(blank)) = (app.get_window(MAIN_LABEL), Url::parse("about:blank")) else { return };
        if app.get_webview(CLEANER_LABEL).is_some() {
            return;
        }
        let builder = page_profile(WebviewBuilder::new(CLEANER_LABEL, WebviewUrl::External(blank)), &state);
        let Ok(wv) = window.add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0)) else { return };
        let _ = wv.hide();
        let closing = wv.clone();
        let _ = wv.with_webview(move |platform| {
            crate::webview2::clear_profile(&platform, move || {
                std::thread::spawn(move || closing.close());
            })
        });
    });
}

/// Close the native webviews of `ids` (all if `None`) so the next sync builds them again.
pub fn reset(app: &AppHandle, state: &AppState, ids: Option<Vec<String>>) -> CmdResult<()> {
    let panes = &state.panes;
    let _serial = panes.gate.lock();
    let ids: Vec<String> = match ids {
        Some(ids) => ids,
        None => panes.entries.lock().keys().cloned().collect(),
    };
    for id in ids.iter().filter(|id| valid_id(id)) {
        if let Some(wv) = webview(app, id) {
            crate::holding::close(app, state, id, &wv).map_err(CmdError::internal)?;
        }
        panes.entries.lock().remove(id);
        crate::wall::forget(Some(id));
        crate::passkeys::closed(app, id);
    }
    Ok(())
}

pub(crate) use crate::holding::label;

#[cfg(feature = "e2e")]
pub fn announce_menu(app: &AppHandle, id: &str, action: &str, value: String) {
    emit(app, &PaneEvent::Menu { id: id.to_string(), action: action.to_string(), value });
}

pub fn announce_swap(app: &AppHandle, id: &str, address: &str, held: bool) {
    emit(app, &PaneEvent::Swapped { id: id.to_string(), address: address.to_string(), held });
}

pub(crate) fn emit(app: &AppHandle, ev: &PaneEvent) {
    let _ = app.emit_to(MAIN_LABEL, EVT_PANE, ev);
}

pub fn is_page_url(u: &str) -> bool {
    u.starts_with("http://") || u.starts_with("https://")
}

/// Hidden pages are asked to give memory back; shown ones get it again.
fn hint_memory(wv: &tauri::Webview, low: bool) {
    #[cfg(windows)]
    let _ = wv.with_webview(move |platform| crate::webview2::set_memory_low(&platform, low));
    #[cfg(not(windows))]
    let _ = (wv, low);
}

/// Tabs whose page is currently playing sound (they must not be put to sleep).
/// Freeze the page of a hidden tab; `false` if the engine would not (or there is none).
pub fn suspend(app: &AppHandle, id: &str) -> bool {
    let Some(wv) = webview(app, id) else { return false };
    #[cfg(windows)]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        wv.with_webview(move |platform| crate::webview2::try_suspend(&platform, tx)).is_ok()
            && rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        let _ = wv;
        false
    }
}

/// The page's icon as PNG bytes, if the engine has one.
pub fn favicon(app: &AppHandle, id: &str) -> Option<Vec<u8>> {
    let wv = webview(app, id)?;
    #[cfg(windows)]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        wv.with_webview(move |platform| crate::webview2::favicon(&platform, tx)).ok()?;
        rx.recv_timeout(std::time::Duration::from_secs(3)).ok()
    }
    #[cfg(not(windows))]
    {
        let _ = wv;
        None
    }
}

/// Memory the page of a tab uses, in bytes. Tabs of one site may share a process.
pub fn memory(app: &AppHandle, id: &str) -> Option<u64> {
    let pid = process(app, id)?;
    #[cfg(windows)]
    return crate::webview2::process_memory(pid);
    #[cfg(not(windows))]
    {
        let _ = pid;
        None
    }
}

/// The process that draws a tab's page.
pub fn process(app: &AppHandle, id: &str) -> Option<u32> {
    let wv = webview(app, id)?;
    #[cfg(windows)]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        wv.with_webview(move |platform| crate::webview2::page_process(&platform, tx)).ok()?;
        rx.recv_timeout(std::time::Duration::from_secs(3)).ok()
    }
    #[cfg(not(windows))]
    {
        let _ = wv;
        None
    }
}

pub fn audible(app: &AppHandle, state: &AppState) -> Vec<String> {
    let ids: Vec<String> = state.panes.entries.lock().keys().cloned().collect();
    ids.into_iter()
        .filter(|id| {
            let Some(wv) = app.get_webview(&label(id)) else { return false };
            #[cfg(windows)]
            {
                let (tx, rx) = std::sync::mpsc::channel();
                wv.with_webview(move |platform| {
                    let _ = tx.send(crate::webview2::is_playing_audio(&platform));
                })
                .is_ok()
                    && rx.recv_timeout(std::time::Duration::from_secs(1)).unwrap_or(false)
            }
            #[cfg(not(windows))]
            {
                let _ = wv;
                false
            }
        })
        .collect()
}

fn execute(app: &AppHandle, state: &AppState, op: &Op) -> Result<(), String> {
    let webview = |id: &str| app.get_webview(&label(id)).ok_or_else(|| format!("pane {id} missing"));
    match op {
        Op::Create { id, url, private, container, tunnel, rect, show } => create_pane(app, state, id, url, (*private, container, tunnel), *rect, *show),
        Op::Navigate { id, url } => {
            let u = Url::parse(url).map_err(|e| e.to_string())?;
            webview(id)?.navigate(u).map_err(|e| e.to_string())
        }
        Op::Place { id, rect } => {
            let wv = webview(id)?;
            let rect = crate::small::home_of(app, id).and_then(|(_, own)| own).unwrap_or(*rect);
            wv.set_position(LogicalPosition::new(rect.x, rect.y)).map_err(|e| e.to_string())?;
            wv.set_size(LogicalSize::new(rect.w, rect.h)).map_err(|e| e.to_string())
        }
        Op::Show { id } => {
            let wv = webview(id)?;
            hint_memory(&wv, false);
            wv.show().map_err(|e| e.to_string())
        }
        Op::Hide { id } => {
            let wv = webview(id)?;
            wv.hide().map_err(|e| e.to_string())?;
            hint_memory(&wv, true);
            Ok(())
        }
        Op::Close { id } => {
            if let Some(wv) = app.get_webview(&label(id)) {
                crate::holding::close(app, state, id, &wv).map_err(|e| e.to_string())?;
            }
            containers::discard(&state.data_dir, id);
            crate::wall::forget(Some(id));
            crate::passkeys::closed(app, id);
            leaving::forget(id);
            Ok(())
        }
    }
}

/// Never hold the registry lock across a native call. Only create/navigation
/// need to publish intent early: callbacks can run before the call returns.
fn apply_plan(
    entries: &Mutex<HashMap<String, PaneEntry>>,
    ops: &[Op],
    mut run: impl FnMut(&Op) -> Result<(), String>,
) -> Result<(), String> {
    let mut first_error = None;
    for op in ops {
        // Keep closing/hiding on lock, but never show or recreate a pane
        // after a prerequisite (in particular closing its old profile) failed.
        if first_error.is_some() && !matches!(op, Op::Close { .. } | Op::Hide { .. }) {
            continue;
        }
        let early = matches!(op, Op::Create { .. } | Op::Navigate { .. });
        let previous = if early {
            let mut live = entries.lock();
            let old = match op {
                Op::Navigate { id, .. } => live.get(id).cloned(),
                _ => None,
            };
            commit(&mut live, op);
            old
        } else {
            None
        };
        match run(op) {
            Ok(()) if !early => commit(&mut entries.lock(), op),
            Ok(()) => {}
            Err(error) => {
                first_error.get_or_insert(error);
                match op {
                    Op::Create { id, .. } => {
                        // add_child can succeed before hook installation fails.
                        if run(&Op::Close { id: id.clone() }).is_ok() {
                            entries.lock().remove(id);
                        } else if let Some(e) = entries.lock().get_mut(id) {
                            // Force a close before any subsequent recreation.
                            e.url.clear();
                        }
                    }
                    Op::Navigate { id, url } => {
                        if let (Some(old), Some(e)) = (previous, entries.lock().get_mut(id)) {
                            // A newer redirect, guard decision or download wins.
                            if e.url == *url && e.kept == old.kept && e.committed == old.committed && e.blocked.is_none() {
                                e.url = old.url;
                                e.blocked = old.blocked;
                            }
                        }
                    }
                    Op::Place { id, .. } => {
                        // Position and size are separate calls, either can fail.
                        if let Some(e) = entries.lock().get_mut(id) {
                            e.rect = None;
                        }
                    }
                    _ => {}
                }
            }
        }
    }
    first_error.map_or(Ok(()), Err)
}

/// On a rejected layout, don't display a previous document beneath a new
/// address. Keep live pages for the next valid snapshot, including transfers.
fn hide_after_error(app: &AppHandle, state: &AppState) {
    let entries = &state.panes.entries;
    let ids: Vec<_> = entries.lock().keys().cloned().collect();
    for id in ids {
        let op = Op::Hide { id: id.clone() };
        if webview(app, &id).is_none() {
            entries.lock().remove(&id);
        } else if execute(app, state, &op).is_ok() {
            commit(&mut entries.lock(), &op);
        }
    }
}

/// Bring the live panes in line with `specs`. Idempotent; the UI may call it freely.
pub fn sync(app: &AppHandle, state: &AppState, specs: Vec<PaneSpec>) -> CmdResult<()> {
    let panes = &state.panes;
    let mut last_decoy = panes.gate.lock();
    let decoy = state.decoy_session.load(std::sync::atomic::Ordering::SeqCst);
    if *last_decoy != decoy {
        let close = plan(&panes.entries.lock(), &[], FALLBACK);
        apply_plan(&panes.entries, &close, |op| execute(app, state, op)).map_err(|e| {
            hide_after_error(app, state);
            CmdError::internal(e)
        })?;
        *last_decoy = decoy;
    }
    let specs = validate(specs, cfg!(debug_assertions)).map_err(|m| {
        hide_after_error(app, state);
        CmdError::new("invalid_input", m)
    })?;

    let fallback = {
        let mut last = panes.last_rect.lock();
        if let Some(r) = specs.iter().find_map(|s| s.rect) {
            *last = Some(r);
        }
        last.unwrap_or(FALLBACK)
    };
    // Before any of them loads: the first request must not leave from the wrong place.
    panes.guards.set_places(specs.iter().filter(|s| !s.private).filter_map(|s| Some((s.id.clone(), Place { space: s.space.clone()?, container: s.container.clone() }))).collect());
    // Only inspect the map under its lock. Native operations can call back into it.
    let entries = panes.entries.lock();
    let ops = plan(&entries, &specs, fallback);
    #[cfg(windows)]
    let keep_session = session::closes_last_normal(&entries, &ops, decoy);
    drop(entries);
    #[cfg(windows)]
    let continuity = if keep_session { session::before_close(app, state) } else { Ok(()) };
    let outcome = apply_plan(&panes.entries, &ops, |op| execute(app, state, op)).map_err(|e| {
        hide_after_error(app, state);
        CmdError::internal(e)
    });
    #[cfg(windows)]
    if decoy || (ops.iter().any(|op| matches!(op, Op::Create { .. })) && public_page(app, state).is_some()) {
        session::release(app);
    }
    // Closing the old site must succeed even if allocating a blank controller failed.
    #[cfg(windows)]
    continuity?;
    outcome
}

#[cfg(windows)]
pub(crate) use session::release as end_session;

/// The fixed script behind each history action. Nothing from the UI is ever spliced into it.
fn history_script(action: &str) -> Option<&'static str> {
    match action {
        "back" => Some("history.back()"),
        "forward" => Some("history.forward()"),
        "reload" | "resend" => Some("location.reload()"),
        _ => None,
    }
}

/// Back / forward / reload for one page webview (the cockpit's navigation buttons).
pub fn history(app: &AppHandle, id: &str, action: &str) -> CmdResult<()> {
    if !valid_id(id) {
        return Err(CmdError::new("invalid_input", "invalid pane id"));
    }
    let script = history_script(action).ok_or_else(|| CmdError::new("invalid_input", "unknown history action"))?;
    let wv = app
        .get_webview(&label(id))
        .ok_or_else(|| CmdError::new("not_found", format!("pane {id} is not open")))?;
    // A page that lost its process cannot run the script; the engine reloads it natively.
    #[cfg(windows)]
    if let "reload" | "resend" = action {
        let (app, id, sure) = (app.clone(), id.to_string(), action == "resend");
        return wv.with_webview(move |p| if !crate::webview2::reload(&p, &id, sure) { emit(&app, &PaneEvent::Resend { id }) }).map_err(|e| CmdError::internal(e.to_string()));
    }
    wv.eval(script).map_err(|e| CmdError::internal(e.to_string()))
}

/// Wipe cookies, caches and storage of every webview ("RAM burn").
pub fn clear_all_data(app: &AppHandle) {
    for (_, wv) in app.webviews() {
        let _ = wv.clear_all_browsing_data();
    }
    if let Some(state) = app.try_state::<AppState>() {
        containers::wipe(&state.data_dir);
    }
    #[cfg(windows)]
    if app.try_state::<AppState>().is_some() {
        clear_page_profile(app);
    }
}

#[cfg(test)]
mod tests;
