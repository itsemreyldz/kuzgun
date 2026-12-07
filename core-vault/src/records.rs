//! Secure notes, payment cards and snoozed tabs: the other things the vault
//! keeps besides logins.
//!
//! As with passwords, listing returns metadata without the secret; callers ask
//! for one entry by id when the user wants to see or use it. The card's
//! security code (CVV) is deliberately not a field: it is never stored.

use crate::migrator::{SnoozedTab, VaultData};
use crate::{crypto, Error, Result};
use serde::{Deserialize, Serialize};
use std::fmt;
use zeroize::Zeroize;

pub const MAX_NOTES: usize = 2_000;
pub const MAX_CARDS: usize = 100;
pub const MAX_SNOOZED: usize = 200;
const MAX_TITLE_CHARS: usize = 200;
const MAX_BODY_CHARS: usize = 100_000;
const MAX_HOLDER_CHARS: usize = 100;
const MAX_URL_LEN: usize = 2048;

fn random_id() -> Result<String> {
    Ok(crypto::random_bytes::<16>()?.iter().map(|b| format!("{b:02x}")).collect())
}

/// A free-text secret.
#[derive(Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct SecureNote {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub updated_ms: u64,
    /// The page the note is about; empty for a free note.
    #[serde(default)]
    pub url: String,
}

impl Drop for SecureNote {
    fn drop(&mut self) {
        self.title.zeroize();
        self.body.zeroize();
        self.url.zeroize();
    }
}

impl fmt::Debug for SecureNote {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SecureNote").field("id", &self.id).finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct NoteMeta {
    pub id: String,
    pub title: String,
    pub updated_ms: u64,
    pub url: String,
}

/// A payment card. No security code field on purpose.
#[derive(Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Card {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub holder: String,
    /// Digits only.
    pub number: String,
    #[serde(default)]
    pub exp_month: u8,
    /// Four digits.
    #[serde(default)]
    pub exp_year: u16,
}

impl Drop for Card {
    fn drop(&mut self) {
        self.holder.zeroize();
        self.number.zeroize();
    }
}

impl fmt::Debug for Card {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Card").field("id", &self.id).finish_non_exhaustive()
    }
}

/// What the user typed.
#[derive(Clone, Default, Deserialize)]
#[serde(default)]
pub struct CardInput {
    pub label: String,
    pub holder: String,
    pub number: String,
    pub exp_month: u8,
    pub exp_year: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CardMeta {
    pub id: String,
    pub label: String,
    pub holder: String,
    pub brand: &'static str,
    pub last4: String,
    pub exp_month: u8,
    pub exp_year: u16,
}

impl From<&Card> for CardMeta {
    fn from(c: &Card) -> Self {
        Self {
            id: c.id.clone(),
            label: c.label.clone(),
            holder: c.holder.clone(),
            brand: brand_of(&c.number),
            last4: c.number[c.number.len().saturating_sub(4)..].to_string(),
            exp_month: c.exp_month,
            exp_year: c.exp_year,
        }
    }
}

fn brand_of(number: &str) -> &'static str {
    let two: u32 = number.get(..2).and_then(|p| p.parse().ok()).unwrap_or(0);
    match number.as_bytes().first() {
        Some(b'4') => "Visa",
        Some(b'5') if (51..=55).contains(&two) => "Mastercard",
        Some(b'2') if (22..=27).contains(&two) => "Mastercard",
        Some(b'3') if two == 34 || two == 37 => "American Express",
        _ if number.starts_with("9792") => "Troy",
        _ => "Kart",
    }
}

/// The check digit every real card number satisfies: catches typos.
pub fn luhn_ok(digits: &str) -> bool {
    let sum: u32 = digits
        .bytes()
        .rev()
        .enumerate()
        .map(|(i, b)| {
            let d = u32::from(b.wrapping_sub(b'0'));
            if i % 2 == 1 {
                if d * 2 > 9 { d * 2 - 9 } else { d * 2 }
            } else {
                d
            }
        })
        .sum();
    !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()) && sum.is_multiple_of(10)
}

pub fn list_notes(data: &VaultData) -> Vec<NoteMeta> {
    let mut out: Vec<NoteMeta> = data
        .notes
        .iter()
        .map(|n| NoteMeta { id: n.id.clone(), title: n.title.clone(), updated_ms: n.updated_ms, url: n.url.clone() })
        .collect();
    out.sort_by_key(|n| std::cmp::Reverse(n.updated_ms));
    out
}

