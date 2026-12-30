//! The shell side of the in-page tools (`core-vault/src/page_scripts/tools.js`):
//! what a new page is configured with, calling a tool, the half-written form
//! text kept in memory, per-site preferences and the copied-address guard.

use crate::{clipboard, panes, tools, AppState, CmdError, CmdResult, VaultView};
use core_vault::{compare, 
    ai, library,
    migrator::VaultData,
    page_scripts::ToolsConfig,
    protect,
    shield::{Request, ResourceType, Shield},
    sites::{self, SitePrefs},
    summarize::{summarize_html, PageSummary},
};
use parking_lot::Mutex;
use serde::Deserialize;
use serde_json::Value;
use std::{
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};
use tauri::{AppHandle, State, Url};

/// Functions of `window.__kz` the UI may call.
const TOOLS: [&str; 27] = [
    "applyPrefs", "hideLast", "reader", "paragraphs", "insertTranslations", "clearTranslations", "fingerprints",
    "highlightNew", "toc", "radar", "markSelection", "ruler", "cinema", "warm", "bubble",
    "closeBubble", "fillIdentity", "media", "control", "frame", "captions", "takeAudio", "caption", "facts", "selection", "watchTarget",
    "unsaved",
];
const MAX_ARG_BYTES: usize = 512 * 1024;
const MAX_FORMS: usize = 50;
const MAX_FORM_FIELDS: usize = 40;

fn focus_as(host: &str) -> &str {
    // Test builds treat a local test page as a site that has a focus rule.
    if cfg!(feature = "e2e") && host == "localhost" {
        "youtube.com"
    } else {
        host
    }
}

/// The preferences as a page of the site receives them.
fn page_view(prefs: SitePrefs) -> SitePrefs {
    let host = prefs.host.clone();
    sites::for_page(prefs, focus_as(&host))
}

/// Whether "plain focus" has a rule for the site of this address.
#[tauri::command]
pub async fn focus_ready(url: String) -> bool {
    sites::host_key(&url).is_some_and(|host| !sites::focus_selectors(focus_as(&host)).is_empty())
}

/// What the vault says the tools of a new page should do.
pub fn config(data: &VaultData, private: bool) -> ToolsConfig {
    let s = &data.settings;
    ToolsConfig {
        sites: data.sites.iter().map(|p| (p.host.clone(), page_view(p.clone()))).collect(),
        accent: data.theme.page_accent().into(),
        hints: s.link_hints || s.keyboard_mode,
        keys: if s.keyboard_mode { core_vault::keymap::single_keys(&s.single_keys) } else { Default::default() },
        gestures: s.mouse_gestures,
        preview: match (s.link_preview, s.link_preview_hover) {
            (false, _) => "",
            (true, false) => "alt",
            (true, true) => "hover",
        },
        glance: s.peek_alt_click,
        forms: s.form_recovery && !private,
        video: s.video_memory && !private,
        clipboard: s.clipboard_guard,
        dictionary: s.dictionary,
        warm: s.warm_filter,
    }
}

// ───────────────────────────── calling a tool ─────────────────────────────

/// The script that runs one tool; arguments travel as JSON.
fn call_script(name: &str, args: &[Value]) -> CmdResult<String> {
    if !TOOLS.contains(&name) {
        return Err(CmdError::new("invalid_input", "unknown page tool"));
    }
    let args = serde_json::to_string(args).map_err(CmdError::internal)?;
    if args.len() > MAX_ARG_BYTES {
        return Err(CmdError::new("invalid_input", "too much data for a page tool"));
    }
    Ok(format!("(window.__kz ? window.__kz.{name}(...{args}) : null) ?? null"))
}

pub fn call(wv: &tauri::Webview, name: &str, args: &[Value]) -> CmdResult<Value> {
    // Playback is granted to something the user did, which this is.
    let gesture = name == "control" && args.get(1).and_then(Value::as_str) == Some("play");
    tools::evaluate_quietly(wv, &call_script(name, args)?, gesture)
}

fn page(app: &AppHandle, id: &str) -> CmdResult<tauri::Webview> {
    panes::webview(app, id).ok_or_else(|| CmdError::new("not_found", "the page is not open"))
}

