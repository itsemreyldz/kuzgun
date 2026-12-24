//! The moving wizard: bookmarks and open tabs read from other browsers on this
//! PC or from a bookmark file, and saved logins from a CSV file the user exports
//! and picks. Another browser is read only once the user has named it, nothing of
//! it is changed, and its password store is never opened. What was read waits here
//! until the user has chosen from it.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use core_vault::{
    browser_move::{self, OpenTab},
    import::{self, Added, ImportReport, Imported, Row},
};
use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, State};
use zeroize::Zeroizing;

use crate::{tools, AppState, CmdError, CmdResult, VaultView};

/// `(id, name, profile folder below %LOCALAPPDATA%)`.
const CHROMIUM: [(&str, &str, &[&str]); 3] = [
    ("chrome", "Chrome", &["Google", "Chrome", "User Data"]),
    ("edge", "Edge", &["Microsoft", "Edge", "User Data"]),
    ("brave", "Brave", &["BraveSoftware", "Brave-Browser", "User Data"]),
];
const FIREFOX: (&str, &str) = ("firefox", "Firefox");
/// Below %APPDATA%.
const FIREFOX_PROFILES: [&str; 3] = ["Mozilla", "Firefox", "Profiles"];

/// The CSV file just imported, so the user can have it deleted.
static LAST_CSV: Mutex<Option<PathBuf>> = Mutex::new(None);

/// What was read and is on screen as a preview.
struct Waiting {
    turn: u64,
    sources: Vec<(String, Vec<Imported>)>,
    tabs: Vec<OpenTab>,
}

static WAITING: Mutex<Option<Waiting>> = Mutex::new(None);
/// The last import, for taking it back.
static LAST: Mutex<Option<Added>> = Mutex::new(None);
static TURN: AtomicU64 = AtomicU64::new(1);

/// The vault is locked: nothing read for it stays, nor what an undo would need.
pub(crate) fn forget() {
    *WAITING.lock() = None;
    *LAST.lock() = None;
    *LAST_CSV.lock() = None;
}

struct Roots {
    local: PathBuf,
    roaming: PathBuf,
}

// Test builds only ever see fixtures, never the real browsers on this PC.
#[cfg(feature = "e2e")]
fn roots() -> Option<Roots> {
    let base = PathBuf::from(std::env::var_os("KUZGUN_E2E_IMPORT_ROOT")?);
    Some(Roots { roaming: base.join("Roaming"), local: base })
}

#[cfg(not(feature = "e2e"))]
fn roots() -> Option<Roots> {
    if !cfg!(windows) {
        return None;
    }
    Some(Roots { local: std::env::var_os("LOCALAPPDATA")?.into(), roaming: std::env::var_os("APPDATA")?.into() })
}

fn folders(of: &Path, keep: impl Fn(&str) -> bool) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(of) else { return Vec::new() };
    let mut out: Vec<PathBuf> =
        entries.flatten().filter(|e| e.path().is_dir() && keep(&e.file_name().to_string_lossy())).map(|e| e.path()).collect();
    out.sort();
    out
}

fn chromium_profiles(base: &Path, folder: &[&str]) -> Vec<PathBuf> {
    let user_data = folder.iter().fold(base.to_path_buf(), |p, part| p.join(part));
    folders(&user_data, |name| name == "Default" || name.starts_with("Profile "))
}

fn firefox_profiles(roaming: &Path) -> Vec<PathBuf> {
    folders(&FIREFOX_PROFILES.iter().fold(roaming.to_path_buf(), |p, part| p.join(part)), |_| true)
}

fn read_small(path: &Path, limit: u64) -> Option<Vec<u8>> {
    path.metadata().is_ok_and(|m| m.is_file() && m.len() <= limit).then(|| std::fs::read(path).ok()).flatten()
}

/// Every bookmark of every profile of one Chromium browser.
fn chromium_bookmarks(base: &Path, folder: &[&str]) -> Vec<Imported> {
    chromium_profiles(base, folder)
        .iter()
        .flat_map(|p| [p.join("Bookmarks"), p.join("AccountBookmarks")])
        .filter_map(|f| read_small(&f, import::MAX_FILE_BYTES))
        .filter_map(|bytes| import::parse_chromium(&bytes).ok())
        .flatten()
        .collect()
}

