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
//! * Pages talk to the shell through a per-pane secret navigation to a
//!   private scheme (`kuzgun-cmd://<token>/…`) that is intercepted and
//!   cancelled; no IPC is exposed to them.
//! * On Windows a pane is born empty, gets its engine hooks (request blocking,
//!   downloads, popups — see `webview2.rs`) and only then loads its URL.

use crate::containers;
use crate::{
    guards::{Guards, Verdict},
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

/// Event the UI listens to (sent to the main webview only).
pub const EVT_PANE: &str = "kuzgun://pane";
/// Private scheme pages use to message the shell (always cancelled).
pub const CMD_SCHEME: &str = "kuzgun-cmd";

pub(crate) const MAIN_LABEL: &str = "main";
#[cfg(windows)]
const CLEANER_LABEL: &str = "cleaner";
const MAX_PANES: usize = 32;
const MAX_URL_LEN: usize = 2048;
const MAX_TITLE_CHARS: usize = 200;
const MAX_FP_BATCH: usize = 50;
const MAX_FP_QUERY: usize = 64 * 1024;
const DEV_PORT: u16 = 5173;
const APP_HOSTS: [&str; 3] = ["tauri.localhost", "ipc.localhost", "asset.localhost"];
const FALLBACK: PaneRect = PaneRect { x: 0.0, y: 0.0, w: 800.0, h: 600.0 };

// ───────────────────────────── wire types ─────────────────────────────

/// Content-area box in logical (CSS) pixels, relative to the window's client area.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct PaneRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl PaneRect {
    fn is_sane(&self) -> bool {
        [self.x, self.y, self.w, self.h].iter().all(|v| v.is_finite() && v.abs() < 100_000.0)
            && self.w >= 1.0
            && self.h >= 1.0
    }
}

/// One tab as the UI wants it. `rect: None` means "keep it, but hidden".
/// An empty `url` means the tab shows the start page (no webview).
#[derive(Debug, Clone, Deserialize)]
pub struct PaneSpec {
    pub id: String,
    pub url: String,
    pub private: bool,
    /// Account container or temporary profile; empty = the everyday one.
    #[serde(default)]
    pub container: String,
    pub rect: Option<PaneRect>,
}

/// Messages from panes to the UI.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PaneEvent {
    Location { id: String, url: String },
    Title { id: String, title: String },
    /// A navigation the shield refused. `current` is the URL the pane still shows ("" if none).
    Blocked { id: String, url: String, current: String },
    /// Right-button hold inside a page (coordinates relative to the pane).
    Ring { id: String, x: f64, y: f64 },
    Ghost,
    /// The page received keyboard focus.
    Focus { id: String },
    /// A browser shortcut pressed while the page had the keyboard.
    Shortcut { id: String, action: Shortcut },
    /// A user-initiated popup / `target=_blank` link.
    OpenTab { id: String, url: String },
    /// The document finished loading.
    Loaded { id: String },
    /// A network-level failure (`dns`, `connect`, `timeout`, `offline`, `certificate`, `engine`).
    LoadError { id: String, url: String, code: String },
    /// The address imitates another site; nothing was requested.
    Lookalike { id: String, url: String, shown: String, imitates: Option<String> },
    /// An unencrypted page was held back on an open network.
    Insecure { id: String, url: String },
    /// The page started or stopped making sound, or was muted.
    Audio { id: String, playing: bool, muted: bool },
    /// A download whose name hides what it runs was refused.
    Refused { id: String, file_name: String },
    /// A mouse gesture: `back`, `forward` or `close`.
    Gesture { id: String, gesture: String },
    /// The user wants to know where a link leads (coordinates inside the pane).
    Peek { id: String, url: String, x: f64, y: f64 },
    /// A double-clicked word and the sentence around it.
    Word { id: String, word: String, context: String, x: f64, y: f64 },
    /// A copied payment address was replaced by something else and has been put back.
    Swapped { id: String, address: String },
    /// A KUZGUN entry picked in the page's right-click menu.
    /// `value`: the link, picture or text that was right-clicked, when kept.
    Menu { id: String, action: String, value: String },
    /// The page at `url` started playing something that can be saved.
    Media { id: String, url: String },
}

// ───────────────────────────── validation ─────────────────────────────

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// True for URLs that would be served by (or be mistaken for) the app itself.
fn is_app_origin(url: &Url, dev: bool) -> bool {
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    if APP_HOSTS.contains(&host.as_str()) {
        return true;
    }
    dev && url.port_or_known_default() == Some(DEV_PORT) && matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]")
}

/// Check what the UI sent and normalise the URLs (so later comparisons are exact).
pub fn validate(specs: Vec<PaneSpec>, dev: bool) -> Result<Vec<PaneSpec>, String> {
    if specs.len() > MAX_PANES {
        return Err(format!("too many panes (max {MAX_PANES})"));
    }
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::with_capacity(specs.len());
    for mut s in specs {
        if !valid_id(&s.id) || !seen.insert(s.id.clone()) || !containers::known(&s.container) {
            return Err("invalid or duplicate pane id".into());
        }
        if let Some(r) = s.rect {
            if !r.is_sane() {
                return Err("invalid pane rectangle".into());
            }
        }
        if !s.url.is_empty() {
            if s.url.len() > MAX_URL_LEN {
                return Err("url too long".into());
            }
            let u = Url::parse(&s.url).map_err(|_| "invalid url".to_string())?;
            if !matches!(u.scheme(), "http" | "https") || u.host_str().is_none() || is_app_origin(&u, dev) {
                return Err("url not allowed in a page pane".into());
            }
            s.url = u.to_string();
        }
        out.push(s);
    }
    Ok(out)
}

// ───────────────────────────── navigation gate ─────────────────────────────

#[derive(Debug, Clone, PartialEq)]
pub enum PaneCommand {
    Ring { x: f64, y: f64 },
    Key(Shortcut),
    /// `(api, page url)` pairs reported by the fingerprint guard.
    Fingerprint(Vec<(String, String)>),
    Gesture(String),
    Peek { url: String, x: f64, y: f64 },
    Word { word: String, context: String, x: f64, y: f64 },
    Form(FormText),
    VideoSpeed(u16),
    Copied(String),
}

#[derive(Debug, Clone, PartialEq)]
pub enum NavDecision {
    Allow,
    Block,
    /// A message from the page: handle it and cancel the navigation.
    Command(PaneCommand),
}

fn clip(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}