/// What each chosen page says about its product, in the given order.
#[tauri::command]
pub async fn compare_pages(app: AppHandle, state: State<'_, AppState>, ids: Vec<String>) -> CmdResult<Vec<Option<compare::Product>>> {
    state.with_vault(|_| Ok(()))?;
    Ok(ids
        .iter()
        .take(6)
        .map(|id| page(&app, id).and_then(|wv| tools::evaluate_quietly(&wv, compare::PRODUCT_FACTS, false)).ok().map(compare::product))
        .collect())
}

#[tauri::command]
pub async fn pane_tool(app: AppHandle, state: State<'_, AppState>, id: String, name: String, args: Vec<Value>) -> CmdResult<Value> {
    state.with_vault(|_| Ok(()))?;
    call(&page(&app, &id)?, &name, &args)
}

/// The playing video of a page in a window of its own while its tab is away: `on`, `off`, `end`
/// (also one the user opened) or `look`. Answers what became of it.
#[tauri::command]
pub async fn pane_float(app: AppHandle, state: State<'_, AppState>, id: String, what: String) -> CmdResult<String> {
    state.with_vault(|_| Ok(()))?;
    if !matches!(what.as_str(), "on" | "off" | "end" | "look") {
        return Err(CmdError::new("invalid_input", "unknown request"));
    }
    let script = format!("window.__kz ? window.__kz.float('{what}') : 'none'");
    // Leaving the tab is what the user did; the engine asks for such a gesture.
    let answer = tools::evaluate_awaiting(&page(&app, &id)?, &script, what == "on")?;
    Ok(answer.as_str().unwrap_or("none").to_owned())
}

/// The small player of a page: `look` whether it has a video, `press` to take it out or put it back, or with
/// `film` the one chosen of those the page offered. Answers what became of it.
#[tauri::command]
pub async fn pane_player(app: AppHandle, state: State<'_, AppState>, id: String, film: Option<u32>, look: bool) -> CmdResult<Value> {
    state.with_vault(|_| Ok(()))?;
    let what = match film {
        Some(film) => film.to_string(),
        None if look => "'look'".into(),
        None => "'press'".into(),
    };
    let script = format!("window.__kz ? window.__kz.player({what}) : {{ state: 'none' }}");
    tools::evaluate_awaiting(&page(&app, &id)?, &script, !look)
}