/// Firefox keeps bookmarks beside the history in a database it may have open, so
/// a copy is read and removed at once. Only the bookmark rows are asked for.
fn firefox_bookmarks(roaming: &Path, scratch: &Path) -> Vec<Imported> {
    let mut out = Vec::new();
    for profile in firefox_profiles(roaming) {
        let source = profile.join("places.sqlite");
        if !source.is_file() {
            continue;
        }
        let work = scratch.join("moving-tmp");
        let _ = std::fs::remove_dir_all(&work);
        if std::fs::create_dir_all(&work).is_err() || std::fs::copy(&source, work.join("places.sqlite")).is_err() {
            continue;
        }
        // Recent changes live in the write-ahead log.
        let _ = std::fs::copy(profile.join("places.sqlite-wal"), work.join("places.sqlite-wal"));
        if let Ok(mut found) = bookmarks_in(&work.join("places.sqlite")) {
            out.append(&mut found);
        }
        let _ = std::fs::remove_dir_all(&work);
    }
    out
}

fn bookmarks_in(database: &Path) -> rusqlite::Result<Vec<Imported>> {
    let db = rusqlite::Connection::open(database)?;
    let mut query = db.prepare(
        "SELECT IFNULL(b.title, ''), p.url, CASE WHEN f.parent = 1 THEN '' ELSE IFNULL(f.title, '') END, IFNULL(b.dateAdded, 0)
         FROM moz_bookmarks b JOIN moz_places p ON b.fk = p.id JOIN moz_bookmarks f ON b.parent = f.id
         WHERE b.type = 1 AND f.parent NOT IN (SELECT id FROM moz_bookmarks WHERE guid = 'tags________')
         ORDER BY b.parent, b.position",
    )?;
    let rows = query.query_map([], |r| {
        let added: i64 = r.get(3)?;
        Ok(Imported { title: r.get(0)?, url: r.get(1)?, folder: r.get(2)?, created_ms: u64::try_from(added / 1000).unwrap_or(0) })
    })?;
    rows.collect()
}

/// The newest session file of each Chromium profile.
fn chromium_tabs(base: &Path, folder: &[&str]) -> Vec<OpenTab> {
    chromium_profiles(base, folder)
        .iter()
        .filter_map(|profile| {
            let newest = std::fs::read_dir(profile.join("Sessions"))
                .ok()?
                .flatten()
                .filter(|e| e.file_name().to_string_lossy().starts_with("Session_"))
                .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())?;
            let bytes = read_small(&newest.path(), browser_move::MAX_SESSION_BYTES)?;
            browser_move::parse_chromium_session(&bytes).ok()
        })
        .flatten()
        .collect()
}

fn firefox_tabs(roaming: &Path) -> Vec<OpenTab> {
    firefox_profiles(roaming)
        .iter()
        .filter_map(|profile| {
            // Written while Firefox runs; the second one when it was closed.
            let file = [profile.join("sessionstore-backups").join("recovery.jsonlz4"), profile.join("sessionstore.jsonlz4")]
                .into_iter()
                .find(|f| f.is_file())?;
            browser_move::parse_firefox_session(&read_small(&file, browser_move::MAX_SESSION_BYTES)?).ok()
        })
        .flatten()
        .collect()
}

/// `(id, name, bookmarks, open tabs)` of one browser.
fn read(roots: &Roots, id: &str, scratch: &Path) -> Option<(&'static str, &'static str, Vec<Imported>, Vec<OpenTab>)> {
    if id == FIREFOX.0 {
        return Some((FIREFOX.0, FIREFOX.1, firefox_bookmarks(&roots.roaming, scratch), firefox_tabs(&roots.roaming)));
    }
    let (id, name, folder) = CHROMIUM.iter().find(|(known, ..)| *known == id)?;
    Some((id, name, chromium_bookmarks(&roots.local, folder), chromium_tabs(&roots.local, folder)))
}

fn all_ids() -> impl Iterator<Item = &'static str> {
    CHROMIUM.iter().map(|(id, ..)| *id).chain([FIREFOX.0])
}

#[derive(Debug, PartialEq, Serialize)]
pub struct ImportSource {
    id: &'static str,
    name: &'static str,
}

/// Browsers with a profile on this PC. Only their folders are looked for; no file is opened.
fn present(roots: &Roots) -> Vec<ImportSource> {
    let mut out: Vec<ImportSource> = CHROMIUM
        .iter()
        .filter(|(_, _, folder)| !chromium_profiles(&roots.local, folder).is_empty())
        .map(|(id, name, _)| ImportSource { id, name })
        .collect();
    if !firefox_profiles(&roots.roaming).is_empty() {
        out.push(ImportSource { id: FIREFOX.0, name: FIREFOX.1 });
    }
    out
}

