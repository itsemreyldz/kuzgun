//! What a page may ask for, and which webviews must be made, moved or closed.

use super::*;
use crate::local_files;

/// Content-area box in logical (CSS) pixels, relative to the window's client area.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct PaneRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl PaneRect {
    pub(super) fn is_sane(&self) -> bool {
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
    /// Tunnel the page must go through; empty = none.
    #[serde(default)]
    pub tunnel: String,
    /// Work space of an ordinary tab. Private tabs, the dock and the canvas name none.
    #[serde(default)]
    pub space: Option<String>,
    pub rect: Option<PaneRect>,
    /// The latest [`PaneEvent::Kept`] mark the interface had heard of for this tab.
    #[serde(default)]
    pub kept: u32,
    /// `url` is where the shell itself said the page went; the user did not ask for it.
    #[serde(default)]
    pub heard: bool,
}

/// Messages from panes to the UI.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PaneEvent {
    Location { id: String, url: String },
    /// A navigation became a download (or nothing at all): the pane still shows `url`.
    Kept { id: String, url: String, mark: u32 },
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
    /// `behind`: asked for with the middle button or Ctrl, so the page in front stays there.
    /// `window`: the id of the tab that is to be the window the page opened, and stays tied to it.
    OpenTab {
        id: String,
        url: String,
        behind: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        window: Option<String>,
    },
    /// The document finished loading.
    Loaded { id: String },
    /// The colour the page names for browser chrome, as #RRGGBB; `None` when it names none.
    Tint { id: String, color: Option<String> },
    /// A network-level failure (`dns`, `connect`, `timeout`, `offline`, `certificate`, `engine`).
    /// `form`: the page was asked for by sending one, so asking again sends it again.
    LoadError { id: String, url: String, code: String, form: bool },
    /// The page was to be loaded again, but a form led to it: that would send it a second time. Nothing was done.
    Resend { id: String },
    /// The address imitates another site; nothing was requested.
    Lookalike { id: String, url: String, shown: String, imitates: Option<String> },
    /// An unencrypted page was held back on an open network.
    Insecure { id: String, url: String },
    /// A site closed by the running focus session.
    FocusHeld { id: String, url: String },
    /// The user's site rule wants this address opened in another place; nothing was requested.
    /// `current` is what the pane still shows ("" if none).
    Elsewhere { id: String, url: String, current: String },
    /// The page started or stopped making sound, or was muted.
    Audio { id: String, playing: bool, muted: bool },
    /// A download whose name hides what it runs was refused.
    Refused { id: String, file_name: String },
    /// A link to a file on the disk that the user has not opened.
    LocalLink { id: String },
    /// A mouse gesture: `back`, `forward` or `close`.
    Gesture { id: String, gesture: String },
    /// The page shows a video that can go into the small player.
    Film { id: String, url: String },
    /// The user pressed the way back in the small player.
    PlayerHome { id: String },
    /// The user wants to know where a link leads (coordinates inside the pane).
    Peek { id: String, url: String, x: f64, y: f64 },
    /// A double-clicked word and the sentence around it.
    Word { id: String, word: String, context: String, x: f64, y: f64 },
    /// A copied payment address was replaced by something else and has been put back.
    /// `held`: the right address is back; otherwise the other program had the last word.
    Swapped { id: String, address: String, held: bool },
    /// The page asked for something it has no permission for, and was refused.
    Asked { id: String, url: String, what: crate::site_control::Want },
    /// Escape was pressed in a preview (see [`PREVIEW`]).
    Escape { id: String },
    /// A KUZGUN entry picked in the page's right-click menu, or a link clicked with Alt (`glance`).
    /// `value`: the link, picture or text that was right-clicked, when kept.
    Menu { id: String, action: String, value: String },
    /// The page at `url` started playing something that can be saved.
    Media { id: String, url: String },
    /// An element of the page (a video) went full screen, or left it.
    Fullscreen { id: String, on: bool },
    /// The process that draws this page ended (`frozen: false`) or stopped answering (`frozen: true`).
    /// Only this tab is affected; the engine keeps every other page running. `gone`: the tab's own engine ended
    /// (an account or a tunnel has one), so its webview is of no more use.
    Crashed { id: String, frozen: bool, gone: bool, form: bool },
    /// The page is drawn larger or smaller now; `chosen` by the user just now, not remembered from before.
    Zoom { id: String, percent: u16, chosen: bool },
}

