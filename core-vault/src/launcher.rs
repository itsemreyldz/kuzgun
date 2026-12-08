//! The quick launcher's search over the open vault. Only what may be shown comes back:
//! passwords and the notes inside logins and secure notes are neither searched nor
//! returned.

use crate::{ai::Message, migrator::VaultData};
use serde::Serialize;

pub const LIMIT: usize = 8;

/// In the order results are listed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Login,
    Bookmark,
    Note,
    History,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Hit {
    pub kind: Kind,
    pub id: String,
    pub title: String,
    /// The user name of a login, otherwise the address.
    pub detail: String,
    /// Where Enter goes; empty for a note.
    pub url: String,
}

/// Lower case without Turkish marks, so that "isbank" finds "İş Bankası".
fn fold(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            'İ' | 'I' | 'ı' | 'î' | 'Î' => 'i',
            'Ş' | 'ş' => 's',
            'Ç' | 'ç' => 'c',
            'Ğ' | 'ğ' => 'g',
            'Ö' | 'ö' => 'o',
            'Ü' | 'ü' | 'û' | 'Û' => 'u',
            'Â' | 'â' => 'a',
            other => other.to_lowercase().next().unwrap_or(other),
        })
        .filter(|c| *c != '\u{307}')
        .collect()
}

pub fn search(data: &VaultData, query: &str) -> Vec<Hit> {
    let words: Vec<String> = query.split_whitespace().map(fold).collect();
    if words.is_empty() {
        return Vec::new();
    }
    // "İş Bankası" is one name: "isbank" is looked for with and without the spaces.
    let matches = |texts: &[&str]| {
        let all = fold(&texts.join(" "));
        let joined: String = all.chars().filter(|c| !c.is_whitespace()).collect();
        words.iter().all(|w| all.contains(w.as_str()) || joined.contains(w.as_str()))
    };
    let hit = |kind, id: &str, title: &str, detail: &str, url: &str| Hit { kind, id: id.into(), title: title.into(), detail: detail.into(), url: url.into() };

    let mut hits: Vec<Hit> = data
        .passwords
        .iter()
        .filter(|c| matches(&[&c.title, &c.url, &c.username]))
        .map(|c| hit(Kind::Login, &c.id, &c.title, &c.username, &c.url))
        .collect();
    hits.extend(data.bookmarks.iter().filter(|b| matches(&[&b.title, &b.url])).map(|b| hit(Kind::Bookmark, &b.id, &b.title, &b.url, &b.url)));
    hits.extend(data.notes.iter().filter(|n| matches(&[&n.title])).map(|n| hit(Kind::Note, &n.id, &n.title, "", "")));
    let mut visited: Vec<_> = data
        .history
        .iter()
        .filter(|h| matches(&[&h.title, &h.url]) && !data.bookmarks.iter().any(|b| b.url == h.url))
        .collect();
    visited.sort_by_key(|h| std::cmp::Reverse((h.visits, h.last_visit_ms)));
    hits.extend(visited.into_iter().map(|h| hit(Kind::History, "", &h.title, &h.url, &h.url)));
    hits.truncate(LIMIT);
    hits
}

/// What the local model is asked: a translation into the interface's language (into
/// English when the text is already in it), or the question as it is.
pub fn messages(translate: bool, text: &str, lang: &str) -> Vec<Message> {
    let language = match lang {
        "tr" => "Turkish",
        "de" => "German",
        "ru" => "Russian",
        "es" => "Spanish",
        "fr" => "French",
        _ => "English",
    };
    let task = if translate {
        let other = if lang == "en" { "Turkish" } else { "English" };
        format!("Translate the user's text into {language}. If it is already in {language}, translate it into {other}. Reply with the translation only.")
    } else {
        format!("Answer briefly, in {language} unless asked otherwise.")
    };
    vec![Message { role: "system".into(), content: task }, Message { role: "user".into(), content: text.into() }]
}

#[cfg(test)]
mod tests;