pub fn note<'a>(data: &'a VaultData, id: &str) -> Result<&'a SecureNote> {
    data.notes.iter().find(|n| n.id == id).ok_or(Error::InvalidInput("note not found"))
}

/// Create (`id: None`) or replace a note; returns its id.
pub fn save_note(data: &mut VaultData, id: Option<&str>, title: &str, body: &str, now_ms: u64) -> Result<String> {
    let title = title.trim();
    if title.chars().count() > MAX_TITLE_CHARS || body.chars().count() > MAX_BODY_CHARS {
        return Err(Error::InvalidInput("the note is too long"));
    }
    if title.is_empty() && body.trim().is_empty() {
        return Err(Error::InvalidInput("the note is empty"));
    }
    let title = if title.is_empty() {
        body.trim().lines().next().unwrap_or_default().chars().take(60).collect()
    } else {
        title.to_string()
    };
    match id {
        Some(id) => {
            let entry = data.notes.iter_mut().find(|n| n.id == id).ok_or(Error::InvalidInput("note not found"))?;
            entry.title.zeroize();
            entry.body.zeroize();
            (entry.title, entry.body, entry.updated_ms) = (title, body.to_string(), now_ms);
            Ok(id.to_string())
        }
        None => {
            if data.notes.len() >= MAX_NOTES {
                return Err(Error::InvalidInput("too many notes"));
            }
            let id = random_id()?;
            data.notes.push(SecureNote { id: id.clone(), title, body: body.to_string(), updated_ms: now_ms, url: String::new() });
            Ok(id)
        }
    }
}

/// A new note that belongs to a web page.
pub fn save_page_note(data: &mut VaultData, url: &str, title: &str, body: &str, now_ms: u64) -> Result<String> {
    if url.len() > MAX_URL_LEN || !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err(Error::InvalidInput("not a web page"));
    }
    let id = save_note(data, None, title, body, now_ms)?;
    if let Some(note) = data.notes.iter_mut().find(|n| n.id == id) {
        note.url = url.to_string();
    }
    Ok(id)
}

pub fn remove_note(data: &mut VaultData, id: &str) {
    data.notes.retain(|n| n.id != id);
}

pub fn list_cards(data: &VaultData) -> Vec<CardMeta> {
    data.cards.iter().map(CardMeta::from).collect()
}

pub fn card<'a>(data: &'a VaultData, id: &str) -> Result<&'a Card> {
    data.cards.iter().find(|c| c.id == id).ok_or(Error::InvalidInput("card not found"))
}

pub fn add_card(data: &mut VaultData, input: CardInput) -> Result<String> {
    if data.cards.len() >= MAX_CARDS {
        return Err(Error::InvalidInput("too many cards"));
    }
    let number: String = input.number.chars().filter(|c| !c.is_whitespace() && *c != '-').collect();
    if !(12..=19).contains(&number.len()) || !luhn_ok(&number) {
        return Err(Error::InvalidInput("the card number is not valid"));
    }
    if !(1..=12).contains(&input.exp_month) {
        return Err(Error::InvalidInput("the expiry month must be 1-12"));
    }
    let exp_year = if input.exp_year < 100 { input.exp_year + 2000 } else { input.exp_year };
    if !(2000..=2100).contains(&exp_year) {
        return Err(Error::InvalidInput("the expiry year is not valid"));
    }
    let holder: String = input.holder.trim().chars().take(MAX_HOLDER_CHARS).collect();
    let label = input.label.trim();
    let label = if label.is_empty() {
        format!("{} •••• {}", brand_of(&number), &number[number.len() - 4..])
    } else {
        label.chars().take(MAX_TITLE_CHARS).collect()
    };
    let id = random_id()?;
    data.cards.push(Card { id: id.clone(), label, holder, number, exp_month: input.exp_month, exp_year });
    Ok(id)
}

pub fn remove_card(data: &mut VaultData, id: &str) {
    data.cards.retain(|c| c.id != id);
}

/// Put a tab away until `wake_ms`.
pub fn snooze(data: &mut VaultData, url: &str, title: &str, wake_ms: u64, now_ms: u64) -> Result<String> {
    let web = url::Url::parse(url).is_ok_and(|u| matches!(u.scheme(), "http" | "https"));
    if !web || url.len() > MAX_URL_LEN {
        return Err(Error::InvalidInput("only web pages can be snoozed"));
    }
    if wake_ms <= now_ms {
        return Err(Error::InvalidInput("the time must be in the future"));
    }
    if data.snoozed.len() >= MAX_SNOOZED {
        return Err(Error::InvalidInput("too many snoozed tabs"));
    }
    let id = random_id()?;
    let title = title.chars().take(MAX_TITLE_CHARS).collect();
    data.snoozed.push(SnoozedTab { id: id.clone(), url: url.to_string(), title, wake_ms });
    data.snoozed.sort_by_key(|t| t.wake_ms);
    Ok(id)
}

