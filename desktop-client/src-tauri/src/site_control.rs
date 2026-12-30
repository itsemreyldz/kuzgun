//! What the user allows one site for a while, and what that site keeps here.
//!
//! A page's request for the camera, the microphone, the location or the clipboard is always refused
//! first; the interface only shows that it was asked for. A permission is given by the user, to one
//! site in one account, until a time. It lives in memory, ends when the vault locks, and is never
//! saved by the engine. Taking it back closes the pages that used it, because nothing else is sure
//! to stop a camera that is already running.

pub(crate) mod elsewhere;

use super::*;
use crate::panes;
use core_vault::{passwords::origin_of, privacy};
use std::sync::atomic::AtomicU32;
use std::time::Duration;

const EVT_GRANTS: &str = "kuzgun://grants";
const MAX_MINUTES: u32 = 24 * 60;
const MAX_ASKED: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Want {
    Camera,
    Microphone,
    Location,
    Clipboard,
}

#[derive(Debug, Clone, Serialize)]
pub struct Grant {
    id: u32,
    origin: String,
    what: Want,
    /// Unix milliseconds; `None` until the vault locks.
    until: Option<u64>,
    /// When a page last made use of it.
    used: Option<u64>,
    /// The account it was given in, as `Panes::standing` names it.
    scope: String,
    #[serde(skip)]
    pages: Vec<String>,
}

#[derive(Default)]
struct Book {
    grants: Vec<Grant>,
    /// Told to the interface already; a page that keeps asking is not repeated.
    asked: Vec<(String, String, Want)>,
}

#[derive(Debug, PartialEq)]
enum Answer {
    Allow,
    /// Refused, and the interface has not heard of it yet.
    Tell,
    Refuse,
}

impl Book {
    fn judge(&mut self, pane: &str, page: &str, scope: &str, asking: &str, what: Want, now: u64) -> Answer {
        // Only the site in the address, never something embedded in it.
        let Some(origin) = origin_of(page).filter(|o| origin_of(asking).as_ref() == Some(o)) else { return Answer::Refuse };
        if let Some(g) = self.grants.iter_mut().find(|g| g.what == what && g.origin == origin && g.scope == scope && g.until.is_none_or(|t| now < t)) {
            g.used = Some(now);
            if !g.pages.iter().any(|p| p == pane) {
                g.pages.push(pane.to_string());
            }
            return Answer::Allow;
        }
        let seen = (pane.to_string(), origin, what);
        if self.asked.contains(&seen) {
            return Answer::Refuse;
        }
        if self.asked.len() >= MAX_ASKED {
            self.asked.clear();
        }
        self.asked.push(seen);
        Answer::Tell
    }

    /// Take out what `gone` picks; the pages that used it are returned.
    fn end(&mut self, gone: impl Fn(&Grant) -> bool) -> Vec<String> {
        let (out, kept) = std::mem::take(&mut self.grants).into_iter().partition(|g| gone(g));
        self.grants = kept;
        Vec::<Grant>::into_iter(out).flat_map(|g| g.pages).collect()
    }
}

static BOOK: parking_lot::Mutex<Book> = parking_lot::Mutex::new(Book { grants: Vec::new(), asked: Vec::new() });
static SERIAL: AtomicU32 = AtomicU32::new(1);

#[derive(Clone, Serialize)]
struct Told {
    grants: Vec<Grant>,
    /// Tabs whose page was closed with the permission; the interface opens them again.
    closed: Vec<String>,
}

fn tell(app: &AppHandle, closed: Vec<String>) {
    let grants = BOOK.lock().grants.clone();
    let _ = app.emit_to(panes::MAIN_LABEL, EVT_GRANTS, Told { grants, closed });
}

/// A page asked the engine for something. Runs in the engine's callback on the main thread.
pub(crate) fn judge(app: &AppHandle, pane: &str, asking: &str, what: Want) -> bool {
    let Some((page, scope)) = app.state::<AppState>().panes.standing(pane) else { return false };
    let answer = BOOK.lock().judge(pane, &page, &scope, asking, what, now_ms());
    match answer {
        Answer::Allow => tell(app, Vec::new()),
        Answer::Tell => panes::emit(app, &panes::PaneEvent::Asked { id: pane.to_string(), url: page, what }),
        Answer::Refuse => {}
    }
    answer == Answer::Allow
}

