//! Bookmark import: the JSON file of Chromium-based browsers (Chrome, Edge, Brave) and the HTML
//! file every browser can export.
//!
//! Parsing, previewing and merging are pure; finding the files on disk is the shell's job.

use crate::library::{self, MAX_BOOKMARKS, MAX_FOLDER_CHARS};
use crate::migrator::{Bookmark, VaultData};
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub const MAX_FILE_BYTES: u64 = 32 * 1024 * 1024;
const MAX_DEPTH: usize = 32;
/// Chromium counts microseconds from 1601-01-01; this is the Unix epoch in milliseconds on that scale.
const EPOCH_GAP_MS: u64 = 11_644_473_600_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Imported {
    pub title: String,
    pub url: String,
    /// Name of the closest folder, empty for items directly under a root.
    pub folder: String,
    pub created_ms: u64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportReport {
    pub added: usize,
    /// Addresses that were already bookmarked.
    pub duplicates: usize,
    /// Not a web address (`chrome://`, bookmarklets, …) or over the limit.
    pub skipped: usize,
}

impl ImportReport {
    pub fn absorb(&mut self, other: ImportReport) {
        self.added += other.added;
        self.duplicates += other.duplicates;
        self.skipped += other.skipped;
    }
}

/// Every URL entry of a Chromium `Bookmarks` file, in the browser's order.
pub fn parse_chromium(bytes: &[u8]) -> Result<Vec<Imported>> {
    let root: Value = serde_json::from_slice(bytes)?;
    let roots = root
        .get("roots")
        .and_then(Value::as_object)
        .ok_or(Error::InvalidInput("not a Chromium bookmarks file"))?;
    let mut out = Vec::new();
    // A fixed order, whatever order the file lists them in.
    for key in ["bookmark_bar", "other", "synced"] {
        if let Some(node) = roots.get(key) {
            walk(node, "", 0, &mut out);
        }
    }
    Ok(out)
}

fn walk(node: &Value, folder: &str, depth: usize, out: &mut Vec<Imported>) {
    if depth > MAX_DEPTH {
        return;
    }
    let text = |k: &str| node.get(k).and_then(Value::as_str).unwrap_or_default();
    if text("type") == "url" {
        let added_us: u64 = text("date_added").parse().unwrap_or(0);
        out.push(Imported {
            title: text("name").to_string(),
            url: text("url").to_string(),
            folder: folder.to_string(),
            created_ms: (added_us / 1000).saturating_sub(EPOCH_GAP_MS),
        });
        return;
    }
    // The roots themselves ("Bookmarks bar", "Other") are not folders worth keeping.
    let name = if depth == 0 { "" } else { text("name") };
    for child in node.get("children").and_then(Value::as_array).into_iter().flatten() {
        walk(child, name, depth + 1, out);
    }
}

/// Every link of a bookmark HTML file (the "Netscape" format), in the file's order.
///
/// Such files leave most elements open, so only the tags that matter are looked at.
pub fn parse_html(bytes: &[u8]) -> Result<Vec<Imported>> {
    let text = String::from_utf8_lossy(bytes);
    let mut out = Vec::new();
    // The open lists with their names; a heading names the list that follows it.
    let mut lists: Vec<String> = Vec::new();
    let mut heading = String::new();
    let mut rest = text.as_ref();
    while let Some(start) = rest.find('<') {
        rest = &rest[start + 1..];
        if let Some(comment) = rest.strip_prefix("!--") {
            rest = comment.find("-->").map_or("", |end| &comment[end + 3..]);
            continue;
        }
        let Some(end) = tag_end(rest) else { break };
        let (tag, after) = (&rest[..end], &rest[end + 1..]);
        rest = after;
        let name = tag.split(|c: char| c.is_whitespace()).next().unwrap_or_default().to_ascii_lowercase();
        // Text up to the closing tag, or to the next tag of a file that forgot it.
        let inner = || plain(&after[..after.find('<').unwrap_or(after.len())]);
        match name.as_str() {
            // The toolbar itself is not a folder worth keeping, as in the JSON file.
            "h3" => heading = if attribute(tag, "personal_toolbar_folder").is_some() { String::new() } else { inner() },
            "dl" => {
                if lists.len() >= MAX_DEPTH {
                    return Err(Error::InvalidInput("too many nested folders"));
                }
                lists.push(std::mem::take(&mut heading));
            }
            "/dl" => {
                lists.pop();
            }
            "a" => {
                let Some(url) = attribute(tag, "href") else { continue };
                let added: u64 = attribute(tag, "add_date").and_then(|d| d.trim().parse().ok()).unwrap_or(0);
                out.push(Imported {
                    title: inner(),
                    url: url.trim().to_string(),
                    folder: lists.last().cloned().unwrap_or_default(),
                    // Whole seconds; anything longer than that is not a date of this format.
                    created_ms: if added < 100_000_000_000 { added * 1000 } else { 0 },
                });
            }
            _ => {}
        }
    }
    if out.is_empty() {
        return Err(Error::InvalidInput("no bookmarks in this file"));
    }
    Ok(out)
}

/// Where the tag ends: the first `>` outside quotes.
fn tag_end(text: &str) -> Option<usize> {
    let mut quote = None;
    for (i, c) in text.char_indices() {
        match (quote, c) {
            (Some(q), _) if q == c => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => quote = Some(c),
            (None, '>') => return Some(i),
            _ => {}
        }
    }
    None
}

fn attribute(tag: &str, wanted: &str) -> Option<String> {
    let mut rest = tag.split_once(|c: char| c.is_whitespace())?.1;
    loop {
        rest = rest.trim_start();
        let end = rest.find(|c: char| c == '=' || c.is_whitespace()).unwrap_or(rest.len());
        if end == 0 {
            return None;
        }
        let name = &rest[..end];
        rest = rest[end..].trim_start();
        let mut value = "";
        if let Some(after) = rest.strip_prefix('=') {
            let after = after.trim_start();
            let quote = after.chars().next().filter(|c| matches!(c, '"' | '\''));
            let (body, stop) = match quote {
                Some(q) => (&after[1..], after[1..].find(q)),
                None => (after, after.find(char::is_whitespace)),
            };
            let stop = stop.unwrap_or(body.len());
            value = &body[..stop];
            rest = &body[(stop + usize::from(quote.is_some())).min(body.len())..];
        }
        if name.eq_ignore_ascii_case(wanted) {
            return Some(plain(value));
        }
    }
}

/// Text without its character references.
fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at + 1..];
        let known = rest.char_indices().take(12).find(|(_, c)| *c == ';').and_then(|(end, _)| {
            let name = &rest[..end];
            let c = match name {
                "amp" => '&',
                "lt" => '<',
                "gt" => '>',
                "quot" => '"',
                "apos" => '\'',
                "nbsp" => ' ',
                _ => {
                    let number = name.strip_prefix('#')?;
                    let code = match number.strip_prefix(['x', 'X']) {
                        Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                        None => number.parse().ok()?,
                    };
                    char::from_u32(code)?
                }
            };
            Some((c, end))
        });
        match known {
            Some((c, end)) => {
                out.push(c);
                rest = &rest[end + 1..];
            }
            None => out.push('&'),
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

/// What would become of one entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Fate {
    New,
    /// Already bookmarked here.
    Have,
    /// A second time in what is being imported.
    Twice,
    /// Not a web address.
    Unusable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Row {
    pub title: String,
    pub url: String,
    /// The folder it would go into.
    pub folder: String,
    pub fate: Fate,
    /// Title of the bookmark that has this address already.
    pub existing: Option<String>,
}

/// What importing `sources` would do, entry by entry and in their order. Nothing is changed.
pub fn preview(data: &VaultData, sources: &[(String, Vec<Imported>)]) -> Vec<Row> {
    let mut have: HashMap<&str, &str> = data.bookmarks.iter().map(|b| (b.url.as_str(), b.title.as_str())).collect();
    have.reserve(sources.iter().map(|s| s.1.len()).sum());
    let mut seen: HashSet<String> = HashSet::new();
    let mut rows = Vec::new();
    for (source, items) in sources {
        for item in items {
            let folder = folder_label(source, &item.folder);
            let row = match Bookmark::checked(&item.title, &item.url, item.created_ms) {
                Err(_) => Row { title: clip(&item.title), url: clip(&item.url), folder, fate: Fate::Unusable, existing: None },
                Ok(b) => {
                    let existing = have.get(b.url.as_str()).map(|t| (*t).to_string());
                    let fate = match existing {
                        Some(_) => Fate::Have,
                        None if !seen.insert(b.url.clone()) => Fate::Twice,
                        None => Fate::New,
                    };
                    Row { title: b.title, url: b.url, folder, fate, existing }
                }
            };
            rows.push(row);
        }
    }
    rows
}

/// A script address can be very long, and it is only shown.
fn clip(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).take(120).collect()
}

