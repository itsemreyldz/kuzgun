//! On-device page summarisation ("Sayfayı Özetle").
//!
//! No model, no server: HTML is reduced to readable text and the most
//! representative sentences are selected with a classic extractive method
//! (term-frequency scoring with stop-word removal and a lead-position bonus).

mod highlights;

use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PageSummary {
    pub title: Option<String>,
    pub sentences: Vec<String>,
    /// Sentences carrying figures and dates.
    pub figures: Vec<String>,
    /// Sentences that warn, set a condition or a deadline.
    pub critical: Vec<String>,
    pub word_count: usize,
    /// "article" or "video".
    pub kind: String,
    pub channel: Option<String>,
}

/// What the page script read from the document on screen. Everything in it comes
/// from the site, so it is bounded before use.
#[derive(Debug, Default, serde::Deserialize)]
#[serde(default)]
pub struct Extract {
    pub kind: String,
    pub title: String,
    pub channel: String,
    pub description: String,
    pub transcript: String,
    pub text: String,
}

/// The script that produces an [`Extract`] from the document on screen.
pub const EXTRACT_JS: &str = include_str!("page_scripts/extract.js");

/// The same, without requesting anything (a video's captions are left unread): for
/// reading the user did not just ask for.
pub fn extract_quietly() -> String {
    format!("{}(true)", EXTRACT_JS.trim_end().trim_end_matches(';').trim_end_matches("()"))
}
const MAX_TEXT_CHARS: usize = 200_000;
/// Fewer words than this is a menu or a footer, not something to summarise.
const MIN_WORDS: usize = 40;

const SKIP_CONTENT: &[&str] = &[
    "script", "style", "noscript", "svg", "head", "template", "iframe", "canvas",
    "nav", "footer", "header", "aside", "button", "select",
];
const BLOCK_TAGS: &[&str] = &[
    "p", "div", "br", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "article", "section",
    "header", "footer", "blockquote", "pre", "table", "main", "aside", "nav", "form", "dd", "dt",
];
const STOPWORDS: &[&str] = &[
    // English
    "the", "a", "an", "and", "or", "but", "if", "of", "to", "in", "on", "at", "by", "for", "with", "as", "is",
    "are", "was", "were", "be", "been", "it", "its", "this", "that", "these", "those", "from", "not", "no",
    "you", "your", "we", "our", "they", "their", "he", "she", "his", "her", "i", "my", "me", "can", "will",
    "has", "have", "had", "do", "does", "did", "so", "than", "then", "there", "which", "who", "what", "when",
    // Turkish
    "ve", "veya", "ile", "bir", "bu", "şu", "o", "da", "de", "ki", "mi", "mı", "mu", "mü", "için", "gibi",
    "daha", "çok", "en", "ama", "fakat", "ancak", "ise", "olan", "olarak", "kadar", "sonra", "önce", "her",
    "bütün", "tüm", "ben", "sen", "biz", "siz", "onlar", "değil", "var", "yok", "olan", "oldu", "olur",
];

fn decode_entity(name: &str) -> Option<char> {
    match name {
        "amp" => Some('&'),
        "lt" => Some('<'),
        "gt" => Some('>'),
        "quot" => Some('"'),
        "apos" => Some('\''),
        "nbsp" => Some(' '),
        "hellip" => Some('…'),
        "ndash" => Some('–'),
        "mdash" => Some('—'),
        _ => {
            let num = name.strip_prefix('#')?;
            let code = match num.strip_prefix(['x', 'X']) {
                Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                None => num.parse::<u32>().ok()?,
            };
            char::from_u32(code)
        }
    }
}