/// Blocks; not for the main thread.
fn close_pages(app: &AppHandle, pages: Vec<String>) -> CmdResult<()> {
    panes::reset(app, &app.state::<AppState>(), Some(pages.clone()))?;
    tell(app, pages);
    Ok(())
}

/// Everything given is forgotten; the pages close with the vault, and the interface clears its own copy.
pub(crate) fn forget(state: &AppState) {
    state.shield.resume(None);
    *BOOK.lock() = Book::default();
}

/// Allow `what` for the site tab `tab` shows. `origin` is what the user was shown while choosing.
#[tauri::command]
pub(crate) async fn site_grant(app: AppHandle, state: State<'_, AppState>, tab: String, origin: String, what: Want, minutes: Option<u32>) -> CmdResult<()> {
    if minutes.is_some_and(|m| m == 0 || m > MAX_MINUTES) {
        return Err(CmdError::new("invalid_input", "invalid duration"));
    }
    if state.vault.lock().is_none() {
        return Err(CmdError::new("locked", "the vault is locked"));
    }
    let (page, scope) = state.panes.standing(&tab).ok_or_else(|| CmdError::new("not_found", "no such page"))?;
    if origin_of(&page).as_deref() != Some(origin.as_str()) {
        return Err(CmdError::new("moved", "the page has moved to another site"));
    }
    let id = SERIAL.fetch_add(1, Ordering::SeqCst);
    let until = minutes.map(|m| now_ms() + u64::from(m) * 60_000);
    {
        let mut book = BOOK.lock();
        // A new choice replaces the old one, which may already be in use.
        let pages = book.end(|g| g.what == what && g.origin == origin && g.scope == scope);
        book.asked.retain(|(_, o, w)| *o != origin || *w != what);
        book.grants.push(Grant { id, origin, what, until, used: None, scope, pages });
    }
    if let Some(minutes) = minutes {
        end_later(&app, id, Duration::from_secs(u64::from(minutes) * 60));
    }
    tell(&app, Vec::new());
    Ok(())
}

fn end_later(app: &AppHandle, id: u32, wait: Duration) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        let known = BOOK.lock().grants.iter().any(|g| g.id == id);
        if known {
            let pages = BOOK.lock().end(|g| g.id == id);
            let _ = close_pages(&app, pages);
        }
    });
}

#[tauri::command]
pub(crate) async fn site_grant_end(app: AppHandle, id: u32) -> CmdResult<()> {
    let pages = BOOK.lock().end(|g| g.id == id);
    tauri::async_runtime::spawn_blocking(move || close_pages(&app, pages)).await.map_err(CmdError::internal)?
}

/// Leave the Shield off for one site for `minutes`; 0 puts it back at once.
#[tauri::command]
pub(crate) async fn shield_pause(state: State<'_, AppState>, url: String, minutes: u32) -> CmdResult<Option<u64>> {
    if minutes > MAX_MINUTES || !panes::is_page_url(&url) {
        return Err(CmdError::new("invalid_input", "invalid site or duration"));
    }
    if state.vault.lock().is_none() {
        return Err(CmdError::new("locked", "the vault is locked"));
    }
    if minutes == 0 {
        state.shield.resume(Some(&url));
        return Ok(None);
    }
    let until = now_ms() + u64::from(minutes) * 60_000;
    state.shield.pause(&url, until);
    Ok(Some(until))
}

#[derive(Serialize)]
pub(crate) struct Kept {
    cookies: usize,
    /// Bytes kept by the origin on screen: what the engine counts, and the plain key-value store it leaves out.
    bytes: u64,
}

/// The page of `tab`, its site and its account, if what it keeps can be told apart and wiped.
fn keeper(state: &AppState, tab: &str) -> CmdResult<(String, String, String)> {
    let refuse = || CmdError::new("not_available", "this page keeps nothing past its tab");
    let (page, container) = state.panes.everyday(tab).ok_or_else(refuse)?;
    let key = privacy::site_key(&page).ok_or_else(refuse)?;
    Ok((page, key, container))
}

