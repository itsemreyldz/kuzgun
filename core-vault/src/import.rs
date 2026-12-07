//! Bookmark import from Chromium-based browsers (Chrome, Edge, Brave).
//!
//! They all store bookmarks as the same JSON file. Parsing and merging are pure;
//! finding the files on disk is the shell's job.

use crate::library::{self, MAX_BOOKMARKS, MAX_FOLDER_CHARS};
use crate::migrator::{Bookmark, VaultData};
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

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

fn folder_label(source: &str, folder: &str) -> String {
    let folder: String = folder.chars().filter(|c| !c.is_control()).collect();
    let folder = folder.trim();
    let full = if folder.is_empty() { source.to_string() } else { format!("{source} · {folder}") };
    full.chars().take(MAX_FOLDER_CHARS).collect::<String>().trim().to_string()
}

/// Add `items` to the vault under folders named after `source`. Nothing already
/// bookmarked is changed.
pub fn merge(data: &mut VaultData, source: &str, items: &[Imported], now_ms: u64) -> ImportReport {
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
        // Past the folder limit, entries gather in the browser's own folder.
        bookmark.folder = library::create_folder(data, &folder_label(source, &item.folder), now_ms)
            .or_else(|_| library::create_folder(data, source, now_ms))
            .unwrap_or_default();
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
        let report = merge(&mut data, "Chrome", &items, 5);
        assert_eq!(report, ImportReport { added: 2, duplicates: 1, skipped: 2 });
        assert_eq!(data.folders, ["Chrome", "Chrome · İş"]);
        assert_eq!(data.bookmarks[0].title, "Benim", "an existing bookmark is left alone");
        assert_eq!(merge(&mut data, "Edge", &items, 6), ImportReport { added: 0, duplicates: 3, skipped: 2 });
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
        let report = merge(&mut data, "Brave", &many, 7);
        assert_eq!((report.added, report.skipped), (MAX_BOOKMARKS, 10));
        assert!(data.folders.len() <= library::MAX_FOLDERS);
        assert!(data.bookmarks.iter().all(|b| b.folder.is_empty() || data.folders.contains(&b.folder)));
        assert_eq!(folder_label("Chrome", &"u".repeat(200)).chars().count(), MAX_FOLDER_CHARS);
    }
}