/// Who vouches for the site of a page, and until when; nothing for a page that has no certificate.
#[tauri::command]
pub async fn pane_certificate(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Option<crate::webview2::Certificate>> {
    state.with_vault(|_| Ok(()))?;
    let (reply, answer) = std::sync::mpsc::channel();
    page(&app, &id)?.with_webview(move |platform| crate::webview2::certificate(&platform, reply)).map_err(|e| CmdError::internal(e.to_string()))?;
    Ok(answer.recv_timeout(std::time::Duration::from_secs(3)).ok().flatten())
}

/// Save a book-like PDF of the page: menus, floating bars and adverts left out.
/// Answers the file written, or nothing if the user closed the window.
#[tauri::command]
pub async fn pane_save_pdf(app: AppHandle, state: State<'_, AppState>, id: String, name: String) -> CmdResult<Option<String>> {
    state.with_vault(|_| Ok(()))?;
    let wv = page(&app, &id)?;
    let name = tools::safe_name(&name, "pdf");
    let Some(path) = tools::pick_save(&app, &name, "PDF", "pdf").await else { return Ok(None) };
    tools::evaluate_quietly(&wv, "window.__kz && window.__kz.cleanPrint(true)", false)?;
    let written = tools::print_pdf(&wv, &path);
    let _ = tools::evaluate_quietly(&wv, "window.__kz && window.__kz.cleanPrint(false)", false);
    written?;
    Ok(Some(path.display().to_string()))
}

/// A new document starts from the preferences the pane was created with: bring
/// it up to date.
pub fn refresh(state: &AppState, wv: &tauri::Webview, url: &str) {
    let Some(host) = sites::host_key(url) else { return };
    let Ok((prefs, warm)) = state.with_vault(|v| Ok((sites::prefs(v.data(), &host), v.data().settings.warm_filter))) else {
        return;
    };
    let own = sites::script(&prefs);
    for (name, arg) in [("applyPrefs", serde_json::to_value(page_view(prefs))), ("warm", Ok(Value::from(warm)))] {
        if let Some(script) = arg.ok().and_then(|arg| call_script(name, &[arg]).ok()) {
            tools::run_quietly(wv, script);
        }
    }
    // Runs with the page's own powers, as if the site had shipped it.
    if let Some(script) = own {
        tools::run_quietly(wv, script);
    }
}

/// Mark what was added to the page since it was last seen; returns how much.
#[tauri::command]
pub async fn page_changes(app: AppHandle, state: State<'_, AppState>, id: String, url: String) -> CmdResult<u64> {
    let wanted = state.with_vault(|v| Ok(v.data().settings.change_highlight && v.data().settings.save_history))?;
    if !wanted {
        return Ok(0);
    }
    let wv = page(&app, &id)?;
    let marks = fingerprint_list(&call(&wv, "fingerprints", &[])?);
    let (old, _) = state.edit(|d| Ok(library::remember_page(d, &url, marks)))?;
    let Some(old) = old else { return Ok(0) };
    Ok(call(&wv, "highlightNew", &[Value::from(old)])?.as_f64().unwrap_or(0.0) as u64)
}

/// The engine writes large numbers as decimals (`2776571420.0`).
fn fingerprint_list(value: &Value) -> Vec<u32> {
    value.as_array().map(|list| list.iter().filter_map(Value::as_f64).map(|n| n as u32).collect()).unwrap_or_default()
}

// ───────────────────────────── link preview ─────────────────────────────

const PREVIEW_BYTES: u64 = 1024 * 1024;
const PREVIEW_TIMEOUT: Duration = Duration::from_secs(6);
const PREVIEW_HOPS: usize = 3;

/// A preview may be fetched from the site the user is already on, or over HTTPS
/// from a public one — a page must not make KUZGUN probe the local network.
fn previewable(target: &Url, page: &Url) -> bool {
    target.origin() == page.origin() || (target.scheme() == "https" && !ai::is_local(target))
}

/// Whether the shield would stop a page load of `target`.
pub fn blocked(shield: &Shield, target: &Url) -> bool {
    shield.check(&Request { url: target.as_str(), source_url: None, resource_type: ResourceType::Document }).is_blocked()
}

fn fetch_preview(shield: &Shield, target: &str, page: &str) -> CmdResult<(Url, PageSummary)> {
    let refused = || CmdError::new("blocked", "this link has no preview");
    let offline = |e: ureq::Error| CmdError::new("network", e.to_string());
    let page = Url::parse(page).map_err(|_| refused())?;
    let mut target = Url::parse(target).map_err(|_| refused())?;
    let config = ureq::Agent::config_builder().timeout_global(Some(PREVIEW_TIMEOUT)).max_redirects(0).build();
    let agent = ureq::Agent::new_with_config(config);
    // Redirects are followed here so that every hop is held to the same rules.
    for _ in 0..PREVIEW_HOPS {
        let request = Request { url: target.as_str(), source_url: None, resource_type: ResourceType::Document };
        if !previewable(&target, &page) || shield.check(&request).is_blocked() {
            return Err(refused());
        }
        let mut response = agent
            .get(target.as_str())
            .header("user-agent", "Mozilla/5.0 (compatible; KUZGUN)")
            .call()
            .map_err(offline)?;
        let header = |name: &str| response.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
        if response.status().is_redirection() {
            target = header("location").and_then(|to| target.join(&to).ok()).ok_or_else(refused)?;
            continue;
        }
        if !header("content-type").is_some_and(|t| t.starts_with("text/html")) {
            return Err(refused());
        }
        let mut bytes = Vec::new();
        std::io::Read::read_to_end(
            &mut std::io::Read::take(response.body_mut().as_reader(), PREVIEW_BYTES),
            &mut bytes,
        )
        .map_err(|e| CmdError::new("network", e.to_string()))?;
        let summary = summarize_html(&String::from_utf8_lossy(&bytes), 2);
        return Ok((target, summary));
    }
    Err(refused())
}

/// Show where a link leads in a bubble inside the page.
#[tauri::command]
pub async fn link_preview(app: AppHandle, state: State<'_, AppState>, id: String, url: String, x: f64, y: f64) -> CmdResult<()> {
    state.panes.refuse_tunnelled(&id)?;
    let from = state
        .panes
        .pages()
        .into_iter()
        .find(|(pane, _)| *pane == id)
        .map(|(_, url)| url)
        .ok_or_else(|| CmdError::new("not_found", "the page is not open"))?;
    state.with_vault(|v| {
        if v.data().settings.link_preview {
            Ok(())
        } else {
            Err(CmdError::new("invalid_input", "link preview is off"))
        }
    })?;
    let shield = state.shield.clone();
    let fetched = tauri::async_runtime::spawn_blocking(move || fetch_preview(&shield, &url, &from))
        .await
        .map_err(CmdError::internal)?;
    let (target, summary) = fetched?;
    let host = target.host_str().unwrap_or_default().to_string();
    let title = summary.title.unwrap_or_else(|| host.clone());
    let mut lines = vec![host];
    lines.extend(summary.sentences);
    call(&page(&app, &id)?, "bubble", &[x.into(), y.into(), title.into(), lines.into()])?;
    Ok(())
}

// ───────────────────────────── half-written forms ─────────────────────────────

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct FormText {
    /// Page address.
    pub u: String,
    /// `(field selector, text)`.
    pub f: Vec<(String, String)>,
}

/// Newest last; in memory only, gone when KUZGUN closes or the vault locks.
#[derive(Default)]
pub struct Forms(Mutex<Vec<FormText>>);

impl Forms {
    /// Remember what the page reported; an empty report forgets the page.
    pub fn keep(&self, mut form: FormText) {
        form.f.truncate(MAX_FORM_FIELDS);
        let mut forms = self.0.lock();
        forms.retain(|f| f.u != form.u);
        if !form.f.is_empty() {
            forms.push(form);
            if forms.len() > MAX_FORMS {
                forms.remove(0);
            }
        }
    }

    pub fn get(&self, url: &str) -> Option<FormText> {
        self.0.lock().iter().find(|f| f.u == url).cloned()
    }

    pub fn clear(&self) {
        self.0.lock().clear();
    }
}

/// Which of these pages hold text the user has not sent.
#[tauri::command]
pub async fn pages_with_text(state: State<'_, AppState>, urls: Vec<String>) -> CmdResult<Vec<String>> {
    state.with_vault(|_| Ok(()))?;
    Ok(urls.into_iter().filter(|url| state.forms.get(url).is_some()).collect())
}

/// Put the kept text back into the page's empty fields; returns how many.
#[tauri::command]
pub async fn pane_form_restore(app: AppHandle, state: State<'_, AppState>, id: String, url: String) -> CmdResult<u64> {
    state.with_vault(|_| Ok(()))?;
    let Some(form) = state.forms.get(&url) else { return Ok(0) };
    let wv = page(&app, &id)?;
    let args = serde_json::to_string(&form.f).map_err(CmdError::internal)?;
    let url = serde_json::to_string(&url).map_err(CmdError::internal)?;
    let script = format!("(window.__kz && location.href === {url} ? window.__kz.restoreForm({args}) : 0)");
    Ok(tools::evaluate_quietly(&wv, &script, false)?.as_f64().unwrap_or(0.0) as u64)
}

// ───────────────────────────── per-site preferences ─────────────────────────────

#[tauri::command]
pub async fn site_prefs(state: State<'_, AppState>, url: String) -> CmdResult<SitePrefs> {
    let host = sites::host_key(&url).ok_or_else(|| CmdError::new("invalid_input", "not a web page"))?;
    state.with_vault(|v| Ok(sites::prefs(v.data(), &host)))
}

/// Store a site's preferences and apply them to its open pages.
#[tauri::command]
pub async fn site_prefs_set(app: AppHandle, state: State<'_, AppState>, url: String, prefs: SitePrefs) -> CmdResult<VaultView> {
    let (saved, view) = state.edit(|d| sites::update(d, &url, |p| *p = prefs))?;
    let args = [serde_json::to_value(page_view(saved.clone())).map_err(CmdError::internal)?];
    for (id, page_url) in state.panes.pages() {
        if sites::host_key(&page_url).as_deref() == Some(saved.host.as_str()) {
            if let Some(wv) = panes::webview(&app, &id) {
                call(&wv, "applyPrefs", &args)?;
            }
        }
    }
    Ok(view)
}

/// The size the user gave the pages of a site, for the next time the vault is opened. 100 forgets it.
#[tauri::command]
pub fn site_zoom_keep(state: State<'_, AppState>, url: String, percent: u16) -> CmdResult<VaultView> {
    let zoom = if percent == 100 { 0 } else { percent };
    let (_, view) = state.edit(|d| sites::update(d, &url, |p| p.zoom = zoom))?;
    Ok(view)
}

/// The speed the user picked on a video becomes the site's preference.
pub fn remember_speed(state: &AppState, url: &str, speed: u16) {
    let _ = state.edit(|d| sites::update(d, url, |p| p.video_speed = if speed == 100 { 0 } else { speed }));
}

// ───────────────────────────── copied addresses ─────────────────────────────

const LAND: Duration = Duration::from_millis(100);
const LAND_TRIES: u32 = 10;
const WATCH_TRIES: u32 = 30;
/// Only the latest copy is guarded: copying something else on purpose ends the watch.
static LATEST_COPY: AtomicU64 = AtomicU64::new(0);

/// Whether the clipboard now holds a *different* address of the same kind.
fn swapped(expected: &str, now: &str) -> bool {
    let now = now.trim();
    let compact = |s: &str| s.replace(' ', "");
    compact(now) != compact(expected)
        && protect::payment_address(now).is_some_and(|kind| protect::payment_address(expected) == Some(kind))
}

/// Watch the clipboard for a few seconds after a payment address was copied; software that replaces it is undone, as
/// often as it tries. `told` hears of the first time (true), and at the end if the other program won (false).
pub fn guard_copy(address: String, told: impl Fn(&str, bool) + Send + 'static) {
    let turn = LATEST_COPY.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || {
        let current = || LATEST_COPY.load(Ordering::SeqCst) == turn;
        watch_copy(&address, current, || clipboard::text().map(|t| t.to_string()), |a| clipboard::set(a).is_ok(), || std::thread::sleep(LAND), |held| told(&address, held));
    });
}