/// How many more bookmarks fit.
pub fn room(data: &VaultData) -> usize {
    MAX_BOOKMARKS.saturating_sub(data.bookmarks.len())
}

/// What an import put into the vault, for taking it back.
#[derive(Debug, Default)]
pub struct Added {
    ids: Vec<String>,
    folders: Vec<String>,
    at_ms: u64,
}

/// Take an import back. What the user has changed since then stays; returns how many went.
pub fn undo(data: &mut VaultData, added: &Added, now_ms: u64) -> usize {
    let theirs: HashSet<&str> = added.ids.iter().map(String::as_str).collect();
    let gone: Vec<String> =
        data.bookmarks.iter().filter(|b| theirs.contains(b.id.as_str()) && b.updated_ms == added.at_ms).map(|b| b.id.clone()).collect();
    for id in &gone {
        library::remove_bookmark(data, id, now_ms);
    }
    for folder in &added.folders {
        if !data.bookmarks.iter().any(|b| &b.folder == folder) {
            library::remove_folder(data, folder, now_ms);
        }
    }
    gone.len()
}

fn folder_label(source: &str, folder: &str) -> String {
    let folder: String = folder.chars().filter(|c| !c.is_control()).collect();
    let folder = folder.trim();
    let full = if folder.is_empty() { source.to_string() } else { format!("{source} · {folder}") };
    full.chars().take(MAX_FOLDER_CHARS).collect::<String>().trim().to_string()
}

