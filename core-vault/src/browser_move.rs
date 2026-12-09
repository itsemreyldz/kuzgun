//! Moving over from another browser: saved logins from its CSV export (the other
//! browser's password store is never decrypted) and the tabs it had open.
//!
//! Parsing is pure; finding the files is the shell's job.

use crate::import::ImportReport;
use crate::migrator::VaultData;
use crate::passwords::{self, CredentialInput};
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use zeroize::Zeroizing;

pub const MAX_CSV_BYTES: u64 = 8 * 1024 * 1024;
pub const MAX_SESSION_BYTES: u64 = 64 * 1024 * 1024;
/// More open tabs than this are left behind.
pub const MAX_TABS: usize = 100;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OpenTab {
    pub url: String,
    pub title: String,
}

fn is_web(url: &str) -> bool {
    url.starts_with("https://") || url.starts_with("http://")
}

// ───────────────────────────── saved logins ─────────────────────────────

/// RFC 4180: quoted fields may hold commas, quotes (doubled) and line breaks.
fn rows(text: &str) -> Vec<Vec<Zeroizing<String>>> {
    let mut out = Vec::new();
    let mut row = Vec::new();
    let mut field = Zeroizing::new(String::new());
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => {
                chars.next();
                field.push('"');
            }
            '"' => quoted = !quoted,
            ',' if !quoted => row.push(std::mem::take(&mut field)),
            '\n' if !quoted => {
                row.push(std::mem::take(&mut field));
                out.push(std::mem::take(&mut row));
            }
            '\r' if !quoted => {}
            other => field.push(other),
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        out.push(row);
    }
    out
}

/// Entries of a password export from Chrome, Edge, Brave or Firefox.
pub fn parse_logins_csv(bytes: &[u8]) -> Result<Vec<CredentialInput>> {
    let text = std::str::from_utf8(bytes).map_err(|_| Error::InvalidInput("the file is not UTF-8 text"))?;
    let mut rows = rows(text.trim_start_matches('\u{feff}')).into_iter();
    let header: Vec<String> = rows.next().unwrap_or_default().iter().map(|h| h.trim().to_ascii_lowercase()).collect();
    let column = |names: &[&str]| header.iter().position(|h| names.contains(&h.as_str()));
    let (Some(url), Some(password)) = (column(&["url", "login_uri", "website"]), column(&["password", "login_password"])) else {
        return Err(Error::InvalidInput("not a password export file"));
    };
    let username = column(&["username", "login_username"]);
    let title = column(&["name", "title"]);
    let notes = column(&["note", "notes"]);
    Ok(rows
        .filter_map(|row| {
            let get = |i: Option<usize>| i.and_then(|i| row.get(i)).map(|f| f.to_string()).unwrap_or_default();
            let secret = get(Some(password));
            if secret.is_empty() {
                return None;
            }
            let address = get(Some(url));
            let named = get(title);
            let host = address.split("://").nth(1).unwrap_or(&address).split('/').next().unwrap_or_default().to_string();
            Some(CredentialInput {
                title: if named.trim().is_empty() { host } else { named },
                url: address,
                username: get(username),
                password: secret,
                totp_secret: None,
                notes: get(notes),
            })
        })
        .collect())
}

/// Add the entries that are not in the vault yet. Existing ones are not changed.
pub fn merge_logins(data: &mut VaultData, items: Vec<CredentialInput>, now_ms: u64) -> ImportReport {
    let mut report = ImportReport::default();
    // The vault may have tidied the address; a trailing slash is not another site.
    let key = |url: &str, user: &str| (url.trim().trim_end_matches('/').to_ascii_lowercase(), user.trim().to_string());
    let mut known: HashSet<(String, String)> = data.passwords.iter().map(|c| key(&c.url, &c.username)).collect();
    for item in items {
        // A login with no address can never be offered on a site.
        if item.url.trim().is_empty() {
            report.skipped += 1;
            continue;
        }
        let wanted = key(&item.url, &item.username);
        if known.contains(&wanted) {
            report.duplicates += 1;
        } else if passwords::add(data, item, now_ms).is_ok() {
            known.insert(wanted);
            report.added += 1;
        } else {
            report.skipped += 1;
        }
    }
    report
}

// ───────────────────────────── open tabs ─────────────────────────────

struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        if n > self.0.len() {
            return None;
        }
        let (head, tail) = self.0.split_at(n);
        self.0 = tail;
        Some(head)
    }
    fn int(&mut self) -> Option<i32> {
        Some(i32::from_le_bytes(self.take(4)?.try_into().ok()?))
    }
    /// A pickled string: length, bytes, padding to four.
    fn string(&mut self, unit: usize) -> Option<&'a [u8]> {
        let bytes = usize::try_from(self.int()?).ok()?.checked_mul(unit)?;
        let out = self.take(bytes)?;
        self.take((4 - bytes % 4) % 4)?;
        Some(out)
    }
}