fn parse_command(url: &Url, token: &str) -> Option<PaneCommand> {
    // kuzgun-cmd://<token>/<name>?…  — the token is a per-pane secret.
    if url.host_str() != Some(token) {
        return None;
    }
    // The page encodes spaces as %20, never as "+", so a plain decode is exact.
    let q: HashMap<String, String> = url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    let c = |k: &str| q.get(k).and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite() && v.abs() < 100_000.0);
    match url.path() {
        "/ring" => Some(PaneCommand::Ring { x: c("x")?, y: c("y")? }),
        "/gesture" => q.get("g").filter(|g| matches!(g.as_str(), "back" | "forward" | "close")).cloned().map(PaneCommand::Gesture),
        "/peek" => {
            let target = q.get("u").filter(|u| u.len() <= MAX_URL_LEN && is_page_url(u))?;
            Some(PaneCommand::Peek { url: target.clone(), x: c("x")?, y: c("y")? })
        }
        "/word" => {
            let word = clip(q.get("w")?.trim(), 60);
            let context = clip(q.get("c").map(String::as_str).unwrap_or_default(), 200);
            (!word.is_empty()).then_some(())?;
            Some(PaneCommand::Word { word, context, x: c("x")?, y: c("y")? })
        }
        "/form" => q.get("d").filter(|d| d.len() <= MAX_FP_QUERY).and_then(|d| serde_json::from_str(d).ok()).map(PaneCommand::Form),
        "/video" => q.get("s").and_then(|s| s.parse().ok()).filter(|s| (25..=400).contains(s)).map(PaneCommand::VideoSpeed),
        "/copied" => q.get("v").filter(|v| protect::payment_address(v).is_some()).cloned().map(PaneCommand::Copied),
        "/key" => q.get("k").and_then(|k| Shortcut::parse(k)).map(PaneCommand::Key),
        "/fp" => {
            let d = q.get("d")?;
            if d.len() > MAX_FP_QUERY {
                return None;
            }
            let list: Vec<(String, String)> = serde_json::from_str(d).ok()?;
            Some(PaneCommand::Fingerprint(
                list.into_iter().take(MAX_FP_BATCH).map(|(api, href)| (clip(&api, 64), clip(&href, 512))).collect(),
            ))
        }
        _ => None,
    }
}

/// Gate for every top-level navigation inside a page pane.
pub fn decide_navigation(url: &Url, token: &str, dev: bool, shield: &Shield) -> NavDecision {
    match url.scheme() {
        "about" => {
            if url.as_str() == "about:blank" {
                NavDecision::Allow
            } else {
                NavDecision::Block
            }
        }
        "blob" => NavDecision::Allow,
        CMD_SCHEME => parse_command(url, token).map_or(NavDecision::Block, NavDecision::Command),
        "http" | "https" => {
            if is_app_origin(url, dev) {
                return NavDecision::Block;
            }
            let req = Request { url: url.as_str(), source_url: None, resource_type: ResourceType::Document };
            if shield.check(&req).is_blocked() {
                NavDecision::Block
            } else {
                NavDecision::Allow
            }
        }
        _ => NavDecision::Block, // file:, tauri:, data:, javascript:, intent-style schemes …
    }
}

// ───────────────────────────── popups ─────────────────────────────

#[derive(Debug, Clone, PartialEq)]
pub enum Popup {
    OpenTab(String),
    /// Opened by script without a user gesture while the shield is on.
    Unsolicited,
    /// Not a web address, or the shield refuses it.
    Refused,
}

/// What to do with `window.open` / `target=_blank` from the page at `top`.
pub fn popup_decision(url: &str, top: &str, user_initiated: bool, dev: bool, shield: &Shield) -> Popup {
    let Ok(parsed) = Url::parse(url) else { return Popup::Refused };
    if url.len() > MAX_URL_LEN || !matches!(parsed.scheme(), "http" | "https") || is_app_origin(&parsed, dev) {
        return Popup::Refused;
    }
    if !user_initiated && shield.is_enabled() && !shield.is_site_excepted(top) {
        return Popup::Unsolicited;
    }
    // Judged like an embedded document of the opener, so ordinary ad / tracker
    // rules apply to popups (they do not apply to pages the user navigates to).
    let source_url = (!top.is_empty()).then_some(top);
    let request = Request { url: parsed.as_str(), source_url, resource_type: ResourceType::Subdocument };
    if shield.check(&request).is_blocked() {
        Popup::Refused
    } else {
        Popup::OpenTab(parsed.to_string())
    }
}

// ───────────────────────────── planning ─────────────────────────────

/// What the shell knows about one live pane.
#[derive(Debug, Clone, PartialEq)]
pub struct PaneEntry {
    /// The URL the pane is (or is about to be) showing.
    pub url: String,
    /// Last URL the gate allowed; what the UI is told to fall back to.
    pub committed: String,
    /// A URL the gate refused; the UI echoing it back must not retry it.
    pub blocked: Option<String>,
    pub private: bool,
    pub container: String,
    pub shown: bool,
    pub rect: Option<PaneRect>,
}