/// How the id of a page shown above another one starts.
pub const PREVIEW: &str = "peek-";

// ───────────────────────────── validation ─────────────────────────────

pub(crate) fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// True for URLs that would be served by (or be mistaken for) the app itself.
pub(crate) fn is_app_origin(url: &Url, dev: bool) -> bool {
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    if APP_HOSTS.contains(&host.trim_end_matches('.')) {
        return true;
    }
    dev && url.port_or_known_default() == Some(DEV_PORT) && matches!(host.trim_end_matches('.'), "localhost" | "127.0.0.1" | "[::1]")
}

/// Check what the UI sent and normalise the URLs (so later comparisons are exact).
pub fn validate(specs: Vec<PaneSpec>, dev: bool) -> Result<Vec<PaneSpec>, String> {
    if specs.len() > MAX_PANES {
        return Err(format!("too many panes (max {MAX_PANES})"));
    }
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::with_capacity(specs.len());
    for mut s in specs {
        if !valid_id(&s.id) || !seen.insert(s.id.clone()) || !containers::known(&s.container) || !(s.tunnel.is_empty() || core_vault::addons::tunnel_id_ok(&s.tunnel)) {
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
            let web = matches!(u.scheme(), "http" | "https") && u.host_str().is_some() && !is_app_origin(&u, dev);
            if !web && !local_files::allowed(&u) {
                return Err("url not allowed in a page pane".into());
            }
            s.url = u.to_string();
        }
        out.push(s);
    }
    Ok(out)
}

// ───────────────────────────── navigation gate ─────────────────────────────

/// The last press of the middle button on a link: the page and when. The engine does not say how a new page
/// was asked for, and telling the shell uses up the page's one user gesture, so the press stands in for both, once.
static MIDDLE: parking_lot::Mutex<Option<(String, std::time::Instant)>> = parking_lot::Mutex::new(None);
const MIDDLE_HOLDS: std::time::Duration = std::time::Duration::from_secs(2);

pub(super) fn middle_pressed(id: &str) {
    *MIDDLE.lock() = Some((id.to_string(), std::time::Instant::now()));
}

/// Whether this page's new window comes from such a press; it counts for one window only.
pub fn take_middle(id: &str) -> bool {
    let mut last = MIDDLE.lock();
    if !last.as_ref().is_some_and(|(page, _)| page == id) {
        return false;
    }
    last.take().is_some_and(|(_, at)| at.elapsed() < MIDDLE_HOLDS)
}

#[derive(Debug, Clone, PartialEq)]
pub enum PaneCommand {
    Ring { x: f64, y: f64 },
    /// The middle button went down on a link.
    Behind,
    Key(Shortcut),
    /// `(api, page url)` pairs reported by the fingerprint guard.
    Fingerprint(Vec<(String, String)>),
    Gesture(String),
    Film(String),
    PlayerHome,
    Peek { url: String, x: f64, y: f64 },
    /// Open this link above the page.
    Glance(String),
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

pub(super) fn clip(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}

pub(super) fn parse_command(url: &Url, token: &str) -> Option<PaneCommand> {
    // kuzgun-cmd://<token>/<name>?…  — the token is a per-pane secret.
    if url.host_str() != Some(token) {
        return None;
    }
    // The page encodes spaces as %20, never as "+", so a plain decode is exact.
    let q: HashMap<String, String> = url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    let c = |k: &str| q.get(k).and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite() && v.abs() < 100_000.0);
    match url.path() {
        "/ring" => Some(PaneCommand::Ring { x: c("x")?, y: c("y")? }),
        "/behind" => Some(PaneCommand::Behind),
        "/gesture" => q.get("g").filter(|g| matches!(g.as_str(), "back" | "forward" | "close")).cloned().map(PaneCommand::Gesture),
        "/peek" => {
            let target = q.get("u").filter(|u| u.len() <= MAX_URL_LEN && is_page_url(u))?;
            Some(PaneCommand::Peek { url: target.clone(), x: c("x")?, y: c("y")? })
        }
        "/glance" => q.get("u").filter(|u| u.len() <= MAX_URL_LEN && is_page_url(u)).cloned().map(PaneCommand::Glance),
        "/word" => {
            let word = clip(q.get("w")?.trim(), 60);
            let context = clip(q.get("c").map(String::as_str).unwrap_or_default(), 200);
            (!word.is_empty()).then_some(())?;
            Some(PaneCommand::Word { word, context, x: c("x")?, y: c("y")? })
        }
        "/form" => q.get("d").filter(|d| d.len() <= MAX_FP_QUERY).and_then(|d| serde_json::from_str(d).ok()).map(PaneCommand::Form),
        "/video" => q.get("s").and_then(|s| s.parse().ok()).filter(|s| (25..=400).contains(s)).map(PaneCommand::VideoSpeed),
        "/film" => q.get("u").filter(|u| u.len() <= MAX_URL_LEN && is_page_url(u)).cloned().map(PaneCommand::Film),
        "/home" => Some(PaneCommand::PlayerHome),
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
        "file" if local_files::allowed(url) => NavDecision::Allow,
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
    pub tunnel: String,
    pub shown: bool,
    pub rect: Option<PaneRect>,
    /// Mark of the last navigation that did not replace the document.
    pub kept: u32,
    /// Goes up with every navigation, so what is found out later about one is not taken for news of the next.
    pub turn: u32,
}

impl PaneEntry {
    /// The last navigation did not replace the document: forget its address, or the
    /// next sync would "navigate back" and reload the page under the user.
    pub fn keep_document(&mut self, document: String, mark: u32) {
        self.url = document.clone();
        self.committed = document;
        self.kept = mark;
    }