fn watch_copy(
    address: &str,
    current: impl Fn() -> bool,
    read: impl Fn() -> Option<String>,
    write: impl Fn(&str) -> bool,
    wait: impl Fn(),
    told: impl Fn(bool),
) {
    // The copy event arrives before the clipboard changes.
    for _ in 0..LAND_TRIES {
        if read().is_some_and(|t| t.trim() == address) {
            break;
        }
        wait();
    }
    let (mut said, mut wrong) = (false, false);
    for _ in 0..WATCH_TRIES {
        if !current() {
            return;
        }
        // Another program may hold the clipboard shut for a moment: what could not be read or written now can be soon.
        if let Some(now) = read() {
            wrong = swapped(address, &now);
        }
        if wrong && write(address) {
            if !said {
                told(true);
            }
            (said, wrong) = (true, false);
        }
        wait();
    }
    if current() && read().map_or(wrong, |now| swapped(address, &now)) {
        told(false);
    }
}

/// A copy the user makes inside KUZGUN ends any older watch, and is watched
/// itself when it is a payment address.
pub fn own_copy(app: &AppHandle, text: &str) {
    if protect::payment_address(text).is_some() {
        let app = app.clone();
        guard_copy(text.trim().to_string(), move |address, held| panes::announce_swap(&app, "", address, held));
    } else {
        LATEST_COPY.fetch_add(1, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_listed_tools_run_and_arguments_stay_data() {
        assert!(call_script("eval", &[]).is_err());
        assert!(call_script("reader(); alert", &[]).is_err());
        let script = call_script("bubble", &[Value::from("x\"); alert(1); (\"")]).unwrap();
        assert!(script.contains(r#"["x\"); alert(1); (\""]"#), "{script}");
        assert!(call_script("paragraphs", &[Value::from("a".repeat(MAX_ARG_BYTES))]).is_err());
    }

    #[test]
    fn form_text_is_kept_per_page_and_forgotten_after_sending() {
        let forms = Forms::default();
        let form = |u: &str, text: &str| FormText { u: u.into(), f: vec![("#a".into(), text.into())] };
        forms.keep(form("https://a.example/", "bir"));
        forms.keep(form("https://a.example/", "iki"));
        assert_eq!(forms.get("https://a.example/").unwrap().f[0].1, "iki");
        forms.keep(FormText { u: "https://a.example/".into(), f: vec![] });
        assert!(forms.get("https://a.example/").is_none());
        for i in 0..MAX_FORMS + 5 {
            forms.keep(form(&format!("https://{i}.example/"), "x"));
        }
        assert!(forms.get("https://0.example/").is_none() && forms.get("https://10.example/").is_some());
    }

    #[test]
    fn page_fingerprints_survive_the_engine_number_format() {
        let reply: Value = serde_json::from_str("[2776571420.0, 7]").unwrap();
        assert_eq!(fingerprint_list(&reply), [2776571420, 7]);
        assert!(fingerprint_list(&Value::Null).is_empty());
    }

    #[test]
    fn previews_stay_on_the_current_site_or_the_public_web() {
        let url = |s: &str| Url::parse(s).unwrap();
        let page = url("https://news.example/a");
        assert!(previewable(&url("https://other.example/b"), &page));
        assert!(previewable(&url("https://news.example/b"), &page));
        for no in ["http://other.example/", "http://192.168.1.1/", "https://127.0.0.1/", "https://router.local/", "file:///c:/x"] {
            assert!(!previewable(&url(no), &page), "{no}");
        }
        let local = url("http://127.0.0.1:5000/");
        assert!(previewable(&url("http://127.0.0.1:5000/b"), &local));
        assert!(!previewable(&url("http://127.0.0.1:6000/b"), &local));
    }

    #[test]
    fn only_a_different_address_of_the_same_kind_counts_as_a_swap() {
        let eth = "0x52908400098527886E0F7030069857D2E4169EE7";
        let other = "0x8617E340B3D01FA5F11F306F4090FD50E238070D";
        assert!(swapped(eth, other));
        assert!(!swapped(eth, eth));
        assert!(!swapped(eth, "bir alışveriş listesi"));
        assert!(!swapped(eth, "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"), "another kind is a normal copy");
        assert!(!swapped("TR33 0006 1005 1978 6457 8413 26", "TR330006100519786457841326"));
    }

    /// A clipboard whose other user acts by the number of the look at it.
    fn guarded(thief: impl Fn(usize) -> Option<&'static str>, shut: impl Fn(usize) -> bool) -> (String, Vec<bool>) {
        use std::cell::{Cell, RefCell};
        let mine = "0x52908400098527886E0F7030069857D2E4169EE7";
        let (looks, held, said) = (Cell::new(0), RefCell::new(mine.to_string()), RefCell::new(Vec::new()));
        let read = || {
            looks.set(looks.get() + 1);
            if let Some(other) = thief(looks.get()) {
                *held.borrow_mut() = other.into();
            }
            (!shut(looks.get())).then(|| held.borrow().clone())
        };
        let write = |a: &str| !shut(looks.get()) && { *held.borrow_mut() = a.into(); true };
        watch_copy(mine, || true, read, write, || (), |kept| said.borrow_mut().push(kept));
        let left = held.borrow().clone();
        (left, said.into_inner())
    }

    #[test]
    fn a_swapped_address_is_put_back_also_when_the_clipboard_is_shut_or_the_swap_comes_again() {
        const MINE: &str = "0x52908400098527886E0F7030069857D2E4169EE7";
        const OTHER: &str = "0x8617E340B3D01FA5F11F306F4090FD50E238070D";
        assert_eq!(guarded(|_| None, |_| false), (MINE.into(), vec![]));
        assert_eq!(guarded(|n| (n == 5).then_some(OTHER), |_| false), (MINE.into(), vec![true]));
        // Held shut by the other program just when it swaps.
        assert_eq!(guarded(|n| (n == 5).then_some(OTHER), |n| (5..9).contains(&n)), (MINE.into(), vec![true]));
        // It swaps again after we put the address back; the user is told once.
        assert_eq!(guarded(|n| [5, 7, 12].contains(&n).then_some(OTHER), |_| false), (MINE.into(), vec![true]));
        // It never gives in: nobody is told that all is well.
        assert_eq!(guarded(|n| (n >= 5).then_some(OTHER), |_| false), (OTHER.into(), vec![true, false]));
        // Something else copied on purpose is left alone.
        assert_eq!(guarded(|n| (n == 5).then_some("alışveriş"), |_| false), ("alışveriş".into(), vec![]));
    }
}
