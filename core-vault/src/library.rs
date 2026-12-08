//! The user's library inside the vault: bookmarks and folders, browsing
//! history, the saved session and per-site shield exceptions.
//!
//! Everything operates on [`VaultData`]; persisting (and thereby encrypting)
//! is the caller's job through [`crate::Vault::save`].

use crate::migrator::{
    Bookmark, DayCount, DockApp, HistoryEntry, MarkKind, SeenPage, SessionTab, Settings, SyncMark, Theme, VaultData,
};
use crate::shield::registrable_domain;
use crate::{Error, Result};

pub const MAX_BOOKMARKS: usize = 5_000;
pub const MAX_FOLDERS: usize = 100;
pub const MAX_FOLDER_CHARS: usize = 60;
pub const MAX_HISTORY: usize = 2_000;
pub const MAX_SESSION_TABS: usize = 64;
pub const MAX_SYNC_MARKS: usize = 20_000;
const MAX_TITLE_CHARS: usize = 200;
const MAX_TAG_LEN: usize = 24;

// ───────────────────────────── search ─────────────────────────────

/// Case- and diacritic-insensitive form for matching Turkish text:
/// `İstanbul`, `ISTANBUL` and `istanbul` are all the same word.
pub fn fold(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            'İ' | 'I' | 'ı' | 'î' | 'Î' => out.push('i'),
            'Ş' | 'ş' => out.push('s'),
            'Ç' | 'ç' => out.push('c'),
            'Ğ' | 'ğ' => out.push('g'),
            'Ö' | 'ö' => out.push('o'),
            'Ü' | 'ü' | 'û' | 'Û' => out.push('u'),
            'â' | 'Â' => out.push('a'),
            c => out.extend(c.to_lowercase()),
        }
    }
    out
}

/// `true` if every whitespace-separated term of `query` occurs in some field.
pub fn matches_query(query: &str, fields: &[&str]) -> bool {
    let hay = fold(&fields.join("\n"));
    fold(query).split_whitespace().all(|term| hay.contains(term))
}

/// Bookmarks matching `query` (title, address or folder), in stored order.
pub fn search_bookmarks<'a>(data: &'a VaultData, query: &str) -> Vec<&'a Bookmark> {
    data.bookmarks
        .iter()
        .filter(|b| matches_query(query, &[&b.title, &b.url, &b.folder]))
        .collect()
}

// ───────────────────────────── sync bookkeeping ─────────────────────────────

/// Record that `key` was removed (or brought back) at `at`; one mark per thing.
pub(crate) fn mark(data: &mut VaultData, kind: MarkKind, key: &str, at: u64, deleted: bool) {
    data.sync_marks.retain(|m| !(m.kind == kind && m.key == key));
    data.sync_marks.push(SyncMark { kind, key: key.to_string(), at, deleted });
    if data.sync_marks.len() > MAX_SYNC_MARKS {
        if let Some(oldest) = (0..data.sync_marks.len()).min_by_key(|&i| data.sync_marks[i].at) {
            data.sync_marks.remove(oldest);
        }
    }
}

/// The settings that mean the same on every device.
pub(crate) fn portable_settings(s: &Settings) -> Settings {
    Settings {
        auto_update: true,
        dpi_optimize: false,
        extensions_enabled: false,
        ..s.clone()
    }
}

/// Store new settings, noting the time if something that syncs changed.
pub fn apply_settings(data: &mut VaultData, settings: Settings, now_ms: u64) {
    if portable_settings(&settings) != portable_settings(&data.settings) {
        data.settings_updated_ms = now_ms;
    }
    data.settings = settings;
}

pub fn apply_theme(data: &mut VaultData, theme: Theme, now_ms: u64) {
    if theme != data.theme {
        data.theme_updated_ms = now_ms;
    }
    data.theme = theme;
}

// ───────────────────────────── bookmarks & folders ─────────────────────────────

pub(crate) fn folder_name(raw: &str) -> Result<String> {
    let name = raw.trim();
    if name.is_empty() || name.chars().count() > MAX_FOLDER_CHARS || name.chars().any(char::is_control) {
        return Err(Error::InvalidInput("folder name must be 1-60 visible characters"));
    }
    Ok(name.to_string())
}