    /// The address shown is that of a navigation that brought no page, and the pane still is at `here`.
    /// Not while the interface wants another address, or a warning about one is shown.
    pub fn strayed_from(&self, here: &str) -> bool {
        is_page_url(here) && self.blocked.is_none() && self.url == self.committed && self.committed != here
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Op {
    Create { id: String, url: String, private: bool, container: String, tunnel: String, rect: PaneRect, show: bool },
    Navigate { id: String, url: String },
    Place { id: String, rect: PaneRect },
    Show { id: String },
    Hide { id: String },
    Close { id: String },
}

/// Diff the desired state against the live panes. Closes come first.
pub fn plan(existing: &HashMap<String, PaneEntry>, specs: &[PaneSpec], fallback: PaneRect) -> Vec<Op> {
    let mut removed = Vec::new();
    let mut ops = Vec::new();

    for id in existing.keys() {
        let wanted = specs.iter().any(|s| &s.id == id && !s.url.is_empty());
        if !wanted {
            removed.push(id);
        }
    }
    removed.sort_unstable();
    let mut closes: Vec<_> = removed.into_iter().map(|id| Op::Close { id: id.clone() }).collect();

    for s in specs.iter().filter(|s| !s.url.is_empty()) {
        let create = |ops: &mut Vec<Op>| {
            ops.push(Op::Create {
                id: s.id.clone(),
                url: s.url.clone(),
                private: s.private,
                container: s.container.clone(),
                tunnel: s.tunnel.clone(),
                rect: s.rect.unwrap_or(fallback),
                show: s.rect.is_some(),
            })
        };
        match existing.get(&s.id) {
            None => create(&mut ops),
            Some(e) if e.url.is_empty() || e.private != s.private || e.container != s.container || e.tunnel != s.tunnel => {
                closes.push(Op::Close { id: s.id.clone() });
                create(&mut ops);
            }
            Some(e) => {
                // A wish sent before the interface heard of a download would start it again. An address the page was
                // only passing through (a sign-in comes back over one that is good for a single use) is no wish at all.
                let late = s.kept < e.kept || s.heard;
                if !late && s.url != e.url && e.blocked.as_deref() != Some(s.url.as_str()) {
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

/// Record a transition. Only create and navigate must precede native callbacks.
pub fn commit(entries: &mut HashMap<String, PaneEntry>, op: &Op) {
    match op {
        Op::Create { id, url, private, container, tunnel, rect, show } => {
            entries.insert(
                id.clone(),
                PaneEntry {
                    url: url.clone(),
                    committed: String::new(),
                    blocked: None,
                    private: *private,
                    container: container.clone(),
                    tunnel: tunnel.clone(),
                    shown: *show,
                    rect: Some(*rect),
                    kept: 0,
                    turn: 0,
                },
            );
        }
        Op::Navigate { id, url } => {
            if let Some(e) = entries.get_mut(id) {
                e.url = url.clone();
                e.blocked = None;
                e.turn = e.turn.wrapping_add(1);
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