/// Extract `(title, text)` from an HTML document. Never panics on malformed input.
pub fn html_to_text(html: &str) -> (Option<String>, String) {
    let bytes = html.as_bytes();
    let mut out = String::with_capacity(html.len() / 3);
    let mut title: Option<String> = None;
    let mut i = 0;
    let mut skip_until: Option<String> = None; // closing tag name we are waiting for
    while i < bytes.len() {
        if bytes[i] == b'<' {
            // comment
            if html[i..].starts_with("<!--") {
                i = html[i + 4..].find("-->").map_or(bytes.len(), |p| i + 4 + p + 3);
                continue;
            }
            let Some(end) = html[i..].find('>').map(|p| i + p) else { break };
            let inner = &html[i + 1..end];
            let closing = inner.starts_with('/');
            let name: String = inner
                .trim_start_matches('/')
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric())
                .collect::<String>()
                .to_ascii_lowercase();
            if !closing && name == "title" && title.is_none() {
                // The title usually lives inside <head>, which is otherwise skipped.
                let rest = &html[end + 1..];
                let stop = rest.to_ascii_lowercase().find("</title").unwrap_or(rest.len().min(300));
                let t = collapse(&decode_text(rest.get(..stop).unwrap_or("")));
                if !t.is_empty() {
                    title = Some(t);
                }
                if skip_until.is_none() {
                    skip_until = Some("title".into());
                }
            } else if let Some(wait) = &skip_until {
                if closing && &name == wait {
                    skip_until = None;
                }
            } else if !closing && SKIP_CONTENT.contains(&name.as_str()) && !inner.ends_with('/') {
                skip_until = Some(name.clone());
            } else if BLOCK_TAGS.contains(&name.as_str()) {
                out.push('\n');
            } else if name == "a" {
                // Neighbouring links must not run into one word.
                out.push(' ');
            }
            i = end + 1;
        } else {
            let next = html[i..].find('<').map_or(bytes.len(), |p| i + p);
            if skip_until.is_none() {
                out.push_str(&decode_text(&html[i..next]));
            }
            i = next;
        }
    }
    let text = out
        .lines()
        .map(collapse)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    (title, text)
}

fn decode_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(p) = rest.find('&') {
        out.push_str(&rest[..p]);
        rest = &rest[p..];
        match rest[1..].find(';').filter(|&e| e <= 10) {
            Some(e) => match decode_entity(&rest[1..1 + e]) {
                Some(c) => {
                    out.push(c);
                    rest = &rest[e + 2..];
                }
                None => {
                    out.push('&');
                    rest = &rest[1..];
                }
            },
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn collapse(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn split_sentences(text: &str) -> Vec<String> {
    let mut sentences = Vec::new();
    for line in text.lines() {
        let mut current = String::new();
        let chars: Vec<char> = line.chars().collect();
        for (i, &c) in chars.iter().enumerate() {
            current.push(c);
            let terminal = matches!(c, '.' | '!' | '?' | '…');
            let next_is_break = chars.get(i + 1).is_none_or(|n| n.is_whitespace());
            // avoid splitting "3.5", "e.g." style fragments: need whitespace after
            if terminal && next_is_break {
                sentences.push(collapse(&current));
                current.clear();
            }
        }
        let tail = collapse(&current);
        if !tail.is_empty() {
            sentences.push(tail);
        }
    }
    sentences
}

fn words(s: &str) -> impl Iterator<Item = String> + '_ {
    s.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(|w| w.to_lowercase())
}

/// Pick up to `max_sentences` representative sentences, in original order.
pub fn summarize_text(text: &str, max_sentences: usize) -> Vec<String> {
    if max_sentences == 0 {
        return vec![];
    }
    let stop: HashSet<&str> = STOPWORDS.iter().copied().collect();
    let candidates: Vec<String> = split_sentences(text)
        .into_iter()
        .filter(|s| {
            let n = s.split_whitespace().count();
            (6..=60).contains(&n) && s.chars().any(char::is_alphabetic)
        })
        .collect();
    if candidates.is_empty() {
        return vec![];
    }
    let mut freq: HashMap<String, f64> = HashMap::new();
    for s in &candidates {
        for w in words(s).filter(|w| w.chars().count() > 2 && !stop.contains(w.as_str())) {
            *freq.entry(w).or_default() += 1.0;
        }
    }
    let mut scored: Vec<(usize, f64)> = candidates
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let ws: Vec<String> = words(s).filter(|w| w.chars().count() > 2 && !stop.contains(w.as_str())).collect();
            let base: f64 = ws.iter().map(|w| freq.get(w).copied().unwrap_or(0.0)).sum();
            let norm = base / (ws.len().max(1) as f64).sqrt();
            let lead = 1.0 + 0.5 / (1.0 + i as f64 / 3.0); // early sentences carry the topic
            (i, norm * lead)
        })
        .collect();
    scored.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));

    let mut picked: Vec<usize> = Vec::new();
    let mut seen: Vec<HashSet<String>> = Vec::new();
    for (i, _) in scored {
        let set: HashSet<String> = words(&candidates[i]).collect();
        // skip near-duplicates (>70% shared words with something already chosen)
        let dup = seen.iter().any(|o| {
            let shared = set.intersection(o).count() as f64;
            shared / (set.len().min(o.len()).max(1) as f64) > 0.7
        });
        if dup {
            continue;
        }
        seen.push(set);
        picked.push(i);
        if picked.len() == max_sentences {
            break;
        }
    }
    picked.sort_unstable();
    picked.into_iter().map(|i| candidates[i].clone()).collect()
}