/// Create `name` unless an equal folder (case-insensitive) exists; returns the stored spelling.
pub fn create_folder(data: &mut VaultData, name: &str, now_ms: u64) -> Result<String> {
    let name = folder_name(name)?;
    if let Some(existing) = data.folders.iter().find(|f| fold(f) == fold(&name)) {
        return Ok(existing.clone());
    }
    if data.folders.len() >= MAX_FOLDERS {
        return Err(Error::InvalidInput("too many folders"));
    }
    data.folders.push(name.clone());
    // Dated, so a deletion made earlier on another device does not take it away.
    mark(data, MarkKind::Folder, &fold(&name), now_ms, false);
    Ok(name)
}

pub fn rename_folder(data: &mut VaultData, from: &str, to: &str, now_ms: u64) -> Result<()> {
    let to = folder_name(to)?;
    let index = data
        .folders
        .iter()
        .position(|f| f == from)
        .ok_or(Error::InvalidInput("folder not found"))?;
    if data.folders.iter().enumerate().any(|(i, f)| i != index && fold(f) == fold(&to)) {
        return Err(Error::InvalidInput("a folder with that name exists"));
    }
    data.folders[index] = to.clone();
    for b in data.bookmarks.iter_mut().filter(|b| b.folder == from) {
        b.folder = to.clone();
        b.updated_ms = now_ms;
    }
    if fold(from) != fold(&to) {
        mark(data, MarkKind::Folder, &fold(from), now_ms, true);
        mark(data, MarkKind::Folder, &fold(&to), now_ms, false);
    }
    Ok(())
}

/// Delete a folder; its bookmarks move to the top level rather than vanish.
pub fn remove_folder(data: &mut VaultData, name: &str, now_ms: u64) {
    let before = data.folders.len();
    data.folders.retain(|f| f != name);
    if data.folders.len() != before {
        mark(data, MarkKind::Folder, &fold(name), now_ms, true);
    }
    for b in data.bookmarks.iter_mut().filter(|b| b.folder == name) {
        b.folder.clear();
        b.updated_ms = now_ms;
    }
}

fn resolve_folder(data: &mut VaultData, folder: &str, now_ms: u64) -> Result<String> {
    if folder.trim().is_empty() {
        Ok(String::new())
    } else {
        create_folder(data, folder, now_ms)
    }
}

/// Save a page. Bookmarking an address twice updates the existing entry.
pub fn add_bookmark(data: &mut VaultData, title: &str, url: &str, folder: &str, now_ms: u64) -> Result<String> {
    let mut fresh = Bookmark::checked(title, url, now_ms)?;
    fresh.folder = resolve_folder(data, folder, now_ms)?;
    if let Some(existing) = data.bookmarks.iter_mut().find(|b| b.url == fresh.url) {
        if (&existing.title, &existing.folder) != (&fresh.title, &fresh.folder) {
            existing.title = fresh.title;
            existing.folder = fresh.folder;
            existing.updated_ms = now_ms;
        }
        return Ok(existing.id.clone());
    }
    if data.bookmarks.len() >= MAX_BOOKMARKS {
        return Err(Error::InvalidInput("too many bookmarks"));
    }
    let id = fresh.id.clone();
    data.bookmarks.push(fresh);
    Ok(id)
}

pub fn update_bookmark(data: &mut VaultData, id: &str, title: &str, url: &str, folder: &str, now_ms: u64) -> Result<()> {
    let checked = Bookmark::checked(title, url, 0)?;
    if !data.bookmarks.iter().any(|b| b.id == id) {
        return Err(Error::InvalidInput("bookmark not found"));
    }
    let folder = resolve_folder(data, folder, now_ms)?;
    for b in data.bookmarks.iter_mut().filter(|b| b.id == id) {
        b.updated_ms = now_ms;
        b.title = checked.title.clone();
        b.url = checked.url.clone();
        b.folder = folder.clone();
    }
    Ok(())
}

const MAX_NOTE_CHARS: usize = 500;
/// A 240×150 JPEG is far below this.
const MAX_COVER_LEN: usize = 60_000;
pub const MAX_DOCK_APPS: usize = 4;
const KEPT_DAYS: u32 = 14;
/// Work spaces besides the everyday one.
const SPACES: [&str; 3] = ["work", "research", "game"];
/// Containers kept between sessions (temporary tabs are never saved).
const CONTAINERS: [&str; 3] = ["work", "personal", "shopping"];