/// Add `items` to the vault under folders named after `source`. Nothing already
/// bookmarked is changed. `added` collects what came in.
pub fn merge(data: &mut VaultData, source: &str, items: &[Imported], now_ms: u64, added: &mut Added) -> ImportReport {
    added.at_ms = now_ms;
    let mut report = ImportReport::default();
    let mut known: HashSet<String> = data.bookmarks.iter().map(|b| b.url.clone()).collect();
    for item in items {
        let Ok(mut bookmark) = Bookmark::checked(&item.title, &item.url, item.created_ms) else {
            report.skipped += 1;
            continue;
        };
        if known.contains(&bookmark.url) {
            report.duplicates += 1;
            continue;
        }
        if data.bookmarks.len() >= MAX_BOOKMARKS {
            report.skipped += 1;
            continue;
        }
        let folders = data.folders.len();
        // Past the folder limit, entries gather in the browser's own folder.
        bookmark.folder = library::create_folder(data, &folder_label(source, &item.folder), now_ms)
            .or_else(|_| library::create_folder(data, source, now_ms))
            .unwrap_or_default();
        added.folders.extend_from_slice(&data.folders[folders..]);
        added.ids.push(bookmark.id.clone());
        // Importing is something the user did now, even if the page is old.
        bookmark.updated_ms = now_ms;
        known.insert(bookmark.url.clone());
        data.bookmarks.push(bookmark);
        report.added += 1;
    }
    report
}

#[cfg(test)]
mod tests {
    use super::*;

    const FILE: &str = r#"{
      "checksum": "x", "version": 1,
      "roots": {
        "other": { "type": "folder", "name": "Other bookmarks", "children": [
          { "type": "url", "name": "Loose", "url": "https://loose.example/" }
        ] },
        "bookmark_bar": { "type": "folder", "name": "Bookmarks bar", "children": [
          { "type": "url", "name": "Borsa", "url": "https://borsa.example/", "date_added": "13350000000000000" },
          { "type": "folder", "name": "İş", "children": [
            { "type": "url", "name": "Panel", "url": "https://panel.example/a" },
            { "type": "url", "name": "Betik", "url": "javascript:alert(1)" },
            { "type": "url", "name": "Ayar", "url": "chrome://settings" }
          ] }
        ] },
        "synced": { "type": "folder", "name": "Mobile", "children": [] }
      }
    }"#;

    #[test]
    fn reads_titles_addresses_folders_and_dates() {
        let items = parse_chromium(FILE.as_bytes()).unwrap();
        let rows: Vec<(&str, &str)> = items.iter().map(|i| (i.title.as_str(), i.folder.as_str())).collect();
        assert_eq!(rows, [("Borsa", ""), ("Panel", "İş"), ("Betik", "İş"), ("Ayar", "İş"), ("Loose", "")]);
        assert_eq!(items[0].created_ms, 1_705_526_400_000);
        assert_eq!(items[4].created_ms, 0);
        assert!(parse_chromium(b"{}").is_err());
        assert!(parse_chromium(b"not json").is_err());
    }

    #[test]
    fn merging_files_by_browser_without_duplicates_or_scripts() {
        let mut data = VaultData::default();
        library::add_bookmark(&mut data, "Benim", "https://loose.example/", "", 1).unwrap();
        let items = parse_chromium(FILE.as_bytes()).unwrap();
        let report = merge(&mut data, "Chrome", &items, 5, &mut Added::default());
        assert_eq!(report, ImportReport { added: 2, duplicates: 1, skipped: 2 });
        assert_eq!(data.folders, ["Chrome", "Chrome · İş"]);
        assert_eq!(data.bookmarks[0].title, "Benim", "an existing bookmark is left alone");
        assert_eq!(merge(&mut data, "Edge", &items, 6, &mut Added::default()), ImportReport { added: 0, duplicates: 3, skipped: 2 });
    }

    const HTML: &str = r##"<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- <A HREF="https://comment.example/">no</A> -->
<TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Yer işaretleri çubuğu</H3>
    <DL><p>
        <DT><A HREF="https://a.example/?x=1&amp;y=2" ADD_DATE="1700000000" ICON="data:image/png;base64,a>b">A &amp; B &#39;c&#39; &bogus;</A>
        <DT><H3>İş</H3>
        <DL><p>
            <DT><a href='https://b.example/'>B</a>
            <DT><H3>Derin</H3>
            <DL><p><DT><A HREF=https://c.example/>C</A></DL><p>
            <DT><A HREF="javascript:alert(1)">Betik</A>
        </DL><p>
    </DL><p>
    <DT><A HREF="https://a.example/?x=1&y=2">Yine A</A>
</DL><p>"##;

    #[test]
    fn reads_the_html_file_of_any_browser() {
        let items = parse_html(HTML.as_bytes()).unwrap();
        let rows: Vec<(&str, &str, &str)> = items.iter().map(|i| (i.title.as_str(), i.url.as_str(), i.folder.as_str())).collect();
        assert_eq!(
            rows,
            [
                ("A & B 'c' &bogus;", "https://a.example/?x=1&y=2", ""),
                ("B", "https://b.example/", "İş"),
                ("C", "https://c.example/", "Derin"),
                ("Betik", "javascript:alert(1)", "İş"),
                ("Yine A", "https://a.example/?x=1&y=2", ""),
            ]
        );
        assert_eq!((items[0].created_ms, items[1].created_ms), (1_700_000_000_000, 0));
        for bad in ["", "<html><p>nothing</html>", "{}", "<a href=", "<", "&", "<a href=\"x"] {
            assert!(parse_html(bad.as_bytes()).is_err(), "{bad}");
        }
        assert!(parse_html("<DL>".repeat(5000).as_bytes()).is_err());
        assert!(parse_html(b"<a \xff href=\"https://a.example/\">\xfe</a>").is_ok());
    }

    #[test]
    fn a_preview_says_what_would_happen_and_an_undo_takes_only_that_back() {
        let mut data = VaultData::default();
        library::add_bookmark(&mut data, "Benim B", "https://b.example/", "", 1).unwrap();
        let sources = [("Dosya".to_string(), parse_html(HTML.as_bytes()).unwrap())];
        let before = data.clone();
        let rows = preview(&data, &sources);
        assert_eq!(rows.iter().map(|r| r.fate).collect::<Vec<_>>(), [Fate::New, Fate::Have, Fate::New, Fate::Unusable, Fate::Twice]);
        assert_eq!((rows[1].existing.as_deref(), rows[2].folder.as_str()), (Some("Benim B"), "Dosya · Derin"));
        assert_eq!(data, before, "looking changes nothing");
        assert_eq!(room(&data), MAX_BOOKMARKS - 1);

        let mut added = Added::default();
        let report = merge(&mut data, "Dosya", &sources[0].1, 9, &mut added);
        assert_eq!(report, ImportReport { added: 2, duplicates: 2, skipped: 1 });
        // One of the two is used further by the user before the undo.
        let c = data.bookmarks.iter().find(|b| b.title == "C").unwrap().id.clone();
        library::update_bookmark(&mut data, &c, "C, benim", "https://c.example/", "Dosya · Derin", 11).unwrap();
        assert_eq!(undo(&mut data, &added, 12), 1);
        assert_eq!(data.bookmarks.iter().map(|b| b.title.as_str()).collect::<Vec<_>>(), ["Benim B", "C, benim"]);
        assert_eq!(data.folders, ["Dosya · Derin"], "a folder still in use stays");
        assert_eq!(undo(&mut data, &added, 13), 0);
    }

    #[test]
    fn folder_and_bookmark_limits_are_respected() {
        let mut data = VaultData::default();
        let many: Vec<Imported> = (0..MAX_BOOKMARKS + 10)
            .map(|i| Imported {
                title: "t".into(),
                url: format!("https://x.example/{i}"),
                folder: format!("klasör {}", i % 150),
                created_ms: 0,
            })
            .collect();
        let report = merge(&mut data, "Brave", &many, 7, &mut Added::default());
        assert_eq!((report.added, report.skipped), (MAX_BOOKMARKS, 10));
        assert!(data.folders.len() <= library::MAX_FOLDERS);
        assert!(data.bookmarks.iter().all(|b| b.folder.is_empty() || data.folders.contains(&b.folder)));
        assert_eq!(folder_label("Chrome", &"u".repeat(200)).chars().count(), MAX_FOLDER_CHARS);
    }
}
