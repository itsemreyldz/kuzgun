//! The moving wizard: bookmarks and open tabs read from other browsers on this
//! PC, and saved logins from a CSV file the user exports and picks. Nothing of
//! the other browser is changed, and its password store is never opened.

use std::path::{Path, PathBuf};

use core_vault::{
    browser_move::{self, OpenTab},
    import::{self, ImportReport, Imported},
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

#[derive(Debug, Serialize)]
pub struct ImportSource {
    id: &'static str,
    name: &'static str,
    bookmarks: usize,
    tabs: usize,
}

#[tauri::command]
pub async fn import_sources(state: State<'_, AppState>) -> CmdResult<Vec<ImportSource>> {
    let Some(roots) = roots() else { return Ok(Vec::new()) };
    // Only web addresses can be brought over, so only they are counted.
    let web = |i: &Imported| i.url.starts_with("https://") || i.url.starts_with("http://");
    Ok(all_ids()
        .filter_map(|id| read(&roots, id, &state.data_dir))
        .map(|(id, name, bookmarks, tabs)| ImportSource { id, name, bookmarks: bookmarks.iter().filter(|i| web(i)).count(), tabs: tabs.len() })
        .filter(|s| s.bookmarks + s.tabs > 0)
        .collect())
}

#[derive(Serialize)]
pub struct ImportResult {
    report: ImportReport,
    view: VaultView,
}

#[tauri::command]
pub async fn import_bookmarks(state: State<'_, AppState>, sources: Vec<String>) -> CmdResult<ImportResult> {
    let roots = roots().ok_or_else(|| CmdError::new("not_found", "no browser data"))?;
    let found: Vec<_> = all_ids().filter(|id| sources.iter().any(|s| s == id)).filter_map(|id| read(&roots, id, &state.data_dir)).collect();
    let (report, view) = state.edit(|data| {
        let mut total = ImportReport::default();
        for (_, name, items, _) in &found {
            total.absorb(import::merge(data, name, items, crate::now_ms()));
        }
        Ok(total)
    })?;
    Ok(ImportResult { report, view })
}

/// The pages the chosen browsers have open.
#[tauri::command]
pub async fn import_tabs(state: State<'_, AppState>, sources: Vec<String>) -> CmdResult<Vec<OpenTab>> {
    state.with_vault(|_| Ok(()))?;
    let Some(roots) = roots() else { return Ok(Vec::new()) };
    let mut tabs: Vec<OpenTab> =
        all_ids().filter(|id| sources.iter().any(|s| s == id)).filter_map(|id| read(&roots, id, &state.data_dir)).flat_map(|r| r.3).collect();
    tabs.truncate(browser_move::MAX_TABS);
    Ok(tabs)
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
    Ok(Some(ImportResult { report, view }))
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