/// A cover is a small picture carried inside the address itself, so showing it
/// never asks any server for anything.
pub fn clean_cover(cover: &str) -> Option<&str> {
    if cover.is_empty() {
        return Some(cover);
    }
    let body = ["data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,"]
        .iter()
        .find_map(|prefix| cover.strip_prefix(prefix))?;
    let plain = body.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='));
    (cover.len() <= MAX_COVER_LEN && !body.is_empty() && plain).then_some(cover)
}

pub fn clean_note(note: &str) -> String {
    note.trim().chars().take(MAX_NOTE_CHARS).collect()
}

/// Set the note and cover of a bookmark.
pub fn describe_bookmark(data: &mut VaultData, id: &str, note: &str, cover: &str, now_ms: u64) -> Result<()> {
    let cover = clean_cover(cover).ok_or(Error::InvalidInput("the cover is not a small picture"))?;
    let bookmark =
        data.bookmarks.iter_mut().find(|b| b.id == id).ok_or(Error::InvalidInput("bookmark not found"))?;
    bookmark.note = clean_note(note);
    bookmark.cover = cover.to_string();
    bookmark.updated_ms = now_ms;
    Ok(())
}

/// Pin a web app to the left edge. Pinning the same address again renames it.
pub fn dock_add(data: &mut VaultData, title: &str, url: &str) -> Result<()> {
    let checked = Bookmark::checked(title, url, 0)?;
    if let Some(app) = data.dock.iter_mut().find(|a| a.url == checked.url) {
        app.title = checked.title;
        return Ok(());
    }
    if data.dock.len() >= MAX_DOCK_APPS {
        return Err(Error::InvalidInput("the dock is full"));
    }
    data.dock.push(DockApp { url: checked.url, title: checked.title });
    Ok(())
}

pub fn dock_remove(data: &mut VaultData, url: &str) {
    data.dock.retain(|a| a.url != url);
}

pub const MAX_PINS: usize = 12;
pub const MAX_FEEDS: usize = 12;

/// Replace the pinned sites with this ordered list; repeats are dropped.
pub fn set_pins(data: &mut VaultData, pins: &[DockApp]) -> Result<()> {
    let mut out: Vec<DockApp> = Vec::new();
    for pin in pins {
        let checked = Bookmark::checked(&pin.title, &pin.url, 0)?;
        if !out.iter().any(|p| p.url == checked.url) {
            out.push(DockApp { url: checked.url, title: checked.title });
        }
    }
    if out.len() > MAX_PINS {
        return Err(Error::InvalidInput("too many pinned sites"));
    }
    data.pins = out;
    Ok(())
}

pub fn feed_add(data: &mut VaultData, title: &str, url: &str) -> Result<()> {
    let checked = Bookmark::checked(title, url, 0)?;
    if data.feeds.iter().any(|f| f.url == checked.url) {
        return Ok(());
    }
    if data.feeds.len() >= MAX_FEEDS {
        return Err(Error::InvalidInput("too many news feeds"));
    }
    data.feeds.push(DockApp { url: checked.url, title: checked.title });
    Ok(())
}

pub fn feed_remove(data: &mut VaultData, url: &str) {
    data.feeds.retain(|f| f.url != url);
}

/// Add `blocked` requests to the total of `day`; older days fall away.
pub fn count_blocked(data: &mut VaultData, day: u32, blocked: u64) {
    if blocked == 0 {
        return;
    }
    match data.blocked_days.iter_mut().find(|d| d.day == day) {
        Some(d) => d.blocked = d.blocked.saturating_add(blocked),
        None => data.blocked_days.push(DayCount { day, blocked }),
    }
    data.blocked_days.retain(|d| d.day.saturating_add(KEPT_DAYS) > day);
}

/// Blocked requests on `from` and later.
pub fn blocked_since(data: &VaultData, from: u32) -> u64 {
    data.blocked_days.iter().filter(|d| d.day >= from).map(|d| d.blocked).sum()
}

pub fn remove_bookmark(data: &mut VaultData, id: &str, now_ms: u64) {
    let before = data.bookmarks.len();
    data.bookmarks.retain(|b| b.id != id);
    if data.bookmarks.len() != before {
        mark(data, MarkKind::Bookmark, id, now_ms, true);
    }
}