/// `(tab, position in its history, address, title)` of one navigation record.
fn navigation(payload: &[u8]) -> Option<(i32, i32, String, String)> {
    let mut r = Reader(payload);
    r.int()?; // size of the pickle
    let tab = r.int()?;
    let index = r.int()?;
    let url = String::from_utf8(r.string(1)?.to_vec()).ok()?;
    let wide: Vec<u16> = r.string(2)?.as_chunks::<2>().0.iter().map(|c| u16::from_le_bytes(*c)).collect();
    Some((tab, index, url, String::from_utf16_lossy(&wide)))
}

const SET_TAB_NAVIGATION: u8 = 6;
const SET_SELECTED_NAVIGATION: u8 = 7;
const TAB_CLOSED: u8 = 16;

/// The tabs a Chromium session file (`Sessions/Session_…`) leaves open. An
/// unknown or encrypted version is refused rather than guessed at.
pub fn parse_chromium_session(bytes: &[u8]) -> Result<Vec<OpenTab>> {
    let bad = Error::InvalidInput("unknown session file");
    let mut r = Reader(bytes);
    if r.take(4) != Some(b"SNSS") || !matches!(r.int(), Some(1 | 3)) {
        return Err(bad);
    }
    let mut history: BTreeMap<i32, BTreeMap<i32, OpenTab>> = BTreeMap::new();
    let mut selected: BTreeMap<i32, i32> = BTreeMap::new();
    while let Some(size) = r.take(2).map(|b| u16::from_le_bytes([b[0], b[1]]) as usize) {
        let Some(record) = r.take(size) else { break };
        let Some((&id, payload)) = record.split_first() else { continue };
        match id {
            SET_TAB_NAVIGATION => {
                if let Some((tab, index, url, title)) = navigation(payload) {
                    history.entry(tab).or_default().insert(index, OpenTab { url, title });
                }
            }
            SET_SELECTED_NAVIGATION => {
                let mut p = Reader(payload);
                if let (Some(tab), Some(index)) = (p.int(), p.int()) {
                    selected.insert(tab, index);
                }
            }
            TAB_CLOSED => {
                if let Some(tab) = Reader(payload).int() {
                    history.remove(&tab);
                }
            }
            _ => {}
        }
    }
    Ok(history
        .into_iter()
        .filter_map(|(tab, pages)| {
            let current = selected.get(&tab).and_then(|i| pages.get(i)).or_else(|| pages.values().next_back())?;
            is_web(&current.url).then(|| current.clone())
        })
        .take(MAX_TABS)
        .collect())
}