impl PaneEntry {
    /// The last navigation did not replace the document: forget its address, or the
    /// next sync would "navigate back" and reload the page under the user.
    pub fn keep_document(&mut self, document: String) {
        self.url = document.clone();
        self.committed = document;
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Op {
    Create { id: String, url: String, private: bool, container: String, rect: PaneRect, show: bool },
    Navigate { id: String, url: String },
    Place { id: String, rect: PaneRect },
    Show { id: String },
    Hide { id: String },
    Close { id: String },
}

/// Diff the desired state against the live panes. Closes come first.
pub fn plan(existing: &HashMap<String, PaneEntry>, specs: &[PaneSpec], fallback: PaneRect) -> Vec<Op> {
    let mut closes = Vec::new();
    let mut ops = Vec::new();

    for id in existing.keys() {
        let wanted = specs.iter().any(|s| &s.id == id && !s.url.is_empty());
        if !wanted {
            closes.push(Op::Close { id: id.clone() });
        }
    }
    closes.sort_by(|a, b| format!("{a:?}").cmp(&format!("{b:?}"))); // deterministic

    for s in specs.iter().filter(|s| !s.url.is_empty()) {
        let create = |ops: &mut Vec<Op>| {
            ops.push(Op::Create {
                id: s.id.clone(),
                url: s.url.clone(),
                private: s.private,
                container: s.container.clone(),
                rect: s.rect.unwrap_or(fallback),
                show: s.rect.is_some(),
            })
        };
        match existing.get(&s.id) {
            None => create(&mut ops),
            Some(e) if e.private != s.private || e.container != s.container => {
                closes.push(Op::Close { id: s.id.clone() });
                create(&mut ops);
            }
            Some(e) => {
                if s.url != e.url && e.blocked.as_deref() != Some(s.url.as_str()) {
                    ops.push(Op::Navigate { id: s.id.clone(), url: s.url.clone() });
                }
                match s.rect {
                    Some(r) => {
                        if e.rect != Some(r) {
                            ops.push(Op::Place { id: s.id.clone(), rect: r });
                        }
                        if !e.shown {
                            ops.push(Op::Show { id: s.id.clone() });
                        }
                    }
                    None => {
                        if e.shown {
                            ops.push(Op::Hide { id: s.id.clone() });
                        }
                    }
                }
            }
        }
    }
    closes.extend(ops);
    closes
}

/// Record an operation in the registry (done *before* it is executed so that
/// navigation callbacks fired during execution find the entry).
pub fn commit(entries: &mut HashMap<String, PaneEntry>, op: &Op) {
    match op {
        Op::Create { id, url, private, container, rect, show } => {
            entries.insert(
                id.clone(),
                PaneEntry {
                    url: url.clone(),
                    committed: String::new(),
                    blocked: None,
                    private: *private,
                    container: container.clone(),
                    shown: *show,
                    rect: Some(*rect),
                },
            );
        }
        Op::Navigate { id, url } => {
            if let Some(e) = entries.get_mut(id) {
                e.url = url.clone();
                e.blocked = None;
            }
        }
        Op::Place { id, rect } => {
            if let Some(e) = entries.get_mut(id) {
                e.rect = Some(*rect);
            }
        }
        Op::Show { id } => {
            if let Some(e) = entries.get_mut(id) {
                e.shown = true;
            }
        }
        Op::Hide { id } => {
            if let Some(e) = entries.get_mut(id) {
                e.shown = false;
            }
        }
        Op::Close { id } => {
            entries.remove(id);
        }
    }
}

// ───────────────────────────── page script ─────────────────────────────

const PANE_SCRIPT: &str = r#"
(() => {
  if (window.__kuzgunPane) return;
  try { Object.defineProperty(window, '__kuzgunPane', { value: true }); } catch (_) { return; }
  const TOKEN = '__TOKEN__';
  // Capture what we need now so later page scripts cannot observe or tamper with it.
  const createEl = Document.prototype.createElement, setAttr = Element.prototype.setAttribute, click = HTMLElement.prototype.click;
  const send = (name, query) => {
    try {
      const a = createEl.call(document, 'a');
      setAttr.call(a, 'href', 'kuzgun-cmd://' + TOKEN + '/' + name + (query ? '?' + query : ''));
      click.call(a);
    } catch (_) { /* best effort */ }
  };

  // Right-button hold → radial command ring.
  let timer = null, sx = 0, sy = 0, swallow = false;
  const cancel = () => { if (timer !== null) { clearTimeout(timer); timer = null; } };
  addEventListener('mousedown', (e) => {
    if (e.button !== 2) return;
    sx = e.clientX; sy = e.clientY; cancel();
    timer = setTimeout(() => { timer = null; swallow = true; send('ring', 'x=' + sx + '&y=' + sy); }, 350);
  }, true);
  addEventListener('mousemove', (e) => { if (timer !== null && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); }, true);
  addEventListener('mouseup', (e) => { if (e.button === 2) cancel(); }, true);
  addEventListener('contextmenu', (e) => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } else { cancel(); } }, true);

  // Browser shortcuts while a page has the keyboard. WebView2 handles these natively
  // before they reach the page; this is the path for the other engines.
  const KEYS = { t: 'new_tab', w: 'close_tab', l: 'focus_address', r: 'reload', d: 'bookmark', b: 'bookmarks', h: 'history', j: 'downloads', k: 'palette' };
  const SHIFT_KEYS = { n: 'new_private_tab', r: 'reload', t: 'reopen_tab', x: 'ghost' };
  const ALT_KEYS = { d: 'force_dark', s: 'read_area', q: 'qr_code' };
  addEventListener('keydown', (e) => {
    if (!e.isTrusted) return;
    let name = null;
    if (e.altKey) {
      if (e.ctrlKey || e.shiftKey || e.metaKey) return;
      name = ALT_KEYS[String(e.key).toLowerCase()] || null;
    } else if (e.key === 'F5') name = 'reload';
    else if (!(e.ctrlKey || e.metaKey)) return;
    else if (e.key === 'Tab') name = e.shiftKey ? 'prev_tab' : 'next_tab';
    else name = (e.shiftKey ? SHIFT_KEYS : KEYS)[String(e.key).toLowerCase()] || null;
    if (!name) return;
    e.preventDefault();
    e.stopPropagation();
    if (name === 'reload') location.reload(); else send('key', 'k=' + name);
  }, true);

  // Fingerprint probes reported by the guard script → X-Ray (batched).
  const queue = []; let flushTimer = null;
  const flush = () => { flushTimer = null; if (queue.length) send('fp', 'd=' + encodeURIComponent(JSON.stringify(queue.splice(0, 50)))); };
  try {
    Object.defineProperty(window, '__KUZGUN_FP__', {
      value: (api, href) => {
        if (queue.length < 200) queue.push([String(api).slice(0, 64), String(href).slice(0, 512)]);
        if (flushTimer === null) flushTimer = setTimeout(flush, 300);
      },
    });
  } catch (_) { /* already defined */ }

  __TOOLS__
})();
"#;

fn pane_script(token: &str, tools: &ToolsConfig) -> String {
    // The token goes in first: text the user chose (site selectors) must never be rewritten.
    PANE_SCRIPT.replace("__TOKEN__", token).replace("__TOOLS__", &page_scripts::tools_install(tools))
}

fn new_token() -> Result<String, String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| format!("no randomness: {e}"))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

// ───────────────────────────── runtime ─────────────────────────────