#[tauri::command]
pub async fn import_sources() -> CmdResult<Vec<ImportSource>> {
    Ok(roots().map(|r| present(&r)).unwrap_or_default())
}

#[derive(Serialize)]
pub struct ImportPreview {
    /// Names what was read, so that a choice never applies to something else.
    turn: u64,
    rows: Vec<Row>,
    tabs: usize,
    /// How many more bookmarks the vault can hold.
    room: usize,
}

fn offer(state: &AppState, sources: Vec<(String, Vec<Imported>)>, mut tabs: Vec<OpenTab>) -> CmdResult<ImportPreview> {
    tabs.truncate(browser_move::MAX_TABS);
    let turn = TURN.fetch_add(1, Ordering::Relaxed);
    state.with_vault(|v| {
        let rows = import::preview(v.data(), &sources);
        let answer = ImportPreview { turn, rows, tabs: tabs.len(), room: import::room(v.data()) };
        // Kept while the vault is held: a lock right now forgets it again.
        *WAITING.lock() = Some(Waiting { turn, sources, tabs });
        Ok(answer)
    })
}

/// Read the browsers the user chose, and say what importing them would do.
#[tauri::command]
pub async fn import_preview(state: State<'_, AppState>, sources: Vec<String>) -> CmdResult<ImportPreview> {
    state.with_vault(|_| Ok(()))?;
    let roots = roots().ok_or_else(|| CmdError::new("not_found", "no browser data"))?;
    let mut found = Vec::new();
    let mut tabs = Vec::new();
    for id in all_ids().filter(|id| sources.iter().any(|s| s == id)) {
        if let Some((_, name, items, mut open)) = read(&roots, id, &state.data_dir) {
            found.push((name.to_string(), items));
            tabs.append(&mut open);
        }
    }
    offer(&state, found, tabs)
}

