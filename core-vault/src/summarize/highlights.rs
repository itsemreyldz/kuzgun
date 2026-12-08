//! The two other views of a page beside its three-line gist: the sentences that
//! carry figures and dates, and the ones that warn, set a condition or a deadline.
//! Both are word and digit matching on this computer, not understanding.

use super::{split_sentences, words};

/// Longest list either view shows.
const MOST: usize = 8;

/// Beginnings of words, so that endings do not matter.
const CRITICAL_STEMS: &[&str] = &[
    // tr
    "dikkat", "uyarı", "önemli", "zorunlu", "yasak", "gerekir", "gereklidir", "gerekmektedir", "koşul", "şartıyla",
    "iptal", "ceza", "tehlike", "kabul edilme",
    // en
    "warning", "important", "mandatory", "required", "deadline", "penalt", "danger", "prohibit", "cancel",
    // de
    "achtung", "warnung", "wichtig", "verboten", "gefahr", "erforderlich", "kündig",
    // ru
    "внимани", "предупрежд", "важно", "обязательн", "запрещ", "опасн", "штраф",
    // es
    "advertencia", "obligatori", "prohibid", "peligro",
    // fr
    "avertissement", "obligatoire", "interdit",
];

/// Too short or too common to match as the beginning of another word.
const CRITICAL_WORDS: &[&str] = &[
    "risk", "riskli", "şart", "must", "unless", "fee", "fees", "muss", "müssen", "frist", "strafe", "должен", "должны",
    "срок", "риск", "debe", "deben", "plazo", "multa", "riesgo", "importante", "attention", "doit", "doivent", "délai",
    "amende", "risque",
];

const CRITICAL_PHRASES: &[&str] = &["son tarih", "son gün", "aksi halde", "aksi takdirde", "no later than", "not allowed"];

/// Figures that say something on their own: money, shares, dates.
const STRONG: &[&str] = &[
    "tl", "lira", "usd", "eur", "euro", "dolar", "dollar", "percent", "yüzde", "ocak", "şubat", "mart", "nisan", "mayıs",
    "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık", "january", "february", "march", "april", "june",
    "july", "august", "september", "october", "november", "december",
];

fn candidates(text: &str) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    split_sentences(text)
        .into_iter()
        .filter(|s| (4..=60).contains(&s.split_whitespace().count()) && seen.insert(s.clone()))
        .collect()
}

/// Up to [`MOST`] sentences with a number in them, the telling ones first, shown in page order.
pub(super) fn figures(text: &str) -> Vec<String> {
    let all = candidates(text);
    let mut ranked: Vec<(u8, usize)> = all
        .iter()
        .enumerate()
        .filter(|(_, s)| s.bytes().any(|b| b.is_ascii_digit()))
        .map(|(i, s)| {
            let strong = s.contains(['%', '₺', '$', '€', '£']) || words(s).any(|w| STRONG.contains(&w.as_str()));
            (u8::from(!strong), i)
        })
        .collect();
    ranked.sort_unstable();
    let mut picked: Vec<usize> = ranked.into_iter().take(MOST).map(|(_, i)| i).collect();
    picked.sort_unstable();
    picked.into_iter().map(|i| all[i].clone()).collect()
}

/// Up to [`MOST`] sentences that warn, set a condition or a deadline, in page order.
pub(super) fn critical(text: &str) -> Vec<String> {
    candidates(text)
        .into_iter()
        .filter(|s| {
            let lower = s.to_lowercase();
            CRITICAL_PHRASES.iter().any(|p| lower.contains(p))
                || words(s).any(|w| CRITICAL_WORDS.contains(&w.as_str()) || CRITICAL_STEMS.iter().any(|stem| w.starts_with(stem)))
        })
        .take(MOST)
        .collect()
}