/// The tabs of Firefox's `recovery.jsonlz4` / `previous.jsonlz4`.
pub fn parse_firefox_session(bytes: &[u8]) -> Result<Vec<OpenTab>> {
    let bad = || Error::InvalidInput("unknown session file");
    let body = bytes.strip_prefix(b"mozLz40\0").ok_or_else(bad)?;
    let size = body.get(..4).and_then(|b| b.try_into().ok()).map(u32::from_le_bytes).ok_or_else(bad)? as usize;
    if size as u64 > MAX_SESSION_BYTES {
        return Err(bad());
    }
    let json = lz4_flex::block::decompress(&body[4..], size).map_err(|_| bad())?;
    let root: Value = serde_json::from_slice(&json)?;
    let list = |v: &Value, key: &str| v.get(key).and_then(Value::as_array).cloned().unwrap_or_default();
    Ok(list(&root, "windows")
        .iter()
        .flat_map(|w| list(w, "tabs"))
        .filter_map(|tab| {
            let entries = list(&tab, "entries");
            // `index` counts from one.
            let index = tab.get("index").and_then(Value::as_u64).unwrap_or(entries.len() as u64) as usize;
            let page = entries.get(index.checked_sub(1)?)?;
            let text = |k: &str| page.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
            is_web(&text("url")).then(|| OpenTab { url: text("url"), title: text("title") })
        })
        .take(MAX_TABS)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_password_exports_of_chromium_and_firefox() {
        let chrome = "\u{feff}name,url,username,password,note\r\nPosta,https://mail.example/giris,ada,\"pa,r\"\"ola\",\"iki\nsatır\"\r\n,https://no-name.example/x,bob,gizli-1,\r\nBoş,https://empty.example,c,,\r\n";
        let items = parse_logins_csv(chrome.as_bytes()).unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!((items[0].title.as_str(), items[0].password.as_str()), ("Posta", "pa,r\"ola"));
        assert_eq!(items[0].notes, "iki\nsatır");
        assert_eq!(items[1].title, "no-name.example");
        let firefox = "\"url\",\"username\",\"password\",\"httpRealm\"\n\"https://a.example\",\"u\",\"p1\",\n";
        assert_eq!(parse_logins_csv(firefox.as_bytes()).unwrap()[0].username, "u");
        assert!(parse_logins_csv(b"a,b,c\n1,2,3\n").is_err());
    }

    #[test]
    fn adds_only_logins_the_vault_does_not_have() {
        let mut data = VaultData::default();
        let csv = b"url,username,password\nhttps://a.example,u,p1\nhttps://a.example,u,p2\nhttps://b.example,u,p3\n";
        let report = merge_logins(&mut data, parse_logins_csv(csv).unwrap(), 1);
        assert_eq!((report.added, report.duplicates), (2, 1));
        let again = merge_logins(&mut data, parse_logins_csv(csv).unwrap(), 2);
        assert_eq!((again.added, again.duplicates, data.passwords.len()), (0, 3, 2));
    }

    #[test]
    fn a_row_without_an_address_is_counted_as_skipped_not_added() {
        let mut data = VaultData::default();
        let csv = b"name,url,username,password
Yok,,ada,gizli
Var,https://c.example,ada,gizli
";
        let report = merge_logins(&mut data, parse_logins_csv(csv).unwrap(), 1);
        assert_eq!((report.added, report.skipped, data.passwords.len()), (1, 1, 1));
    }

    fn record(id: u8, payload: &[u8]) -> Vec<u8> {
        let mut out = ((payload.len() + 1) as u16).to_le_bytes().to_vec();
        out.push(id);
        out.extend_from_slice(payload);
        out
    }

    fn visit(tab: i32, index: i32, url: &str, title: &str) -> Vec<u8> {
        let padded = |out: &mut Vec<u8>| out.resize(out.len().div_ceil(4) * 4, 0);
        let mut body = Vec::new();
        body.extend(tab.to_le_bytes());
        body.extend(index.to_le_bytes());
        body.extend((url.len() as i32).to_le_bytes());
        body.extend(url.as_bytes());
        padded(&mut body);
        let wide: Vec<u16> = title.encode_utf16().collect();
        body.extend((wide.len() as i32).to_le_bytes());
        body.extend(wide.iter().flat_map(|c| c.to_le_bytes()));
        padded(&mut body);
        let mut payload = (body.len() as u32).to_le_bytes().to_vec();
        payload.extend(body);
        record(SET_TAB_NAVIGATION, &payload)
    }

    #[test]
    fn keeps_the_current_page_of_each_open_chromium_tab() {
        let pair = |a: i32, b: i32| [a.to_le_bytes(), b.to_le_bytes()].concat();
        let mut file = b"SNSS".to_vec();
        file.extend(3i32.to_le_bytes());
        file.extend(visit(1, 0, "https://eski.example/", "Eski"));
        file.extend(visit(1, 1, "https://yeni.example/", "Yeni"));
        file.extend(record(SET_SELECTED_NAVIGATION, &pair(1, 0)));
        file.extend(visit(2, 0, "https://kapali.example/", "Kapalı"));
        file.extend(record(TAB_CLOSED, &pair(2, 0)));
        file.extend(visit(3, 0, "chrome://settings/", "Ayarlar"));
        file.extend(visit(4, 0, "https://dort.example/", "Dört"));
        file.extend([200, 0, 6]); // a record cut off by a crash
        let tabs = parse_chromium_session(&file).unwrap();
        let urls: Vec<&str> = tabs.iter().map(|t| t.url.as_str()).collect();
        assert_eq!(urls, ["https://eski.example/", "https://dort.example/"]);
        assert_eq!(tabs[1].title, "Dört");
        assert!(parse_chromium_session(b"SNSS\x05\x00\x00\x00").is_err());
        assert!(parse_chromium_session(b"nope").is_err());
    }

    #[test]
    fn reads_firefox_session_files() {
        let json = br#"{"windows":[{"tabs":[
            {"index":1,"entries":[{"url":"https://bir.example/","title":"Bir"},{"url":"https://sonra.example/"}]},
            {"index":1,"entries":[{"url":"about:config"}]},
            {"entries":[]}]}]}"#;
        let mut file = b"mozLz40\0".to_vec();
        file.extend((json.len() as u32).to_le_bytes());
        file.extend(lz4_flex::block::compress(json));
        assert_eq!(parse_firefox_session(&file).unwrap(), [OpenTab { url: "https://bir.example/".into(), title: "Bir".into() }]);
        assert!(parse_firefox_session(b"{}").is_err());
    }
}