/// The same for a bookmark file the user picks; `None` if the window was closed.
#[tauri::command]
pub async fn import_preview_file(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Option<ImportPreview>> {
    state.with_vault(|_| Ok(()))?;
    let name = core_vault::lang::tr("Yer imi dosyası");
    let Some(path) = tools::pick_file(&app, name, &["html", "htm"]).await else { return Ok(None) };
    let bytes = read_small(&path, import::MAX_FILE_BYTES).ok_or_else(|| CmdError::new("invalid_input", "the file cannot be read or is too large"))?;
    let items = import::parse_html(&bytes).map_err(|e| CmdError::new("invalid_input", e.to_string()))?;
    offer(&state, vec![(name.to_string(), items)], Vec::new()).map(Some)
}

#[derive(Serialize)]
pub struct ImportResult {
    report: ImportReport,
    view: VaultView,
    tabs: Vec<OpenTab>,
}

/// Import the chosen rows of the preview `turn`.
#[tauri::command]
pub async fn import_apply(state: State<'_, AppState>, turn: u64, rows: Vec<usize>, tabs: bool) -> CmdResult<ImportResult> {
    let waiting = {
        let mut held = WAITING.lock();
        held.take_if(|w| w.turn == turn).ok_or_else(|| CmdError::new("not_found", "this preview is no longer open"))?
    };
    let chosen: std::collections::HashSet<usize> = rows.into_iter().collect();
    let mut added = Added::default();
    let (report, view) = state.edit(|data| {
        let mut total = ImportReport::default();
        let mut at = 0;
        let now = crate::now_ms();
        for (name, items) in &waiting.sources {
            let some: Vec<Imported> = items.iter().enumerate().filter(|(i, _)| chosen.contains(&(at + i))).map(|(_, x)| x.clone()).collect();
            at += items.len();
            total.absorb(import::merge(data, name, &some, now, &mut added));
        }
        Ok(total)
    })?;
    *LAST.lock() = (report.added > 0).then_some(added);
    Ok(ImportResult { report, view, tabs: if tabs { waiting.tabs } else { Vec::new() } })
}

/// The preview was closed: nothing read for it is kept.
#[tauri::command]
pub fn import_cancel() {
    *WAITING.lock() = None;
}

#[derive(Serialize)]
pub struct ImportUndone {
    removed: usize,
    view: VaultView,
}

/// Take the last import back, except what the user has changed since.
#[tauri::command]
pub async fn import_undo(state: State<'_, AppState>) -> CmdResult<ImportUndone> {
    let Some(added) = LAST.lock().take() else { return Err(CmdError::new("not_found", "nothing to take back")) };
    let (removed, view) = state.edit(|data| Ok(import::undo(data, &added, crate::now_ms())))?;
    Ok(ImportUndone { removed, view })
}

/// Logins from a CSV export the user picks; `None` if the window was closed.
#[tauri::command]
pub async fn import_passwords_csv(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Option<ImportResult>> {
    state.with_vault(|_| Ok(()))?;
    let Some(path) = tools::pick_file(&app, core_vault::lang::tr("Parola dışa aktarımı"), &["csv"]).await else { return Ok(None) };
    let bytes = Zeroizing::new(
        read_small(&path, browser_move::MAX_CSV_BYTES).ok_or_else(|| CmdError::new("invalid_input", "the file cannot be read or is too large"))?,
    );
    let items = browser_move::parse_logins_csv(&bytes).map_err(|e| CmdError::new("invalid_input", e.to_string()))?;
    let (report, view) = state.edit(|data| Ok(browser_move::merge_logins(data, items, crate::now_ms())))?;
    *LAST_CSV.lock() = Some(path);
    Ok(Some(ImportResult { report, view, tabs: Vec::new() }))
}

/// Delete the export just imported: it holds every password in the clear.
#[tauri::command]
pub fn import_delete_csv() -> CmdResult<bool> {
    let Some(path) = LAST_CSV.lock().take() else { return Ok(false) };
    std::fs::remove_file(path).map_err(CmdError::internal)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("kuzgun-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn reads_every_profile_of_a_browser_and_nothing_else() {
        let base = scratch("import");
        let user_data = base.join("Google").join("Chrome").join("User Data");
        let file = |url: &str| {
            format!(r#"{{"roots":{{"bookmark_bar":{{"type":"folder","children":[{{"type":"url","name":"n","url":"{url}"}}]}}}}}}"#)
        };
        for (profile, url) in [("Default", "https://a.example/"), ("Profile 2", "https://b.example/"), ("Guest Profile", "https://no.example/")] {
            std::fs::create_dir_all(user_data.join(profile)).unwrap();
            std::fs::write(user_data.join(profile).join("Bookmarks"), file(url)).unwrap();
        }
        std::fs::write(user_data.join("Default").join("AccountBookmarks"), file("https://c.example/")).unwrap();
        std::fs::write(user_data.join("Profile 2").join("AccountBookmarks"), "broken").unwrap();

        let urls: Vec<String> = chromium_bookmarks(&base, CHROMIUM[0].2).into_iter().map(|i| i.url).collect();
        assert_eq!(urls, ["https://a.example/", "https://c.example/", "https://b.example/"]);
        assert!(chromium_bookmarks(&base, CHROMIUM[1].2).is_empty(), "Edge is not installed here");
        let roots = Roots { local: base.clone(), roaming: base.join("Roaming") };
        assert_eq!(present(&roots), [ImportSource { id: "chrome", name: "Chrome" }]);
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn reads_firefox_bookmarks_without_tags_and_leaves_no_copy() {
        let base = scratch("firefox");
        let profile = FIREFOX_PROFILES.iter().fold(base.clone(), |p, part| p.join(part)).join("x.default");
        std::fs::create_dir_all(&profile).unwrap();
        let db = rusqlite::Connection::open(profile.join("places.sqlite")).unwrap();
        db.execute_batch(
            "CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT);
             CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, dateAdded INTEGER, guid TEXT);
             INSERT INTO moz_places VALUES (1, 'https://bir.example/'), (2, 'https://iki.example/');
             INSERT INTO moz_bookmarks VALUES (1, 2, NULL, 0, 0, '', 0, 'root________'), (2, 2, NULL, 1, 0, 'toolbar', 0, 'toolbar_____'),
               (3, 2, NULL, 2, 0, 'İş', 0, 'folder'), (4, 2, NULL, 1, 1, 'tags', 0, 'tags________'), (5, 2, NULL, 4, 0, 'etiket', 0, 'tag'),
               (6, 1, 1, 2, 0, 'Bir', 5000000, 'a'), (7, 1, 2, 3, 0, 'İki', 0, 'b'), (8, 1, 1, 5, 0, NULL, 0, 'c');",
        )
        .unwrap();
        drop(db);

        let found = firefox_bookmarks(&base, &base);
        let seen: Vec<(&str, &str, u64)> = found.iter().map(|i| (i.title.as_str(), i.folder.as_str(), i.created_ms)).collect();
        assert_eq!(seen, [("Bir", "", 5000), ("İki", "İş", 0)]);
        assert!(!base.join("moving-tmp").exists());
        let _ = std::fs::remove_dir_all(base);
    }
}