/// Take the tabs whose time has come out of the vault.
pub fn wake_due(data: &mut VaultData, now_ms: u64) -> Vec<SnoozedTab> {
    let (due, later): (Vec<_>, Vec<_>) = std::mem::take(&mut data.snoozed).into_iter().partition(|t| t.wake_ms <= now_ms);
    data.snoozed = later;
    due
}

pub fn remove_snoozed(data: &mut VaultData, id: &str) {
    data.snoozed.retain(|t| t.id != id);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(number: &str) -> CardInput {
        CardInput { number: number.into(), exp_month: 4, exp_year: 29, ..Default::default() }
    }

    #[test]
    fn notes_are_created_edited_listed_newest_first_and_removed() {
        let mut d = VaultData::default();
        let a = save_note(&mut d, None, "A", "gizli", 10).unwrap();
        let b = save_note(&mut d, None, "", "İlk satır\nikinci", 20).unwrap();
        assert_eq!(list_notes(&d).iter().map(|n| n.title.as_str()).collect::<Vec<_>>(), ["İlk satır", "A"]);
        save_note(&mut d, Some(&a), "A2", "yeni", 30).unwrap();
        let page = save_page_note(&mut d, "https://a.example/x", "", "sayfa notu", 5).unwrap();
        assert_eq!(list_notes(&d).iter().find(|n| n.id == page).unwrap().url, "https://a.example/x");
        assert!(save_page_note(&mut d, "file:///x", "", "y", 5).is_err());
        remove_note(&mut d, &page);
        assert_eq!(list_notes(&d)[0].id, a);
        assert_eq!(note(&d, &a).unwrap().body, "yeni");
        remove_note(&mut d, &b);
        assert!(note(&d, &b).is_err());
        assert!(save_note(&mut d, None, " ", "  ", 1).is_err());
        assert!(save_note(&mut d, Some("missing"), "x", "", 1).is_err());
    }

    #[test]
    fn cards_are_checked_and_listed_without_the_number() {
        let mut d = VaultData::default();
        add_card(&mut d, input("4111 1111 1111 1111")).unwrap();
        let meta = list_cards(&d).remove(0);
        assert_eq!((meta.brand, meta.last4.as_str(), meta.exp_year), ("Visa", "1111", 2029));
        assert_eq!(meta.label, "Visa •••• 1111");
        assert!(!serde_json::to_string(&meta).unwrap().contains("4111111111111111"));
        for bad in ["4111 1111 1111 1112", "123", "abcdabcdabcdabcd", ""] {
            assert!(add_card(&mut d, input(bad)).is_err(), "{bad:?}");
        }
        assert!(add_card(&mut d, CardInput { exp_month: 13, ..input("4111111111111111") }).is_err());
        let id = meta.id;
        remove_card(&mut d, &id);
        assert!(d.cards.is_empty());
    }

    #[test]
    fn luhn_and_brands() {
        assert!(luhn_ok("5555555555554444") && luhn_ok("378282246310005"));
        assert!(!luhn_ok("") && !luhn_ok("12a4"));
        assert_eq!(brand_of("5555555555554444"), "Mastercard");
        assert_eq!(brand_of("378282246310005"), "American Express");
        assert_eq!(brand_of("9792000000000001"), "Troy");
    }

    #[test]
    fn snoozed_tabs_wake_in_order_and_only_when_due() {
        let mut d = VaultData::default();
        snooze(&mut d, "https://b.example/", "B", 200, 0).unwrap();
        let a = snooze(&mut d, "https://a.example/", "A", 100, 0).unwrap();
        assert_eq!(d.snoozed[0].id, a);
        assert!(wake_due(&mut d, 99).is_empty());
        let woken = wake_due(&mut d, 100);
        assert_eq!(woken.len(), 1);
        assert_eq!(woken[0].title, "A");
        assert_eq!(d.snoozed.len(), 1);
        assert!(snooze(&mut d, "file:///c", "x", 500, 0).is_err());
        assert!(snooze(&mut d, "https://x.example/", "x", 5, 5).is_err());
        let id = d.snoozed[0].id.clone();
        remove_snoozed(&mut d, &id);
        assert!(d.snoozed.is_empty());
    }
}
