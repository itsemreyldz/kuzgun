//! News feeds (RSS 2.0, RSS 1.0 and Atom). Only titles, addresses and dates are
//! kept: no pictures, markup or tracking pixels ever reach the interface.

use crate::{Error, Result};
use serde::Serialize;

pub const MAX_FEED_BYTES: usize = 2 * 1024 * 1024;
const MAX_ITEMS: usize = 15;
const MAX_TITLE_CHARS: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FeedItem {
    pub title: String,
    /// As written in the feed; may be relative.
    pub url: String,
    pub published: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Feed {
    pub title: String,
    pub items: Vec<FeedItem>,
}

type Node<'a, 'i> = roxmltree::Node<'a, 'i>;

fn children<'a, 'i>(node: Node<'a, 'i>, name: &'a str) -> impl Iterator<Item = Node<'a, 'i>> {
    node.children().filter(move |c| c.is_element() && c.tag_name().name() == name)
}

fn text(node: Node, name: &str) -> String {
    let raw: String = children(node, name).next().into_iter().flat_map(|c| c.descendants()).filter_map(|d| d.is_text().then(|| d.text()).flatten()).collect();
    raw.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MAX_TITLE_CHARS).collect()
}

/// Atom keeps the address in an attribute; RSS in the element itself.
fn address(entry: Node) -> String {
    let atom = children(entry, "link")
        .find(|l| l.attribute("href").is_some() && l.attribute("rel").is_none_or(|r| r == "alternate"))
        .and_then(|l| l.attribute("href"));
    match atom {
        Some(href) => href.trim().to_string(),
        None => children(entry, "link").next().and_then(|l| l.text()).unwrap_or_default().trim().to_string(),
    }
}

pub fn parse(xml: &str) -> Result<Feed> {
    let bad = Error::InvalidInput("not a news feed");
    if xml.len() > MAX_FEED_BYTES {
        return Err(bad);
    }
    // Document type declarations are refused by the parser, so no entity tricks.
    let Ok(document) = roxmltree::Document::parse(xml.trim_start_matches('\u{feff}').trim_start()) else { return Err(bad) };
    let top = document.root_element();
    let (head, list, entry) = match top.tag_name().name() {
        "rss" => {
            let Some(channel) = children(top, "channel").next() else { return Err(bad) };
            (channel, channel, "item")
        }
        "RDF" => (children(top, "channel").next().unwrap_or(top), top, "item"),
        "feed" => (top, top, "entry"),
        _ => return Err(bad),
    };
    let items = children(list, entry)
        .map(|e| FeedItem {
            title: text(e, "title"),
            url: address(e),
            published: ["pubDate", "published", "updated", "date"].iter().map(|n| text(e, n)).find(|t| !t.is_empty()).unwrap_or_default(),
        })
        .filter(|i| !i.title.is_empty() && !i.url.is_empty())
        .take(MAX_ITEMS)
        .collect();
    Ok(Feed { title: text(head, "title"), items })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_rss_and_keeps_only_words_and_addresses() {
        let feed = parse(
            r#"<?xml version="1.0"?><rss version="2.0"><channel><title>Haber</title>
            <item><title><![CDATA[ Birinci   haber ]]></title><link> https://h.example/1 </link><pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate>
              <description>&lt;img src="https://iz.example/p.gif"&gt;</description></item>
            <item><title>Adressiz</title></item></channel></rss>"#,
        )
        .unwrap();
        assert_eq!(feed.title, "Haber");
        assert_eq!(feed.items, [FeedItem { title: "Birinci haber".into(), url: "https://h.example/1".into(), published: "Mon, 07 Dec 2026 10:00:00 GMT".into() }]);
    }

    #[test]
    fn reads_atom_and_refuses_other_files() {
        let feed = parse(
            r#"<feed xmlns="http://www.w3.org/2005/Atom"><title>Günlük</title><entry><title>Yazı</title>
            <link rel="self" href="https://a.example/feed"/><link href="/yazi"/><updated>2026-12-07T10:00:00Z</updated></entry></feed>"#,
        )
        .unwrap();
        assert_eq!((feed.items[0].url.as_str(), feed.items[0].published.as_str()), ("/yazi", "2026-12-07T10:00:00Z"));
        assert!(parse("<html><body/></html>").is_err());
        assert!(parse("düz metin").is_err());
        assert!(parse(r#"<!DOCTYPE rss [<!ENTITY a "b">]><rss><channel/></rss>"#).is_err());
    }
}
