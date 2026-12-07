//! Things the user asks KUZGUN to repeat: watching a value on a page, and opening
//! a set of pages in one go.

use crate::{ai, crypto, migrator::VaultData, Error, Result};
use serde::{Deserialize, Serialize};
use url::Url;

pub const MIN_MINUTES: u32 = 15;
const MAX_MINUTES: u32 = 24 * 60;
const MAX_WATCHERS: usize = 30;
const MAX_MACROS: usize = 20;
const MAX_MACRO_PAGES: usize = 20;
pub const MAX_VALUE_CHARS: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Watcher {
    pub id: String,
    pub url: String,
    pub label: String,
    /// CSS selector of the watched element.
    pub selector: String,
    pub value: String,
    #[serde(default)]
    pub previous: String,
    #[serde(default)]
    pub checked_ms: u64,
    #[serde(default)]
    pub changed_ms: u64,
    pub every_min: u32,
    /// Only tell when a price goes down.
    #[serde(default)]
    pub only_drop: bool,
    /// Optional address on this computer or network that is told about a change.
    #[serde(default)]
    pub webhook: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct WatcherInput {
    pub url: String,
    pub label: String,
    pub selector: String,
    pub value: String,
    pub every_min: u32,
    #[serde(default)]
    pub only_drop: bool,
    #[serde(default)]
    pub webhook: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Macro {
    pub name: String,
    pub urls: Vec<String>,
    /// Show the first two side by side.
    #[serde(default)]
    pub split: bool,
    /// `""` leaves the window, `"all"` spans every screen, else a screen number.
    #[serde(default)]
    pub screen: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Change {
    pub label: String,
    pub url: String,
    pub before: String,
    pub after: String,
}

fn web(url: &str) -> Result<Url> {
    Url::parse(url)
        .ok()
        .filter(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
        .ok_or(Error::InvalidInput("not a web address"))
}

/// A value as it is compared: runs of white space are one space.
pub fn tidy(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MAX_VALUE_CHARS).collect()
}

pub fn add_watcher(data: &mut VaultData, input: WatcherInput, now_ms: u64) -> Result<String> {
    if data.watchers.len() >= MAX_WATCHERS {
        return Err(Error::InvalidInput("too many watched values"));
    }
    web(&input.url)?;
    let value = tidy(&input.value);
    if value.is_empty() || input.selector.trim().is_empty() || input.selector.len() > 500 {
        return Err(Error::InvalidInput("nothing to watch"));
    }
    let webhook = input.webhook.trim().to_string();
    if !webhook.is_empty() && !ai::is_local(&web(&webhook)?) {
        return Err(Error::InvalidInput("only an address on this network can be told"));
    }
    let id = crypto::blake3_hex(format!("{}|{}|{now_ms}", input.url, input.selector).as_bytes())[..16].to_string();
    let label = match tidy(&input.label) {
        l if l.is_empty() => input.url.clone(),
        l => l,
    };
    data.watchers.push(Watcher {
        id: id.clone(),
        url: input.url,
        label,
        selector: input.selector,
        value,
        previous: String::new(),
        checked_ms: now_ms,
        changed_ms: 0,
        every_min: input.every_min.clamp(MIN_MINUTES, MAX_MINUTES),
        only_drop: input.only_drop,
        webhook,
    });
    Ok(id)
}

pub fn remove_watcher(data: &mut VaultData, id: &str) {
    data.watchers.retain(|w| w.id != id);
}

/// When the next check is due, if anything is watched.
pub fn next_due_ms(data: &VaultData) -> Option<u64> {
    data.watchers.iter().map(|w| w.checked_ms + u64::from(w.every_min) * 60_000).min()
}

/// The amount written in a price, whichever way it separates thousands.
pub fn price(text: &str) -> Option<f64> {
    let start = text.find(|c: char| c.is_ascii_digit())?;
    let number: String = text[start..].chars().take_while(|c| c.is_ascii_digit() || matches!(c, '.' | ',')).collect();
    let number = number.trim_end_matches(['.', ',']);
    // The last separator is a decimal one only when it is not followed by three digits.
    let decimal = number.rfind(['.', ',']).filter(|at| number.len() - at - 1 != 3);
    let plain: String = number
        .char_indices()
        .filter_map(|(i, c)| match c {
            '.' | ',' if Some(i) == decimal => Some('.'),
            '.' | ',' => None,
            digit => Some(digit),
        })
        .collect();
    plain.parse().ok()
}

/// Record what the page shows now. Answers the change worth telling about.
pub fn observe(watcher: &mut Watcher, seen: &str, now_ms: u64) -> Option<Change> {
    watcher.checked_ms = now_ms;
    let seen = tidy(seen);
    if seen.is_empty() || seen == watcher.value {
        return None;
    }
    let before = std::mem::replace(&mut watcher.value, seen);
    let dropped = matches!((price(&before), price(&watcher.value)), (Some(a), Some(b)) if b < a);
    watcher.previous.clone_from(&before);
    watcher.changed_ms = now_ms;
    (!watcher.only_drop || dropped).then(|| Change {
        label: watcher.label.clone(),
        url: watcher.url.clone(),
        before,
        after: watcher.value.clone(),
    })
}

/// Add a macro, replacing the one with the same name.
pub fn save_macro(data: &mut VaultData, mut value: Macro) -> Result<()> {
    value.name = tidy(&value.name).chars().take(40).collect();
    value.urls.retain(|u| web(u).is_ok());
    value.urls.truncate(MAX_MACRO_PAGES);
    if value.name.is_empty() || value.urls.is_empty() {
        return Err(Error::InvalidInput("a macro needs a name and at least one web page"));
    }
    if !(value.screen.is_empty() || value.screen == "all" || value.screen.parse::<u8>().is_ok()) {
        return Err(Error::InvalidInput("unknown screen"));
    }
    match data.macros.iter().position(|m| m.name == value.name) {
        Some(at) => data.macros[at] = value,
        None if data.macros.len() < MAX_MACROS => data.macros.push(value),
        None => return Err(Error::InvalidInput("too many macros")),
    }
    Ok(())
}

pub fn remove_macro(data: &mut VaultData, name: &str) {
    data.macros.retain(|m| m.name != name);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input() -> WatcherInput {
        WatcherInput {
            url: "https://magaza.example/urun".into(),
            label: "Kulaklık".into(),
            selector: "#fiyat".into(),
            value: "  1.299,90 \n TL ".into(),
            every_min: 1,
            only_drop: true,
            webhook: String::new(),
        }
    }

    #[test]
    fn reads_prices_in_both_notations() {
        assert_eq!(price("1.299,90 TL"), Some(1299.90));
        assert_eq!(price("$1,299.90"), Some(1299.90));
        assert_eq!(price("Fiyat: 12.500 ₺"), Some(12500.0));
        assert_eq!(price("99,5."), Some(99.5));
        assert_eq!(price("Tükendi"), None);
    }

    #[test]
    fn tells_only_about_a_drop_when_asked() {
        let mut data = VaultData::default();
        add_watcher(&mut data, input(), 1000).unwrap();
        assert_eq!(next_due_ms(&data), Some(1000 + 15 * 60_000));
        let w = &mut data.watchers[0];
        assert_eq!(observe(w, "1.299,90 TL", 2000), None);
        assert_eq!(observe(w, "1.399,00 TL", 3000), None);
        let change = observe(w, "999,00 TL", 4000).unwrap();
        assert_eq!((change.before.as_str(), change.after.as_str()), ("1.399,00 TL", "999,00 TL"));
        // A page that lost the element changes nothing.
        assert_eq!(observe(w, "   ", 5000), None);
        assert_eq!(w.value, "999,00 TL");
    }

    #[test]
    fn refuses_a_webhook_outside_the_local_network() {
        let mut data = VaultData::default();
        let mut bad = input();
        bad.webhook = "https://toplayici.example/al".into();
        assert!(add_watcher(&mut data, bad, 1).is_err());
        let mut good = input();
        good.webhook = "http://192.168.1.10:8123/api".into();
        assert!(add_watcher(&mut data, good, 1).is_ok());
    }

    #[test]
    fn keeps_one_macro_per_name() {
        let mut data = VaultData::default();
        let m = Macro { name: "Sabah".into(), urls: vec!["https://a.example/".into(), "javascript:alert(1)".into()], split: true, screen: "all".into() };
        save_macro(&mut data, m.clone()).unwrap();
        save_macro(&mut data, Macro { split: false, ..m.clone() }).unwrap();
        assert_eq!(data.macros.len(), 1);
        assert_eq!(data.macros[0].urls, ["https://a.example/"]);
        assert!(save_macro(&mut data, Macro { screen: "x".into(), ..m }).is_err());
    }
}
