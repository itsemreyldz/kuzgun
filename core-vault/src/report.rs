//! The bug report a user can choose to save and hand over: versions, counts and error
//! texts with everything that could name a person, a place or a page taken out.

pub const MAX_LINE: usize = 300;
pub const MAX_FAULTS: usize = 20;

#[derive(Debug, Clone, serde::Deserialize)]
pub struct Fault {
    /// The part of the interface it happened in.
    pub place: String,
    /// The error's class, such as `TypeError`.
    pub kind: String,
    pub message: String,
}

fn quote(c: char) -> bool {
    matches!(c, '"' | '\'' | '`' | '“' | '”' | '‘' | '’' | '«' | '»')
}

/// Quoted passages are what a page or a person wrote.
fn without_quotes(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(start) = rest.find(quote) {
        let open = rest[start..].chars().next().unwrap_or('"');
        let close = match open {
            '“' => '”',
            '‘' => '’',
            '«' => '»',
            other => other,
        };
        let after = &rest[start + open.len_utf8()..];
        // An apostrophe inside a word ("can't") opens nothing.
        let inside_word = open == '\'' && rest[..start].chars().next_back().is_some_and(char::is_alphanumeric);
        match after.find(close).filter(|_| !inside_word) {
            Some(end) => {
                out.push_str(&rest[..start]);
                out.push_str("<text>");
                rest = &after[end + close.len_utf8()..];
            }
            None => {
                out.push_str(&rest[..start + open.len_utf8()]);
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Endings that make a dotted word a site rather than code such as `tabs.filter`.
const ENDINGS: &[&str] = &[
    "com", "net", "org", "io", "dev", "app", "tr", "de", "ru", "es", "fr", "uk", "us", "nl", "it", "pl", "br", "jp", "cn",
    "edu", "gov", "info", "biz", "xyz", "online", "site", "shop", "co", "me", "tv", "ai", "example", "local", "onion", "pdf",
    "doc", "docx", "xlsx", "txt", "png", "jpg",
];

fn names_a_place(word: &str) -> bool {
    let word = word.trim_matches(|c: char| !c.is_alphanumeric());
    if word.parse::<std::net::IpAddr>().is_ok() {
        return true;
    }
    word.rsplit_once('.').is_some_and(|(name, ending)| !name.is_empty() && ENDINGS.contains(&ending.to_ascii_lowercase().as_str()))
}

fn starts_a_path(token: &str) -> bool {
    token.contains('\\') || token.matches('/').count() >= 2 || (token.starts_with('/') && token.len() > 1)
}

fn word(token: &str) -> &str {
    let digits = token.chars().filter(char::is_ascii_digit).count();
    if token.contains("://") {
        "<address>"
    } else if token.contains('@') && token.contains('.') {
        "<e-mail>"
    } else if names_a_place(token) {
        "<address>"
    } else if digits >= 6 {
        "<number>"
    } else {
        token
    }
}

/// One line that is safe to hand to a stranger.
pub fn scrub(text: &str) -> String {
    let cut: String = text.chars().take(MAX_LINE * 4).collect();
    let unquoted = without_quotes(&cut);
    let mut words = Vec::new();
    for token in unquoted.split_whitespace() {
        if !token.contains("://") && starts_a_path(token) {
            words.push("<path>");
            break;
        }
        words.push(word(token));
    }
    words.join(" ").chars().take(MAX_LINE).collect()
}

/// `src/file.rs:line` without the folders of the computer that built it.
pub fn short_location(file: &str, line: u32) -> String {
    let parts: Vec<&str> = file.split(['/', '\\']).collect();
    format!("{}:{line}", parts[parts.len().saturating_sub(3)..].join("/"))
}

/// How many unexpected stops are remembered.
pub const MAX_NOTES: usize = 12;
const PART: &str = " | ";

/// One unexpected stop: when, in which version, what stopped and how. Nothing about any page.
pub fn note(when: &str, version: &str, what: &str, how: &str) -> String {
    [when, version, what, how].map(|part| part.replace(['|', '\n', '\r'], " ").trim().chars().take(80).collect::<String>()).join(PART)
}

/// The remembered stops with a new one at the end. The same one within a minute is said once.
pub fn with_note(kept: &str, new: &str) -> String {
    let mut lines: Vec<&str> = kept.lines().filter(|l| !l.trim().is_empty() && *l != new).collect();
    lines.push(new);
    lines[lines.len().saturating_sub(MAX_NOTES)..].join("\n") + "\n"
}

/// The whole report. `notes` are the remembered unexpected stops.
pub fn compose(facts: &[(&str, &str)], faults: &[Fault], notes: Option<&str>) -> String {
    let mut out = String::from("KUZGUN error report\nNo addresses, names, history or vault contents are included.\n\n");
    for (name, value) in facts {
        out.push_str(&format!("{name}: {value}\n"));
    }
    out.push_str("\nErrors since start:\n");
    if faults.is_empty() {
        out.push_str("no errors\n");
    }
    for fault in faults.iter().take(MAX_FAULTS) {
        out.push_str(&format!("{} · {} · {}\n", scrub(&fault.place), scrub(&fault.kind), scrub(&fault.message)));
    }
    let notes = notes.unwrap_or_default();
    if !notes.trim().is_empty() {
        out.push_str("\nUnexpected stops (time | version | what | how):\n");
        for line in notes.lines().filter(|l| !l.trim().is_empty()) {
            // Until 3.0.0 only the place in the code was kept, without a time or a version.
            let undated = if line.contains(PART) { "" } else { " (no date: from 3.0.0 or earlier)" };
            out.push_str(&format!("{line}{undated}\n"));
        }
    }
    out
}

#[cfg(test)]
mod tests;
