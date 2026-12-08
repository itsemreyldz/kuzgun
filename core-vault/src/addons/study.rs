//! What the citation and flashcard add-ons keep.

use crate::migrator::VaultData;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};

pub const MAX_SOURCES: usize = 500;
pub const MAX_FLASHCARDS: usize = 2000;
const MAX_FIELD: usize = 500;
const MAX_SIDE: usize = 600;

/// One work in the bibliography. Dates are `YYYY`, `YYYY-MM` or `YYYY-MM-DD`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Source {
    pub url: String,
    pub title: String,
    pub authors: Vec<String>,
    pub published: String,
    pub accessed: String,
    pub site: String,
    pub journal: String,
    pub volume: String,
    pub issue: String,
    pub pages: String,
    pub publisher: String,
    pub doi: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Flashcard {
    pub front: String,
    pub back: String,
    /// The page it came from.
    #[serde(default)]
    pub url: String,
}

fn cut(text: &mut String, max: usize) {
    *text = text.trim().chars().take(max).collect();
}

/// Keep a source; one with the same address replaces the old one.
pub fn save_source(data: &mut VaultData, mut source: Source) -> Result<()> {
    for field in [
        &mut source.title,
        &mut source.published,
        &mut source.accessed,
        &mut source.site,
        &mut source.journal,
        &mut source.volume,
        &mut source.issue,
        &mut source.pages,
        &mut source.publisher,
        &mut source.doi,
    ] {
        cut(field, MAX_FIELD);
    }
    cut(&mut source.url, 2048);
    source.authors.iter_mut().for_each(|a| cut(a, MAX_FIELD));
    source.authors.retain(|a| !a.is_empty());
    source.authors.truncate(30);
    if source.url.is_empty() || source.title.is_empty() {
        return Err(Error::InvalidInput("a source needs an address and a title"));
    }
    let list = &mut data.addons.sources;
    match list.iter().position(|s| s.url == source.url) {
        Some(at) => list[at] = source,
        None if list.len() < MAX_SOURCES => list.push(source),
        None => return Err(Error::InvalidInput("the bibliography is full")),
    }
    Ok(())
}

pub fn remove_source(data: &mut VaultData, url: &str) {
    data.addons.sources.retain(|s| s.url != url);
}

/// Add cards, skipping ones already there. How many were added.
pub fn add_cards(data: &mut VaultData, cards: Vec<Flashcard>) -> Result<usize> {
    let mut added = 0;
    for mut card in cards {
        cut(&mut card.front, MAX_SIDE);
        cut(&mut card.back, MAX_SIDE);
        cut(&mut card.url, 2048);
        let known = data.addons.cards.iter().any(|c| c.front == card.front && c.back == card.back);
        if card.front.is_empty() || card.back.is_empty() || known {
            continue;
        }
        if data.addons.cards.len() >= MAX_FLASHCARDS {
            return Err(Error::InvalidInput("the deck is full"));
        }
        data.addons.cards.push(card);
        added += 1;
    }
    Ok(added)
}

pub fn remove_card(data: &mut VaultData, front: &str, back: &str) {
    data.addons.cards.retain(|c| c.front != front || c.back != back);
}