/// Largest page we are willing to download for summarising.
pub const MAX_PAGE_BYTES: usize = 3 * 1024 * 1024;

/// "Sayfayı Özetle": fetch `url` directly from the device (https only, asked
/// of the shield first) and summarise it locally. No third-party service is
/// involved at any point.
#[cfg(feature = "http")]
pub fn fetch_summary(
    url: &str,
    shield: &crate::shield::Shield,
    max_sentences: usize,
) -> crate::Result<PageSummary> {
    use crate::shield::{Request, ResourceType};
    use crate::updater::{Fetcher, HttpFetcher};
    use crate::Error;

    let parsed = url::Url::parse(url.trim()).map_err(|_| Error::InvalidInput("invalid address"))?;
    if parsed.scheme() != "https" {
        return Err(Error::InvalidInput("only https pages can be summarised"));
    }
    let verdict = shield.check(&Request {
        url: parsed.as_str(),
        source_url: None,
        resource_type: ResourceType::Document,
    });
    if verdict.is_blocked() {
        return Err(Error::Blocked(parsed.host_str().unwrap_or_default().to_string()));
    }
    let bytes = HttpFetcher::with_user_agent("Mozilla/5.0 (compatible; KUZGUN)")
        .get(parsed.as_str(), MAX_PAGE_BYTES)?;
    Ok(summarize_html(&String::from_utf8_lossy(&bytes), max_sentences))
}

/// HTML → summary in one step.
pub fn summarize_html(html: &str, max_sentences: usize) -> PageSummary {
    let (title, text) = html_to_text(html);
    summarized(title, &text, max_sentences, "article", None)
}

/// Summary of the document on screen. A video is read from its captions and description.
pub fn summarize_extract(page: Extract, max_sentences: usize) -> PageSummary {
    let clip = |s: &str, n: usize| s.chars().take(n).collect::<String>();
    let name = |s: &str| Some(clip(&collapse(s), 300)).filter(|s| !s.is_empty());
    let video = page.kind == "video";
    let text = if video {
        // Captions often come without any punctuation: cut them where a breath would be.
        let spoken = clip(&page.transcript, MAX_TEXT_CHARS);
        let words: Vec<&str> = spoken.split_whitespace().collect();
        let marks = spoken.matches(['.', '!', '?', '…']).count();
        let spoken = if words.len() > 40 * marks.max(1) {
            words.chunks(25).map(|c| format!("{}.", c.join(" "))).collect::<Vec<_>>().join("\n")
        } else {
            spoken.clone()
        };
        format!("{}\n{spoken}\n{}", clip(&page.description, 5000), clip(&page.text, 20_000))
    } else {
        page.text
    };
    let text = clip(&text, MAX_TEXT_CHARS);
    summarized(name(&page.title), &text, max_sentences, if video { "video" } else { "article" }, name(&page.channel))
}

fn summarized(title: Option<String>, text: &str, max_sentences: usize, kind: &str, channel: Option<String>) -> PageSummary {
    let word_count = text.split_whitespace().count();
    let enough = word_count >= MIN_WORDS;
    PageSummary {
        title,
        word_count,
        sentences: if enough { summarize_text(text, max_sentences) } else { Vec::new() },
        figures: if enough { highlights::figures(text) } else { Vec::new() },
        critical: if enough { highlights::critical(text) } else { Vec::new() },
        kind: kind.into(),
        channel,
    }
}

#[cfg(test)]
mod tests;