#[tauri::command]
pub(crate) async fn site_kept(app: AppHandle, state: State<'_, AppState>, tab: String) -> CmdResult<Kept> {
    let (page, key, _) = keeper(&state, &tab)?;
    tauri::async_runtime::spawn_blocking(move || {
        let wv = panes::webview(&app, &tab).ok_or_else(|| CmdError::new("not_found", "no such page"))?;
        let cookies = crate::shred::cookies_of(&wv, &key)?;
        let origin = origin_of(&page).unwrap_or_default();
        let usage = tools::devtools(&wv, "Storage.getUsageAndQuota", serde_json::json!({ "origin": origin }).to_string())?;
        let usage: serde_json::Value = serde_json::from_str(&usage).map_err(CmdError::internal)?;
        let store = serde_json::json!({ "storageId": { "securityOrigin": origin, "isLocalStorage": true } });
        let store: serde_json::Value = serde_json::from_str(&tools::devtools(&wv, "DOMStorage.getDOMStorageItems", store.to_string())?).map_err(CmdError::internal)?;
        let texts: usize = store["entries"].as_array().into_iter().flatten().flat_map(|row| row.as_array().into_iter().flatten()).filter_map(|t| t.as_str()).map(str::len).sum();
        Ok(Kept { cookies, bytes: usage["usage"].as_f64().unwrap_or(0.0) as u64 + texts as u64 })
    })
    .await
    .map_err(CmdError::internal)?
}

/// Remove what the site of `tab` keeps in that tab's account. Its open pages are closed first,
/// so that they cannot write anything back; the interface opens them again.
#[tauri::command]
pub(crate) async fn site_wipe(app: AppHandle, state: State<'_, AppState>, tab: String) -> CmdResult<Vec<String>> {
    let (_, key, container) = keeper(&state, &tab)?;
    let (open, seen) = state.panes.of_site(&key, &container);
    tauri::async_runtime::spawn_blocking(move || {
        panes::reset(&app, &app.state::<AppState>(), Some(open.clone()))?;
        crate::shred::wipe(&app, &[key], &container, &seen)?;
        Ok(open)
    })
    .await
    .map_err(CmdError::internal)?
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGE: &str = "https://call.example/room";

    fn grant(book: &mut Book, until: Option<u64>) {
        book.grants.push(Grant { id: 1, origin: "https://call.example".into(), what: Want::Camera, until, used: None, scope: String::new(), pages: Vec::new() });
    }

    #[test]
    fn a_request_is_refused_and_told_once() {
        let mut b = Book::default();
        assert_eq!(b.judge("a", PAGE, "", PAGE, Want::Camera, 0), Answer::Tell);
        assert_eq!(b.judge("a", PAGE, "", PAGE, Want::Camera, 0), Answer::Refuse);
        assert_eq!(b.judge("a", PAGE, "", PAGE, Want::Microphone, 0), Answer::Tell);
        assert_eq!(b.judge("b", PAGE, "", PAGE, Want::Camera, 0), Answer::Tell);
    }

    #[test]
    fn a_grant_holds_for_its_site_account_kind_and_time_only() {
        let mut b = Book::default();
        grant(&mut b, Some(100));
        assert_eq!(b.judge("a", PAGE, "", "https://call.example/", Want::Camera, 99), Answer::Allow);
        assert_ne!(b.judge("a", PAGE, "", PAGE, Want::Camera, 100), Answer::Allow);
        assert_ne!(b.judge("a", PAGE, "", PAGE, Want::Microphone, 0), Answer::Allow);
        assert_ne!(b.judge("a", PAGE, "work", PAGE, Want::Camera, 0), Answer::Allow);
        assert_ne!(b.judge("a", "http://call.example/", "", "http://call.example/", Want::Camera, 0), Answer::Allow);
        assert_ne!(b.judge("a", "https://x.call.example/", "", "https://x.call.example/", Want::Camera, 0), Answer::Allow);
    }

    #[test]
    fn something_embedded_cannot_use_or_ask() {
        let mut b = Book::default();
        grant(&mut b, None);
        assert_eq!(b.judge("a", PAGE, "", "https://ads.example/", Want::Camera, 0), Answer::Refuse);
        assert_eq!(b.judge("a", "https://news.example/", "", PAGE, Want::Camera, 0), Answer::Refuse);
        assert!(b.asked.is_empty());
    }

    #[test]
    fn ending_a_grant_names_the_pages_that_used_it() {
        let mut b = Book::default();
        grant(&mut b, None);
        b.judge("a", PAGE, "", PAGE, Want::Camera, 5);
        b.judge("a", PAGE, "", PAGE, Want::Camera, 6);
        b.judge("b", PAGE, "", PAGE, Want::Camera, 7);
        assert_eq!(b.grants[0].used, Some(7));
        assert_eq!(b.end(|g| g.id == 1), ["a", "b"]);
        assert!(b.grants.is_empty());
    }
}
