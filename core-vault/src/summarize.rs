//! On-device page summarisation ("Sayfayı Özetle").
//!
//! No model, no server: HTML is reduced to readable text and the most
//! representative sentences are selected with a classic extractive method
//! (term-frequency scoring with stop-word removal and a lead-position bonus).

use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PageSummary {
    pub title: Option<String>,
    pub sentences: Vec<String>,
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
    PageSummary {
        title,
        word_count,
        sentences: if word_count < MIN_WORDS { Vec::new() } else { summarize_text(text, max_sentences) },
        kind: kind.into(),
        channel,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ARTICLE: &str = r#"<!doctype html><html><head><title>Güneş Enerjisi &amp; Gelecek</title>
        <style>.x{color:red}</style><script>var secret = "do not leak this sentence appears in script.";</script></head>
        <body><nav>Ana Sayfa Haberler İletişim</nav>
        <article><h1>Güneş enerjisi yükseliyor</h1>
        <p>Güneş enerjisi santralleri dünyada elektrik üretiminin en hızlı büyüyen kaynağı haline geldi. Güneş paneli maliyetleri son on yılda belirgin biçimde düştü.</p>
        <p>Uzmanlara göre güneş enerjisi yatırımları önümüzdeki yıllarda da artarak devam edecek. Panel verimliliği her yıl biraz daha iyileşiyor.</p>
        <p>Kısa cümle.</p>
        <p>Depolama teknolojileri gelişince güneş enerjisinin geceleri de kullanılabilmesi mümkün olacak &mdash; bu da şebeke dengesini değiştirecek.</p>
        </article><footer>Telif hakkı saklıdır.</footer></body></html>"#;

    #[test]
    fn html_is_reduced_to_text_without_scripts_or_styles() {
        let (title, text) = html_to_text(ARTICLE);
        assert_eq!(title.as_deref(), Some("Güneş Enerjisi & Gelecek"));
        assert!(text.contains("Güneş enerjisi santralleri"));
        assert!(!text.contains("secret") && !text.contains("color:red"));
        assert!(text.contains("— bu da şebeke"), "entities decoded: {text}");
        assert!(text.lines().count() >= 5, "block tags become line breaks");
    }

    #[test]
    fn summary_selects_on_topic_sentences_in_original_order() {
        let s = summarize_html(ARTICLE, 2);
        assert_eq!(s.sentences.len(), 2);
        assert!(s.sentences.iter().all(|x| x.to_lowercase().contains("güneş")));
        let (_, text) = html_to_text(ARTICLE);
        let pos: Vec<usize> = s.sentences.iter().map(|x| text.find(x.as_str()).unwrap()).collect();
        assert!(pos.windows(2).all(|w| w[0] < w[1]), "order preserved");
        assert!(s.word_count > 40);
        assert!(!s.sentences.iter().any(|x| x == "Kısa cümle."), "too-short sentences are ignored");
    }

    #[test]
    fn duplicates_are_not_repeated() {
        let t = "Rust is a systems language focused on safety and speed for everyone. \
                 Rust is a systems language focused on safety and speed for everyone. \
                 Cargo manages dependencies and builds for Rust projects across many platforms.";
        let s = summarize_text(t, 3);
        assert_eq!(s.len(), 2);
    }

    #[test]
    fn degenerate_inputs_never_panic() {
        for html in ["", "<", "<<<>>>", "<p", "<script>never closed", "<!-- unterminated", "&", "&#xZZ; &#99999999; &;",
                     "<title>x", "<p>ünï©ode 日本語。これは文です。</p>", "\u{0}\u{1}"] {
            let _ = summarize_html(html, 3);
        }
        assert!(summarize_text("", 3).is_empty());
        assert!(summarize_text("no terminal punctuation here but it is long enough to count", 0).is_empty());
        assert_eq!(summarize_html("<p>Hello</p>", 3).sentences.len(), 0);
    }

    #[cfg(feature = "http")]
    #[test]
    fn fetch_summary_refuses_before_any_network_io() {
        use crate::shield::Shield;
        let shield = Shield::new_empty();
        shield.hot_reload("||blocked.example^$document\n").unwrap();
        let code = |u: &str| fetch_summary(u, &shield, 3).unwrap_err().code();
        assert_eq!(code("not a url"), "invalid_input");
        assert_eq!(code("http://plain.example/"), "invalid_input", "https only");
        assert_eq!(code("file:///etc/passwd"), "invalid_input");
        assert_eq!(code("https://blocked.example/a"), "blocked");
    }

    #[test]
    fn entities_decode_correctly() {
        assert_eq!(decode_text("a &amp; b &lt;c&gt; &#65;&#x42; &unknown; &"), "a & b <c> AB &unknown; &");
    }

    #[test]
    fn decimals_do_not_split_sentences() {
        let s = split_sentences("Pi is roughly 3.14159 in value. Next one starts here.");
        assert_eq!(s.len(), 2);
        assert!(s[0].contains("3.14159"));
    }

    #[test]
    fn menus_and_footers_are_left_out_and_links_keep_their_spaces() {
        let html = "<body><header>Üst</header><nav><a>Gündem</a></nav><div><a>Hakkında</a><a>Basın</a></div><aside>Reklam</aside><footer>Telif</footer><button>Paylaş</button></body>";
        assert_eq!(html_to_text(html).1, "Hakkında Basın");
    }

    fn extract(kind: &str) -> Extract {
        Extract { kind: kind.into(), title: "Başlık".into(), ..Default::default() }
    }

    #[test]
    fn a_page_with_too_little_to_say_gets_no_summary() {
        let s = summarize_extract(Extract { text: "Hakkında Basın Telif hakkı İletişim İçerik üreticileri Reklam Geliştiriciler.".into(), ..extract("article") }, 4);
        assert!(s.sentences.is_empty());
        assert_eq!(s.title.as_deref(), Some("Başlık"));
        assert_eq!(s.kind, "article");
        assert_eq!(s.channel, None);
    }

    #[test]
    fn a_video_is_summarised_from_its_captions_and_description() {
        // Automatic captions have no punctuation at all.
        let transcript = "kuzgunlar alet kullanmayı birbirlerinden öğrenir ve bunu yıllarca hatırlar ".repeat(12);
        let s = summarize_extract(
            Extract { channel: "Kuş Kanalı".into(), transcript, description: "Kuzgun zekâsı üzerine kısa bir anlatım.".into(), ..extract("video") },
            3,
        );
        assert_eq!(s.kind, "video");
        assert_eq!(s.channel.as_deref(), Some("Kuş Kanalı"));
        assert!(!s.sentences.is_empty() && s.sentences.len() <= 3);
        assert!(s.sentences.iter().all(|x| x.split_whitespace().count() <= 40), "{:?}", s.sentences);
        assert!(s.word_count >= 40);
    }

    #[test]
    fn what_a_page_sends_is_bounded() {
        let s = summarize_extract(Extract { text: "uzun bir cümle burada duruyor. ".repeat(40_000), title: "x".repeat(5000), ..extract("evil") }, 3);
        assert_eq!(s.kind, "article");
        assert!(s.title.unwrap().chars().count() <= 300);
        assert!(s.word_count <= MAX_TEXT_CHARS / 4);
    }
}