// ───────────────────────────── history ─────────────────────────────

fn is_web_url(url: &str) -> bool {
    url.len() <= 2048
        && url::Url::parse(url)
            .map(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
            .unwrap_or(false)
}

fn clip_title(title: &str) -> String {
    title.trim().chars().take(MAX_TITLE_CHARS).collect()
}

/// Record a visit, newest first. Returns the stored entry, or `None` when the
/// address is not a web page or history is switched off.
pub fn record_visit(data: &mut VaultData, url: &str, title: &str, now_ms: u64) -> Option<HistoryEntry> {
    if !data.settings.save_history || !is_web_url(url) {
        return None;
    }
    let mut entry = match data.history.iter().position(|h| h.url == url) {
        Some(i) => data.history.remove(i),
        None => HistoryEntry { url: url.to_string(), title: String::new(), last_visit_ms: 0, visits: 0 },
    };
    let title = clip_title(title);
    if !title.is_empty() {
        entry.title = title;
    }
    // A reload or a late title within a few seconds is the same visit.
    if now_ms.saturating_sub(entry.last_visit_ms) > 10_000 {
        entry.visits = entry.visits.saturating_add(1);
    }
    entry.last_visit_ms = now_ms;
    data.history.insert(0, entry.clone());
    data.history.truncate(MAX_HISTORY);
    Some(entry)
}

/// Pages whose content is remembered to mark what is new.
const MAX_SEEN_PAGES: usize = 60;
const MAX_SEEN_MARKS: usize = 300;

/// Remember the paragraphs `url` shows now. Answers the ones shown last time when
/// marking the difference makes sense: the page was seen before, something was
/// added, and most of it is still the same page.
pub fn remember_page(data: &mut VaultData, url: &str, mut marks: Vec<u32>) -> Option<Vec<u32>> {
    marks.truncate(MAX_SEEN_MARKS);
    if marks.is_empty() || !is_web_url(url) {
        return None;
    }
    let old = data.seen.iter().position(|p| p.url == url).map(|i| data.seen.remove(i).marks);
    let answer = old.filter(|old| {
        let known: std::collections::HashSet<u32> = old.iter().copied().collect();
        let added = marks.iter().filter(|m| !known.contains(m)).count();
        added > 0 && added * 2 <= marks.len()
    });
    data.seen.insert(0, SeenPage { url: url.to_string(), marks });
    data.seen.truncate(MAX_SEEN_PAGES);
    answer
}

pub fn remove_history(data: &mut VaultData, url: &str) {
    data.seen.retain(|p| p.url != url);
    data.history.retain(|h| h.url != url);
}

// ───────────────────────────── session ─────────────────────────────

fn valid_tag(tag: &str) -> bool {
    !tag.is_empty() && tag.len() <= MAX_TAG_LEN && tag.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
}

/// Replace the saved session. Non-web entries are dropped, not rejected.
pub fn set_session(data: &mut VaultData, tabs: Vec<SessionTab>) {
    data.session = tabs
        .into_iter()
        .filter(|t| is_web_url(&t.url))
        .take(MAX_SESSION_TABS)
        .map(|t| SessionTab {
            title: clip_title(&t.title),
            tag: t.tag.filter(|g| valid_tag(g)),
            space: if SPACES.contains(&t.space.as_str()) { t.space } else { String::new() },
            container: if CONTAINERS.contains(&t.container.as_str()) { t.container } else { String::new() },
            ..t
        })
        .collect();
}

// ───────────────────────────── per-site shield ─────────────────────────────

/// The registrable domain (`news.example.co.uk` → `example.co.uk`) of a web URL.
pub fn site_of(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    parsed.host_str().map(|h| registrable_domain(h).to_string())
}

/// Switch the shield on or off for the site of `url`; returns the site.
pub fn set_site_shield(data: &mut VaultData, url: &str, enabled: bool, now_ms: u64) -> Result<String> {
    let site = site_of(url).ok_or(Error::InvalidInput("not a web page"))?;
    data.shield_exceptions.retain(|s| s != &site);
    if !enabled {
        data.shield_exceptions.push(site.clone());
    }
    mark(data, MarkKind::ShieldException, &site, now_ms, enabled);
    Ok(site)
}

#[cfg(test)]
mod card_tests {
    use super::*;

    #[test]
    fn a_cover_is_only_ever_a_small_inline_picture() {
        let mut data = VaultData::default();
        let id = add_bookmark(&mut data, "Kuzgun", "https://a.example/", "", 1).unwrap();
        describe_bookmark(&mut data, &id, "  okunacak  ", "data:image/jpeg;base64,/9j/4AAQ", 2).unwrap();
        assert_eq!((data.bookmarks[0].note.as_str(), data.bookmarks[0].updated_ms), ("okunacak", 2));
        for bad in ["https://tracker.example/x.png", "data:text/html;base64,AAAA", "data:image/png;base64,\"><script>"] {
            assert!(describe_bookmark(&mut data, &id, "", bad, 3).is_err(), "{bad}");
        }
        let huge = format!("data:image/png;base64,{}", "A".repeat(70_000));
        assert!(describe_bookmark(&mut data, &id, "", &huge, 3).is_err());
        // Saving the same page again keeps the card.
        add_bookmark(&mut data, "Yeni ad", "https://a.example/", "", 4).unwrap();
        assert_eq!(data.bookmarks[0].note, "okunacak");
        assert!(describe_bookmark(&mut data, "yok", "", "", 5).is_err());
    }

    #[test]
    fn the_dock_holds_four_web_apps() {
        let mut data = VaultData::default();
        for n in 0..MAX_DOCK_APPS {
            dock_add(&mut data, "Uygulama", &format!("https://{n}.example/")).unwrap();
        }
        assert!(dock_add(&mut data, "Beşinci", "https://5.example/").is_err());
        assert!(dock_add(&mut data, "Dosya", "file:///c:/x").is_err());
        dock_add(&mut data, "Yeni ad", "https://0.example/").unwrap();
        assert_eq!(data.dock[0].title, "Yeni ad");
        dock_remove(&mut data, "https://0.example/");
        assert_eq!(data.dock.len(), 3);
    }

    #[test]
    fn a_saved_tab_remembers_only_a_known_work_space() {
        let mut data = VaultData::default();
        let tab = |space: &str| SessionTab {
            url: "https://a.example/".into(),
            title: "A".into(),
            pinned: false,
            tag: None,
            space: space.into(),
            container: String::new(),
        };
        set_session(&mut data, vec![tab("work"), tab("ghost"), tab("yok"), tab("")]);
        let kept: Vec<&str> = data.session.iter().map(|t| t.space.as_str()).collect();
        assert_eq!(kept, ["work", "", "", ""]);
    }

    #[test]
    fn the_week_adds_up_and_old_days_fall_away() {
        let mut data = VaultData::default();
        count_blocked(&mut data, 100, 5);
        count_blocked(&mut data, 100, 2);
        count_blocked(&mut data, 106, 1);
        count_blocked(&mut data, 106, 0);
        assert_eq!(blocked_since(&data, 100), 8);
        assert_eq!(blocked_since(&data, 101), 1);
        count_blocked(&mut data, 114, 3);
        assert_eq!(data.blocked_days.iter().map(|d| d.day).collect::<Vec<_>>(), [106, 114]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn data() -> VaultData {
        VaultData::default()
    }

    #[test]
    fn folding_is_turkish_aware() {
        assert_eq!(fold("İSTANBUL IŞIK"), "istanbul isik");
        assert!(matches_query("istanbul ışık", &["İstanbul", "Işık"]));
        assert!(matches_query("CAGRI", &["çağrı"]));
        assert!(matches_query("", &["anything"]));
        assert!(!matches_query("istanbul ankara", &["İstanbul"]));
    }

    #[test]
    fn bookmarking_twice_updates_instead_of_duplicating() {
        let mut d = data();
        let a = add_bookmark(&mut d, "A", "https://a.example/", "", 1).unwrap();
        let b = add_bookmark(&mut d, "A2", "https://a.example/", "İş", 2).unwrap();
        assert_eq!(a, b);
        assert_eq!(d.bookmarks.len(), 1);
        assert_eq!((d.bookmarks[0].title.as_str(), d.bookmarks[0].folder.as_str()), ("A2", "İş"));
        assert_eq!(d.folders, ["İş"], "the folder is created on demand");
        assert!(add_bookmark(&mut d, "x", "javascript:1", "", 3).is_err());
    }

    #[test]
    fn bookmarks_can_be_edited_searched_and_removed() {
        let mut d = data();
        let id = add_bookmark(&mut d, "Borsa", "https://borsa.example/", "Finans", 1).unwrap();
        add_bookmark(&mut d, "Haber", "https://haber.example/", "", 2).unwrap();
        assert_eq!(search_bookmarks(&d, "finans").len(), 1);
        assert_eq!(search_bookmarks(&d, "example").len(), 2);
        update_bookmark(&mut d, &id, "Piyasalar", "https://piyasa.example/", "", 3).unwrap();
        assert_eq!(search_bookmarks(&d, "piyasalar")[0].folder, "");
        assert!(update_bookmark(&mut d, "nope", "x", "https://x.example/", "", 3).is_err());
        assert!(update_bookmark(&mut d, &id, "x", "file:///c", "", 3).is_err());
        remove_bookmark(&mut d, &id, 4);
        assert_eq!(d.bookmarks.len(), 1);
    }

    #[test]
    fn folders_rename_and_delete_without_losing_bookmarks() {
        let mut d = data();
        create_folder(&mut d, "  Araştırma ", 1).unwrap();
        assert_eq!(create_folder(&mut d, "ARAŞTIRMA", 1).unwrap(), "Araştırma", "no case duplicates");
        add_bookmark(&mut d, "A", "https://a.example/", "Araştırma", 1).unwrap();
        create_folder(&mut d, "Arşiv", 1).unwrap();
        assert!(rename_folder(&mut d, "Araştırma", "arşiv", 2).is_err());
        rename_folder(&mut d, "Araştırma", "Okuma", 2).unwrap();
        assert_eq!(d.bookmarks[0].folder, "Okuma");
        remove_folder(&mut d, "Okuma", 3);
        assert_eq!(d.folders, ["Arşiv"]);
        assert_eq!((d.bookmarks.len(), d.bookmarks[0].folder.as_str()), (1, ""));
        for bad in ["", "   ", "a\nb", &"x".repeat(61)] {
            assert!(create_folder(&mut d, bad, 1).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn history_is_deduplicated_newest_first_and_bounded() {
        let mut d = data();
        record_visit(&mut d, "https://a.example/", "A", 100_000).unwrap();
        record_visit(&mut d, "https://b.example/", "B", 200_000).unwrap();
        let again = record_visit(&mut d, "https://a.example/", "", 300_000).unwrap();
        assert_eq!((again.visits, again.title.as_str()), (2, "A"), "empty title keeps the old one");
        assert_eq!(d.history[0].url, "https://a.example/");
        assert_eq!(record_visit(&mut d, "https://a.example/", "A!", 301_000).unwrap().visits, 2, "same visit");
        assert_eq!(d.history.len(), 2);
        for bad in ["about:blank", "file:///x", "javascript:1", ""] {
            assert!(record_visit(&mut d, bad, "x", 1).is_none(), "{bad}");
        }
        remove_history(&mut d, "https://a.example/");
        assert_eq!(d.history.len(), 1);
        for i in 0..(MAX_HISTORY + 5) {
            record_visit(&mut d, &format!("https://h.example/{i}"), "h", i as u64);
        }
        assert_eq!(d.history.len(), MAX_HISTORY);

        d.settings.save_history = false;
        assert!(record_visit(&mut d, "https://off.example/", "x", 1).is_none());
    }

    #[test]
    fn session_keeps_only_web_tabs_and_valid_tags() {
        let mut d = data();
        let tab = |url: &str, tag: Option<&str>| SessionTab {
            space: String::new(),
            container: String::new(),
            url: url.into(),
            title: "t".repeat(500),
            pinned: true,
            tag: tag.map(String::from),
        };
        set_session(&mut d, vec![tab("https://a.example/", Some("work")), tab("", None), tab("https://b.example/", Some("<x>"))]);
        assert_eq!(d.session.len(), 2);
        assert_eq!(d.session[0].tag.as_deref(), Some("work"));
        assert_eq!(d.session[1].tag, None);
        assert_eq!(d.session[0].title.chars().count(), 200);
        set_session(&mut d, (0..200).map(|i| tab(&format!("https://x.example/{i}"), None)).collect());
        assert_eq!(d.session.len(), MAX_SESSION_TABS);
    }

    #[test]
    fn changes_are_timestamped_and_deletions_marked() {
        let mut d = data();
        let id = add_bookmark(&mut d, "A", "https://a.example/", "İş", 10).unwrap();
        assert_eq!(d.bookmarks[0].updated_ms, 10);
        add_bookmark(&mut d, "A", "https://a.example/", "İş", 20).unwrap();
        assert_eq!(d.bookmarks[0].updated_ms, 10, "saving the same thing again is not a change");
        update_bookmark(&mut d, &id, "B", "https://a.example/", "İş", 30).unwrap();
        assert_eq!(d.bookmarks[0].updated_ms, 30);
        remove_folder(&mut d, "İş", 40);
        assert_eq!(d.bookmarks[0].updated_ms, 40, "moving out of a folder is a change");
        remove_bookmark(&mut d, &id, 50);
        remove_bookmark(&mut d, "nope", 51);
        set_site_shield(&mut d, "https://a.example/", false, 60).unwrap();
        set_site_shield(&mut d, "https://a.example/", true, 70).unwrap();
        let marks: Vec<(MarkKind, &str, u64, bool)> = d.sync_marks.iter().map(|m| (m.kind, m.key.as_str(), m.at, m.deleted)).collect();
        assert_eq!(
            marks,
            [
                (MarkKind::Folder, "is", 40, true),
                (MarkKind::Bookmark, id.as_str(), 50, true),
                (MarkKind::ShieldException, "a.example", 70, true),
            ]
        );
    }

    #[test]
    fn only_portable_settings_count_as_a_change_to_sync() {
        let mut d = data();
        let mut s = d.settings.clone();
        s.auto_update = false;
        s.dpi_optimize = true;
        s.extensions_enabled = true;
        apply_settings(&mut d, s.clone(), 10);
        assert_eq!(d.settings_updated_ms, 0, "device-only switches stay on the device");
        s.cookie_banners = false;
        apply_settings(&mut d, s, 20);
        assert_eq!(d.settings_updated_ms, 20);
        let same = d.theme.clone();
        apply_theme(&mut d, same, 30);
        assert_eq!(d.theme_updated_ms, 0);
        apply_theme(&mut d, Theme { accent: "#38BDF8".into(), ..Theme::default() }, 40);
        assert_eq!(d.theme_updated_ms, 40);
    }

    #[test]
    fn site_exceptions_use_the_registrable_domain() {
        let mut d = data();
        assert_eq!(set_site_shield(&mut d, "https://www.shop.com.tr/x", false, 1).unwrap(), "shop.com.tr");
        set_site_shield(&mut d, "https://cdn.shop.com.tr/y", false, 2).unwrap();
        assert_eq!(d.shield_exceptions, ["shop.com.tr"]);
        set_site_shield(&mut d, "https://shop.com.tr/", true, 3).unwrap();
        assert!(d.shield_exceptions.is_empty());
        assert!(set_site_shield(&mut d, "about:blank", false, 4).is_err());
    }

    #[test]
    fn only_what_was_added_to_a_known_page_is_worth_marking() {
        let mut d = VaultData::default();
        let url = "https://a.example/news";
        assert_eq!(remember_page(&mut d, url, vec![1, 2, 3]), None, "first visit");
        assert_eq!(remember_page(&mut d, url, vec![1, 2, 3]), None, "nothing new");
        assert_eq!(remember_page(&mut d, url, vec![4, 1, 2, 3]), Some(vec![1, 2, 3]));
        assert_eq!(remember_page(&mut d, url, vec![7, 8, 9]), None, "a different page altogether");
        for i in 0..MAX_SEEN_PAGES + 3 {
            remember_page(&mut d, &format!("https://{i}.example/"), vec![1]);
        }
        assert_eq!(d.seen.len(), MAX_SEEN_PAGES);
        let newest = d.seen[0].url.clone();
        remove_history(&mut d, &newest);
        assert!(d.seen.iter().all(|p| p.url != newest));
        assert!(d.public_view().seen.is_empty());
    }
}