/// Live panes plus the gate that serialises [`sync`] calls. The registry lock
/// is only ever held for short, Tauri-free critical sections (navigation
/// callbacks run on the main thread, which `sync` waits for).
#[derive(Default)]
pub struct Panes {
    entries: Arc<Mutex<HashMap<String, PaneEntry>>>,
    gate: Mutex<()>,
    last_rect: Mutex<Option<PaneRect>>,
    /// Tabs with forced dark mode; kept while a tab sleeps.
    dark: Mutex<HashSet<String>>,
    /// Tabs the user switched back to light while every page opens dark.
    light: Mutex<HashSet<String>>,
    /// Muted state and loudness (percent) per tab; kept while a tab sleeps.
    audio: Arc<Mutex<HashMap<String, AudioLevel>>>,
    pub guards: Arc<Guards>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AudioLevel {
    pub muted: bool,
    pub volume: u8,
}

impl Default for AudioLevel {
    fn default() -> Self {
        Self { muted: false, volume: 100 }
    }
}

/// The fixed call that applies a loudness; only a number is spliced in.
fn volume_script(percent: u8) -> String {
    format!("window.__kzVolume && window.__kzVolume({})", f64::from(percent.min(100)) / 100.0)
}

impl Panes {
    /// Remember how loud tab `id` should be.
    fn set_audio(&self, id: &str, level: AudioLevel) -> CmdResult<()> {
        if !valid_id(id) || level.volume > 100 {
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
pub fn set_audio(app: &AppHandle, state: &AppState, id: &str, muted: bool, volume: u8) -> CmdResult<()> {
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
    if state.portable {
        builder.data_directory(state.data_dir.join("webview"))
    } else {
        builder
    }
}

/// An open page that is not private, if there is one.
pub fn public_page(app: &AppHandle, state: &AppState) -> Option<tauri::Webview> {
    let id = state.panes.entries.lock().iter().find(|(_, e)| !e.private && e.container.is_empty()).map(|(id, _)| id.clone())?;
    webview(app, &id)
}

/// With extensions on, pages live in another profile than the UI; clear it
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

/// What the vault says a new page should be created with.
#[derive(Default)]
struct PageSetup {
    identity: Option<HardwareProfile>,
    guard_on: bool,
    scripts: String,
    tools: ToolsConfig,
}

fn page_setup(state: &AppState, private: bool) -> PageSetup {
    let vault = state.vault.lock();
    let Some(data) = vault.as_ref().map(|v| v.data()) else {
        return PageSetup { guard_on: true, ..Default::default() };
    };
    let s = &data.settings;
    #[allow(unused_mut)]
    let mut config = PageScriptConfig {
        cookie_banners: s.cookie_banners,
        youtube: s.youtube_cleaner,
        search_cockpit: s.search_cockpit,
        accent: data.theme.accent.clone(),
        skip: data.shield_exceptions.clone(),
        ..Default::default()
    };
    // Test builds treat local test pages as the search engine / as YouTube.
    #[cfg(feature = "e2e")]
    {
        config.search_hosts = vec!["127.0.0.1".into()];
        config.youtube_hosts = vec!["localhost".into()];
    }
    PageSetup {
        identity: (s.fingerprint_guard && data.hardware_seed != 0).then(|| HardwareProfile::from_seed(data.hardware_seed)),
        guard_on: s.fingerprint_guard,
        scripts: page_scripts::bundle(&config),
        tools: pagetools::config(data, private),
    }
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
        panes.entries.lock().remove(id);
        if let Some(wv) = webview(app, id) {
            wv.close().map_err(CmdError::internal)?;
        }
    }
    Ok(())
}

fn label(id: &str) -> String {
    format!("pane-{id}")
}

#[cfg(feature = "e2e")]
pub fn announce_menu(app: &AppHandle, id: &str, action: &str, value: String) {
    emit(app, &PaneEvent::Menu { id: id.to_string(), action: action.to_string(), value });
}

pub fn announce_swap(app: &AppHandle, id: &str, address: &str) {
    emit(app, &PaneEvent::Swapped { id: id.to_string(), address: address.to_string() });
}

fn emit(app: &AppHandle, ev: &PaneEvent) {
    let _ = app.emit_to(MAIN_LABEL, EVT_PANE, ev);
}

pub fn is_page_url(u: &str) -> bool {
    u.starts_with("http://") || u.starts_with("https://")
}

fn handle_navigation(
    app: &AppHandle,
    entries: &Mutex<HashMap<String, PaneEntry>>,
    id: &str,
    token: &str,
    shield: &Shield,
    guards: &Guards,
    url: &Url,
) -> bool {
    if is_page_url(url.as_str()) {
        match guards.judge(id, url.as_str(), Instant::now()) {
            Verdict::Pass => {}
            held => return hold_navigation(app, entries, id, url.as_str(), held),
        }
    }
    match decide_navigation(url, token, cfg!(debug_assertions), shield) {
        NavDecision::Allow => {
            if is_page_url(url.as_str()) {
                if let Some(e) = entries.lock().get_mut(id) {
                    e.committed = url.to_string();
                    e.url = e.committed.clone();
                    e.blocked = None;
                }
                emit(app, &PaneEvent::Location { id: id.to_string(), url: url.to_string() });
            }
            true
        }
        NavDecision::Block => {
            crate::shield_changed(app);
            let current = {
                let mut m = entries.lock();
                match m.get_mut(id) {
                    Some(e) => {
                        e.blocked = Some(url.to_string());
                        e.url = e.committed.clone();
                        e.committed.clone()
                    }
                    None => String::new(),
                }
            };
            emit(app, &PaneEvent::Blocked { id: id.to_string(), url: url.to_string(), current });
            false
        }
        NavDecision::Command(cmd) => {
            match cmd {
                PaneCommand::Ring { x, y } => emit(app, &PaneEvent::Ring { id: id.to_string(), x, y }),
                PaneCommand::Key(Shortcut::Ghost) => emit(app, &PaneEvent::Ghost),
                PaneCommand::Key(action) => emit(app, &PaneEvent::Shortcut { id: id.to_string(), action }),
                PaneCommand::Fingerprint(list) => {
                    for (api, href) in list {
                        shield.report_fingerprint(&href, &api);
                    }
                    crate::shield_changed(app);
                }
                PaneCommand::Gesture(gesture) => emit(app, &PaneEvent::Gesture { id: id.to_string(), gesture }),
                PaneCommand::Peek { url, x, y } => emit(app, &PaneEvent::Peek { id: id.to_string(), url, x, y }),
                PaneCommand::Word { word, context, x, y } => {
                    emit(app, &PaneEvent::Word { id: id.to_string(), word, context, x, y })
                }
                PaneCommand::Form(form) => app.state::<AppState>().forms.keep(form),
                PaneCommand::VideoSpeed(speed) => {
                    let page = entries.lock().get(id).filter(|e| !e.private).map(|e| e.committed.clone());
                    if let Some(page) = page {
                        // Saving the vault must not happen inside the engine callback.
                        let app = app.clone();
                        std::thread::spawn(move || pagetools::remember_speed(&app.state::<AppState>(), &page, speed));
                    }
                }
                PaneCommand::Copied(address) => {
                    let (app, id) = (app.clone(), id.to_string());
                    pagetools::guard_copy(address, move |restored| announce_swap(&app, &id, &restored));
                }
            }
            false // never actually navigate to the private scheme
        }
    }
}

/// Cancel a navigation the guards want changed. The address the UI may still echo
/// back is remembered as refused, so the next sync does not retry it.
fn hold_navigation(app: &AppHandle, entries: &Mutex<HashMap<String, PaneEntry>>, id: &str, url: &str, held: Verdict) -> bool {
    let current = {
        let mut m = entries.lock();
        let Some(e) = m.get_mut(id) else { return false };
        e.blocked = Some(url.to_string());
        e.url = match &held {
            Verdict::Clean(clean) => clean.clone(),
            _ => e.committed.clone(),
        };
        e.url.clone()
    };
    match held {
        Verdict::Clean(clean) => {
            emit(app, &PaneEvent::Location { id: id.to_string(), url: current });
            // Not from inside the engine callback that is cancelling the old load.
            let (app, label) = (app.clone(), label(id));
            std::thread::spawn(move || {
                if let (Some(wv), Ok(clean)) = (app.get_webview(&label), Url::parse(&clean)) {
                    let _ = wv.navigate(clean);
                }
            });
        }
        Verdict::Warn(found) => emit(
            app,
            &PaneEvent::Lookalike {
                id: id.to_string(),
                url: url.to_string(),
                shown: found.shown,
                imitates: found.imitates.map(String::from),
            },
        ),
        Verdict::Insecure => emit(app, &PaneEvent::Insecure { id: id.to_string(), url: url.to_string() }),
        Verdict::Pass => {}
    }
    false
}

fn create_pane(
    app: &AppHandle,
    state: &AppState,
    id: &str,
    url: &str,
    (private, container): (bool, &str),
    rect: PaneRect,
    show: bool,
) -> Result<(), String> {
    let window = app.get_window(MAIN_LABEL).ok_or("main window missing")?;
    let parsed = Url::parse(url).map_err(|e| e.to_string())?;
    let token = new_token()?;
    let setup = page_setup(state, private);

    let nav_app = app.clone();
    let nav_entries = state.panes.entries.clone();
    let nav_id = id.to_string();
    let nav_token = token.clone();
    let nav_shield = state.shield.clone();
    let nav_guards = state.panes.guards.clone();

    let title_app = app.clone();
    let title_entries = state.panes.entries.clone();
    let title_id = id.to_string();

    // Windows: start empty so the engine hooks are in place before the first request.
    let initial = if cfg!(windows) { Url::parse("about:blank").map_err(|e| e.to_string())? } else { parsed };

    let mut builder = page_profile(WebviewBuilder::new(label(id), WebviewUrl::External(initial)), state);
    let own = containers::folder(&state.data_dir, container, id, state.decoy_session.load(std::sync::atomic::Ordering::SeqCst));
    if let Some(folder) = &own {
        // Extensions belong to the everyday profile.
        builder = builder.data_directory(folder.clone()).browser_extensions_enabled(false);
    }
    let mut builder = builder
        .incognito(private)
        .disable_drag_drop_handler() // let sites use normal HTML5 drag & drop / file drops
        .initialization_script(pane_script(&token, &setup.tools))
        .on_navigation(move |u| handle_navigation(&nav_app, &nav_entries, &nav_id, &nav_token, &nav_shield, &nav_guards, u))
        .initialization_script_for_all_frames(format!("{}();", page_scripts::VOLUME_JS.trim_end()))
        .on_document_title_changed(move |wv, title| {
            // Single-page apps (YouTube, …) change the URL without a navigation event; the title change catches them.
            if let Ok(u) = wv.url() {
                if is_page_url(u.as_str()) {
                    let changed = match title_entries.lock().get_mut(&title_id) {
                        // A navigation requested by the UI is still pending (url != committed): the old page's
                        // title change must not drag the address bar back.
                        Some(e) if e.url != u.as_str() && (e.committed.is_empty() || e.url == e.committed) => {
                            e.url = u.to_string();
                            e.committed = e.url.clone();
                            true
                        }
                        _ => false,
                    };
                    if changed {
                        emit(&title_app, &PaneEvent::Location { id: title_id.clone(), url: u.to_string() });
                    }
                }
            }
            emit(&title_app, &PaneEvent::Title { id: title_id.clone(), title: clip(&title, MAX_TITLE_CHARS) });
        });
    if setup.guard_on {
        builder = match &setup.identity {
            Some(profile) => builder.initialization_script_for_all_frames(profile.guard_script()),
            None => builder.initialization_script_for_all_frames(state.shield.fingerprint_guard_script()),
        };
    }
    if !setup.scripts.is_empty() {
        builder = builder.initialization_script(setup.scripts);
    }
    #[cfg(not(windows))]
    {
        let popup_app = app.clone();
        let popup_shield = state.shield.clone();
        let popup_id = id.to_string();
        builder = builder.on_new_window(move |u, _| {
            // These engines already require a user gesture for new windows.
            if let Popup::OpenTab(url) = popup_decision(u.as_str(), "", true, cfg!(debug_assertions), &popup_shield) {
                emit(&popup_app, &PaneEvent::OpenTab { id: popup_id.clone(), url });
            }
            tauri::webview::NewWindowResponse::Deny
        });
    }
    let wv = window
        .add_child(builder, LogicalPosition::new(rect.x, rect.y), LogicalSize::new(rect.w, rect.h))
        .map_err(|e| e.to_string())?;
    if !show {
        wv.hide().map_err(|e| e.to_string())?;
    }
    #[cfg(windows)]
    install_hooks(app, state, id, url, private || own.is_some(), setup.identity, &wv)?;
    Ok(())
}

#[cfg(windows)]
fn install_hooks(
    app: &AppHandle,
    state: &AppState,
    id: &str,
    url: &str,
    private: bool,
    identity: Option<HardwareProfile>,
    wv: &tauri::Webview,
) -> Result<(), String> {
    let resume_app = app.clone();
    let entries = state.panes.entries.clone();
    let entry_id = id.to_string();
    let event_app = app.clone();
    let levels = state.panes.audio.clone();
    let shield_app = app.clone();
    let download_app = app.clone();
    let kept_entries = state.panes.entries.clone();
    let loaded_entries = state.panes.entries.clone();
    let kept_id = id.to_string();
    let hooks = crate::webview2::Hooks {
        id: id.to_string(),
        shield: state.shield.clone(),
        downloads: state.downloads.clone(),
        identity,
        force_dark: state.panes.dark.lock().contains(id)
            || (state.with_vault(|v| Ok(v.data().settings.auto_dark)).unwrap_or(false)
                && !state.panes.light.lock().contains(id)),
        muted: state.panes.audio.lock().get(id).is_some_and(|a| a.muted),
        pulse: state.pulse.clone(),
        resume_later: Box::new(move |download, wait| {
            let app = resume_app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(wait);
                let _ = app.run_on_main_thread(move || crate::webview2::resume_download(download));
            });
        }),
        top_url: Box::new(move || entries.lock().get(&entry_id).map(|e| e.committed.clone()).unwrap_or_default()),
        emit: Box::new(move |event| {
            // A reloaded page starts at full volume again.
            if let PaneEvent::Loaded { id } = &event {
                let url = loaded_entries.lock().get(id).map(|e| e.committed.clone());
                if let (Some(url), Some(wv)) = (url, webview(&event_app, id)) {
                    pagetools::refresh(&event_app.state::<AppState>(), &wv, &url);
                }
                let volume = levels.lock().get(id).map(|a| a.volume);
                if let (Some(volume), Some(wv)) = (volume.filter(|v| *v < 100), webview(&event_app, id)) {
                    crate::tools::run_quietly(&wv, volume_script(volume));
                }
            }
            emit(&event_app, &event)
        }),
        document_kept: Box::new(move |document| {
            if let Some(e) = kept_entries.lock().get_mut(&kept_id) {
                e.keep_document(document);
            }
        }),
        shield_changed: Box::new(move || crate::shield_changed(&shield_app)),
        downloads_changed: Box::new(move || crate::downloads_changed(&download_app)),
    };
    // Private tabs run without extensions.
    let extensions = (state.extensions_on && !private).then(|| state.extensions.engine_set());
    let synced_app = app.clone();
    let target = url.to_string();
    let failed_app = app.clone();
    let failed_id = id.to_string();
    wv.with_webview(move |platform| {
        // Fail closed: a page that cannot be filtered is not loaded.
        let extensions = extensions.map(|set| {
            let report: crate::webview2::Report =
                Box::new(move |synced| synced_app.state::<AppState>().extensions.engine_synced(&synced));
            (set, report)
        });
        if crate::webview2::attach_and_load(&platform, hooks, &target, extensions).is_err() {
            emit(&failed_app, &PaneEvent::LoadError { id: failed_id, url: target, code: "engine".into() });
        }
    })
    .map_err(|e| e.to_string())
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

/// Memory the page of a tab uses, in bytes. Tabs of one site may share a process.
pub fn memory(app: &AppHandle, id: &str) -> Option<u64> {
    let wv = webview(app, id)?;
    #[cfg(windows)]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        wv.with_webview(move |platform| crate::webview2::page_process(&platform, tx)).ok()?;
        let pid = rx.recv_timeout(std::time::Duration::from_secs(3)).ok()?;
        crate::webview2::process_memory(pid)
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
        Op::Create { id, url, private, container, rect, show } => create_pane(app, state, id, url, (*private, container), *rect, *show),
        Op::Navigate { id, url } => {
            let u = Url::parse(url).map_err(|e| e.to_string())?;
            webview(id)?.navigate(u).map_err(|e| e.to_string())
        }
        Op::Place { id, rect } => {
            let wv = webview(id)?;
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
            let closed = match app.get_webview(&label(id)) {
                Some(wv) => wv.close().map_err(|e| e.to_string()),
                None => Ok(()),
            };
            containers::discard(&state.data_dir, id);
            closed
        }
    }
}

/// Bring the live panes in line with `specs`. Idempotent; the UI may call it freely.
pub fn sync(app: &AppHandle, state: &AppState, specs: Vec<PaneSpec>) -> CmdResult<()> {
    let specs = validate(specs, cfg!(debug_assertions)).map_err(|m| CmdError::new("invalid_input", m))?;
    let panes = &state.panes;
    let _serial = panes.gate.lock();

    let fallback = {
        let mut last = panes.last_rect.lock();
        if let Some(r) = specs.iter().find_map(|s| s.rect) {
            *last = Some(r);
        }
        last.unwrap_or(FALLBACK)
    };
    let snapshot = panes.entries.lock().clone();

    let mut first_error: Option<String> = None;
    for op in plan(&snapshot, &specs, fallback) {
        commit(&mut panes.entries.lock(), &op);
        if let Err(e) = execute(app, state, &op) {
            if let Op::Create { id, .. } = &op {
                panes.entries.lock().remove(id); // creation failed: forget it so the next sync retries
            }
            first_error.get_or_insert(e);
        }
    }
    match first_error {
        None => Ok(()),
        Some(e) => Err(CmdError::internal(e)),
    }
}

/// The fixed script behind each history action. Nothing from the UI is ever spliced into it.
fn history_script(action: &str) -> Option<&'static str> {
    match action {
        "back" => Some("history.back()"),
        "forward" => Some("history.forward()"),
        "reload" => Some("location.reload()"),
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
    if app.try_state::<AppState>().is_some_and(|s| s.extensions_on) {
        clear_page_profile(app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOKEN: &str = "0123456789abcdef0123456789abcdef";

    fn url(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    fn rect(x: f64) -> PaneRect {
        PaneRect { x, y: 100.0, w: 600.0, h: 400.0 }
    }

    fn spec(id: &str, u: &str, r: Option<PaneRect>) -> PaneSpec {
        PaneSpec { id: id.into(), url: u.into(), private: false, container: String::new(), rect: r }
    }

    fn entry(u: &str, shown: bool, r: Option<PaneRect>) -> PaneEntry {
        PaneEntry { url: u.into(), committed: u.into(), blocked: None, private: false, container: String::new(), shown, rect: r }
    }

    // ── validation ──

    #[test]
    fn validate_normalises_and_rejects() {
        let mut odd = spec("c", "https://c.example/", None);
        odd.container = "..".into();
        assert!(validate(vec![odd], false).is_err());
        let ok = validate(vec![spec("t1", "https://example.com", Some(rect(0.0))), spec("t2", "", None)], false).unwrap();
        assert_eq!(ok[0].url, "https://example.com/");
        assert_eq!(ok[1].url, "");

        for bad in ["javascript:alert(1)", "file:///C:/x", "tauri://localhost/", "data:text/html,x", "https://tauri.localhost/", "http://ipc.localhost/"] {
            assert!(validate(vec![spec("t", bad, None)], false).is_err(), "{bad}");
        }
        assert!(validate(vec![spec("a b", "https://x.com", None)], false).is_err());
        assert!(validate(vec![spec("a", "https://x.com", None), spec("a", "", None)], false).is_err());
        assert!(validate(vec![spec("a", "https://x.com", Some(PaneRect { x: 0.0, y: 0.0, w: f64::NAN, h: 5.0 }))], false).is_err());
        assert!(validate(vec![spec("a", "https://x.com", Some(PaneRect { x: 0.0, y: 0.0, w: 0.0, h: 5.0 }))], false).is_err());
        let many: Vec<_> = (0..40).map(|i| spec(&format!("t{i}"), "", None)).collect();
        assert!(validate(many, false).is_err());
    }

    #[test]
    fn dev_server_is_app_origin_only_in_debug() {
        assert!(validate(vec![spec("a", "http://localhost:5173/", None)], true).is_err());
        assert!(validate(vec![spec("a", "http://localhost:5173/", None)], false).is_ok());
        // other local dev servers are ordinary websites
        assert!(validate(vec![spec("a", "http://localhost:3000/", None)], true).is_ok());
    }

    // ── navigation gate ──

    #[test]
    fn gate_allows_sites_and_blocks_everything_else() {
        let shield = Shield::new_empty();
        shield.hot_reload("||bad.example^$document").unwrap();
        let d = |s: &str, dev| decide_navigation(&url(s), TOKEN, dev, &shield);
        assert_eq!(d("https://www.youtube.com/watch?v=x", false), NavDecision::Allow);
        assert_eq!(d("about:blank", false), NavDecision::Allow);
        assert_eq!(d("about:config", false), NavDecision::Block);
        assert_eq!(d("https://bad.example/x", false), NavDecision::Block);
        assert_eq!(d("https://tauri.localhost/index.html", false), NavDecision::Block);
        assert_eq!(d("http://localhost:5173/", true), NavDecision::Block);
        assert_eq!(d("file:///C:/Windows/win.ini", false), NavDecision::Block);
        assert_eq!(d("tauri://localhost/", false), NavDecision::Block);
        assert_eq!(d("data:text/html,<script>1</script>", false), NavDecision::Block);
        assert_eq!(d("javascript:alert(1)", false), NavDecision::Block);
        assert_eq!(d("ms-settings:", false), NavDecision::Block);
    }

    #[test]
    fn page_commands_need_the_secret_token() {
        let shield = Shield::new_empty();
        let d = |s: &str| decide_navigation(&url(s), TOKEN, false, &shield);
        assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/key?k=ghost")), NavDecision::Command(PaneCommand::Key(Shortcut::Ghost)));
        assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/key?k=palette")), NavDecision::Command(PaneCommand::Key(Shortcut::Palette)));
        assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/key?k=rm-rf")), NavDecision::Block);
        assert_eq!(
            d(&format!("kuzgun-cmd://{TOKEN}/ring?x=12.5&y=40")),
            NavDecision::Command(PaneCommand::Ring { x: 12.5, y: 40.0 })
        );
        // wrong token, missing token, unknown command, malformed numbers: all refused (and never navigated)
        assert_eq!(d("kuzgun-cmd://deadbeef/key?k=ghost"), NavDecision::Block);
        assert_eq!(d("kuzgun-cmd:///key?k=ghost"), NavDecision::Block);
        assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/format-disk")), NavDecision::Block);
        assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/ring?x=NaN&y=1")), NavDecision::Block);
        assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/ring?x=1")), NavDecision::Block);
    }

    #[test]
    fn popups_need_a_gesture_and_obey_the_shield() {
        let shield = Shield::new_empty();
        shield.hot_reload("||ads.example^").unwrap();
        let top = "https://site.example/";
        let d = |u: &str, user| popup_decision(u, top, user, false, &shield);
        assert_eq!(d("https://other.example/x", true), Popup::OpenTab("https://other.example/x".into()));
        assert_eq!(d("https://other.example/x", false), Popup::Unsolicited);
        assert_eq!(d("https://ads.example/pop", true), Popup::Refused);
        for bad in ["about:blank", "javascript:1", "file:///c", "https://tauri.localhost/", "nope"] {
            assert_eq!(d(bad, true), Popup::Refused, "{bad}");
        }
        shield.set_exceptions(["site.example".to_string()]);
        assert!(matches!(d("https://other.example/x", false), Popup::OpenTab(_)), "user switched the shield off");
    }

    #[test]
    fn page_script_names_every_shortcut_the_shell_accepts() {
        let script = pane_script(TOKEN, &ToolsConfig::default());
        for name in ["new_tab", "new_private_tab", "close_tab", "next_tab", "prev_tab", "focus_address", "reload", "bookmark", "bookmarks", "history", "downloads", "palette", "ghost", "force_dark", "read_area", "qr_code"] {
            assert!(Shortcut::parse(name).is_some() && script.contains(&format!("'{name}'")), "{name}");
        }
        assert!(script.contains("isTrusted"), "pages must not synthesise shortcuts");
    }

    #[test]
    fn fingerprint_batches_are_bounded() {
        let shield = Shield::new_empty();
        let many: Vec<(String, String)> = (0..80).map(|i| (format!("api{i}{}", "x".repeat(200)), "h".repeat(400))).collect();
        let json = serde_json::to_string(&many).unwrap();
        let mut u = url(&format!("kuzgun-cmd://{TOKEN}/fp"));
        u.query_pairs_mut().append_pair("d", &json);
        match decide_navigation(&u, TOKEN, false, &shield) {
            NavDecision::Command(PaneCommand::Fingerprint(list)) => {
                assert_eq!(list.len(), MAX_FP_BATCH);
                assert!(list.iter().all(|(a, h)| a.chars().count() <= 64 && h.chars().count() <= 512));
            }
            other => panic!("unexpected {other:?}"),
        }
        let junk = url(&format!("kuzgun-cmd://{TOKEN}/fp?d=not-json"));
        assert_eq!(decide_navigation(&junk, TOKEN, false, &shield), NavDecision::Block);
    }

    // ── planning ──

    #[test]
    fn first_sync_creates_visible_and_hidden_panes() {
        let specs = [spec("a", "https://a.example/", Some(rect(0.0))), spec("b", "https://b.example/", None), spec("c", "", None)];
        let ops = plan(&HashMap::new(), &specs, rect(7.0));
        assert_eq!(
            ops,
            vec![
                Op::Create { id: "a".into(), url: "https://a.example/".into(), private: false, container: String::new(), rect: rect(0.0), show: true },
                // hidden tabs are created at the last known content rect, then hidden
                Op::Create { id: "b".into(), url: "https://b.example/".into(), private: false, container: String::new(), rect: rect(7.0), show: false },
            ]
        );
    }

    #[test]
    fn tab_switch_hides_one_and_shows_the_other() {
        let mut live = HashMap::new();
        live.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
        live.insert("b".to_string(), entry("https://b.example/", false, Some(rect(0.0))));
        let specs = [spec("a", "https://a.example/", None), spec("b", "https://b.example/", Some(rect(0.0)))];
        assert_eq!(plan(&live, &specs, FALLBACK), vec![Op::Hide { id: "a".into() }, Op::Show { id: "b".into() }]);
    }

    #[test]
    fn overlay_open_hides_everything_and_closing_it_restores() {
        let mut live = HashMap::new();
        live.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
        let hidden = [spec("a", "https://a.example/", None)];
        assert_eq!(plan(&live, &hidden, FALLBACK), vec![Op::Hide { id: "a".into() }]);
        commit(&mut live, &Op::Hide { id: "a".into() });
        assert!(plan(&live, &hidden, FALLBACK).is_empty(), "idempotent");
        let back = [spec("a", "https://a.example/", Some(rect(0.0)))];
        assert_eq!(plan(&live, &back, FALLBACK), vec![Op::Show { id: "a".into() }]);
    }

    #[test]
    fn resize_moves_the_pane_without_reloading() {
        let mut live = HashMap::new();
        live.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
        let specs = [spec("a", "https://a.example/", Some(rect(300.0)))];
        assert_eq!(plan(&live, &specs, FALLBACK), vec![Op::Place { id: "a".into(), rect: rect(300.0) }]);
    }

    #[test]
    fn address_bar_navigation_navigates_but_in_page_links_do_not_echo() {
        let mut live = HashMap::new();
        live.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
        let go = [spec("a", "https://other.example/", Some(rect(0.0)))];
        assert_eq!(plan(&live, &go, FALLBACK), vec![Op::Navigate { id: "a".into(), url: "https://other.example/".into() }]);

        // the page followed a link; the UI echoes the new location back: nothing to do
        live.get_mut("a").unwrap().url = "https://a.example/next".into();
        let echo = [spec("a", "https://a.example/next", Some(rect(0.0)))];
        assert!(plan(&live, &echo, FALLBACK).is_empty());
    }

    #[test]
    fn a_navigation_that_became_a_download_does_not_reload_the_page() {
        // The engine announced "/file", then turned it into a download.
        let mut live = HashMap::new();
        live.insert("a".to_string(), entry("https://a.example/file", true, Some(rect(0.0))));
        live.get_mut("a").unwrap().keep_document("https://a.example/".into());
        let ui = [spec("a", "https://a.example/", Some(rect(0.0)))];
        assert!(plan(&live, &ui, FALLBACK).is_empty());
    }

    #[test]
    fn a_blocked_url_is_not_retried_until_the_user_asks_for_something_else() {
        let mut live = HashMap::new();
        let mut e = entry("https://a.example/", true, Some(rect(0.0)));
        e.blocked = Some("https://bad.example/".into());
        live.insert("a".to_string(), e);
        let stale = [spec("a", "https://bad.example/", Some(rect(0.0)))];
        assert!(plan(&live, &stale, FALLBACK).is_empty());
        let other = [spec("a", "https://good.example/", Some(rect(0.0)))];
        assert_eq!(plan(&live, &other, FALLBACK).len(), 1);
    }

    #[test]
    fn closed_tabs_and_start_pages_close_their_webview_first() {
        let mut live = HashMap::new();
        live.insert("gone".to_string(), entry("https://g.example/", true, Some(rect(0.0))));
        live.insert("home".to_string(), entry("https://h.example/", true, Some(rect(0.0))));
        let specs = [spec("home", "", Some(rect(0.0))), spec("new", "https://n.example/", Some(rect(0.0)))];
        let ops = plan(&live, &specs, FALLBACK);
        assert!(matches!(ops[0], Op::Close { .. }) && matches!(ops[1], Op::Close { .. }));
        assert!(matches!(ops[2], Op::Create { .. }));
        assert_eq!(ops.len(), 3);
    }

    #[test]
    fn switching_a_tab_between_private_and_normal_recreates_it() {
        let mut live = HashMap::new();
        live.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
        let mut s = spec("a", "https://a.example/", Some(rect(0.0)));
        s.private = true;
        let ops = plan(&live, &[s], FALLBACK);
        assert!(matches!(ops[0], Op::Close { .. }));
        assert!(matches!(&ops[1], Op::Create { private: true, .. }));
    }

    #[test]
    fn history_actions_map_to_fixed_scripts() {
        assert_eq!(history_script("back"), Some("history.back()"));
        assert_eq!(history_script("forward"), Some("history.forward()"));
        assert_eq!(history_script("reload"), Some("location.reload()"));
        assert_eq!(history_script("alert(1)"), None);
        assert_eq!(history_script(""), None);
    }

    #[test]
    fn commit_tracks_state() {
        let mut m = HashMap::new();
        let create = Op::Create { id: "a".into(), url: "https://a.example/".into(), private: true, container: String::new(), rect: rect(0.0), show: false };
        commit(&mut m, &create);
        assert!(m["a"].private && !m["a"].shown && m["a"].committed.is_empty());
        commit(&mut m, &Op::Show { id: "a".into() });
        commit(&mut m, &Op::Place { id: "a".into(), rect: rect(5.0) });
        assert!(m["a"].shown && m["a"].rect == Some(rect(5.0)));
        commit(&mut m, &Op::Close { id: "a".into() });
        assert!(m.is_empty());
    }

    #[test]
    fn pane_script_embeds_the_token_and_guards_against_page_tampering() {
        let s = pane_script(TOKEN, &ToolsConfig::default());
        assert!(s.contains(TOKEN) && !s.contains("__TOKEN__"));
        assert!(s.contains("Document.prototype.createElement") && s.contains("__KUZGUN_FP__"));
    }

    #[test]
    fn events_serialise_with_a_kind_tag() {
        let j = serde_json::to_string(&PaneEvent::Blocked { id: "a".into(), url: "u".into(), current: "c".into() }).unwrap();
        assert_eq!(j, r#"{"kind":"blocked","id":"a","url":"u","current":"c"}"#);
        assert_eq!(serde_json::to_string(&PaneEvent::Ghost).unwrap(), r#"{"kind":"ghost"}"#);
        let key = PaneEvent::Shortcut { id: "a".into(), action: Shortcut::NextTab };
        assert_eq!(serde_json::to_string(&key).unwrap(), r#"{"kind":"shortcut","id":"a","action":"next_tab"}"#);
        let open = PaneEvent::OpenTab { id: "a".into(), url: "u".into() };
        assert_eq!(serde_json::to_string(&open).unwrap(), r#"{"kind":"open_tab","id":"a","url":"u"}"#);
        let failed = PaneEvent::LoadError { id: "a".into(), url: "u".into(), code: "dns".into() };
        assert_eq!(serde_json::to_string(&failed).unwrap(), r#"{"kind":"load_error","id":"a","url":"u","code":"dns"}"#);
    }
}
