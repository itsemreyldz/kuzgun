//! Suggest what to black out on a page: Turkish ID numbers, IBANs, card numbers,
//! e-mail addresses, phone numbers and address lines, in the words OCR read.
//! Suggestions only: the user looks over them and may add more.

use serde::{Deserialize, Serialize};

/// One word and where it is, in fractions of the page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Word {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    NationalId,
    Iban,
    Card,
    Email,
    Phone,
    Address,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Finding {
    pub kind: Kind,
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Where words that were looked for stand on a page.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Every place where `wanted` is read, whatever its case and accents; words stay whole.
pub fn locate(lines: &[Vec<Word>], wanted: &str) -> Vec<Place> {
    let wanted = crate::library::fold(wanted.trim());
    let mut out = Vec::new();
    if wanted.is_empty() {
        return out;
    }
    for line in lines {
        let mut text = String::new();
        let mut ends = Vec::new();
        for word in line {
            text.push_str(&crate::library::fold(&word.text));
            ends.push(text.len());
            text.push(' ');
        }
        for (from, hit) in text.match_indices(&wanted) {
            let to = from + hit.trim_end().len();
            let first = ends.partition_point(|&end| end <= from);
            let last = ends.partition_point(|&end| end < to).min(line.len() - 1);
            let found = boxed(Kind::Address, &line[first..=last.max(first)]);
            out.push(Place { x: found.x, y: found.y, w: found.w, h: found.h });
        }
    }
    out
}

/// A number written in groups spans at most this many words.
const MAX_GROUPS: usize = 9;
const ADDRESS_WORDS: [&str; 16] =
    ["mah", "mahallesi", "mahalle", "sok", "sokak", "sk", "cad", "caddesi", "cd", "bulvarı", "blv", "apt", "apartmanı", "daire", "kat", "no"];

fn digits(s: &str) -> Option<Vec<u32>> {
    s.chars().map(|c| c.to_digit(10)).collect()
}

pub fn is_national_id(s: &str) -> bool {
    let Some(d) = digits(s).filter(|d| d.len() == 11 && d[0] != 0) else { return false };
    let odd: u32 = d[..9].iter().step_by(2).sum();
    let even: u32 = d[1..8].iter().step_by(2).sum();
    (odd * 7 + 100 - even) % 10 == d[9] && d[..10].iter().sum::<u32>() % 10 == d[10]
}

pub fn is_iban(s: &str) -> bool {
    let b = s.as_bytes();
    if !(15..=34).contains(&b.len()) || !s.is_ascii() || !b[..2].iter().all(u8::is_ascii_uppercase) || !b[2..4].iter().all(u8::is_ascii_digit) {
        return false;
    }
    // Move the first four to the end, letters become 10..35, the whole is 1 modulo 97.
    b[4..]
        .iter()
        .chain(&b[..4])
        .try_fold(0u32, |rest, &c| {
            let value = (c as char).to_digit(36)?;
            Some((rest * if value > 9 { 100 } else { 10 } + value) % 97)
        })
        == Some(1)
}

pub fn is_card(s: &str) -> bool {
    let Some(d) = digits(s).filter(|d| (13..=19).contains(&d.len()) && (2..=6).contains(&d[0])) else { return false };
    let sum: u32 = d.iter().rev().enumerate().map(|(i, &n)| if i % 2 == 1 { n * 2 / 10 + n * 2 % 10 } else { n }).sum();
    sum.is_multiple_of(10)
}

fn is_email(s: &str) -> bool {
    s.split_once('@').is_some_and(|(name, host)| !name.is_empty() && host.contains('.') && !host.starts_with('.') && !host.ends_with('.'))
}

/// `+90 5xx …`, `0 5xx …` and the like.
fn is_phone(s: &str) -> bool {
    let rest = s.strip_prefix("+90").or_else(|| s.strip_prefix('0')).unwrap_or("");
    rest.len() == 10 && rest.starts_with(['2', '3', '4', '5']) && rest.bytes().all(|b| b.is_ascii_digit())
}

fn kind_of(joined: &str) -> Option<Kind> {
    if is_email(joined) {
        Some(Kind::Email)
    } else if is_iban(joined) {
        Some(Kind::Iban)
    } else if is_phone(joined) {
        Some(Kind::Phone)
    } else if is_national_id(joined) {
        Some(Kind::NationalId)
    } else if is_card(joined) {
        Some(Kind::Card)
    } else {
        None
    }
}

/// A word without the punctuation around it and the separators inside numbers.
fn bare(word: &str) -> String {
    let trimmed = word.trim_matches(|c: char| !c.is_alphanumeric() && c != '+');
    if trimmed.contains('@') {
        return trimmed.to_string();
    }
    trimmed.chars().filter(|c| !matches!(c, '-' | '(' | ')' | '.')).collect()
}

fn boxed(kind: Kind, words: &[Word]) -> Finding {
    let left = words.iter().map(|w| w.x).fold(f64::MAX, f64::min);
    let top = words.iter().map(|w| w.y).fold(f64::MAX, f64::min);
    let right = words.iter().map(|w| w.x + w.w).fold(0.0, f64::max);
    let bottom = words.iter().map(|w| w.y + w.h).fold(0.0, f64::max);
    Finding { kind, text: words.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" "), x: left, y: top, w: right - left, h: bottom - top }
}

fn is_address(line: &[Word]) -> bool {
    let marks = line
        .iter()
        .filter(|w| {
            let word = w.text.to_lowercase();
            let head = word.split([':', '.', '/']).next().unwrap_or("");
            ADDRESS_WORDS.contains(&head)
        })
        .count();
    marks >= 2
}

/// What looks private in these lines of words.
pub fn find(lines: &[Vec<Word>]) -> Vec<Finding> {
    let mut out = Vec::new();
    for line in lines {
        if is_address(line) {
            out.push(boxed(Kind::Address, line));
            continue;
        }
        let mut at = 0;
        while at < line.len() {
            // The longest run of words that makes one number or address wins.
            let found = (at + 1..=line.len().min(at + MAX_GROUPS)).rev().find_map(|end| {
                let joined: String = line[at..end].iter().map(|w| bare(&w.text)).collect();
                let kind = kind_of(&joined)?;
                (kind != Kind::Email || end == at + 1).then_some((kind, end))
            });
            match found {
                Some((kind, end)) => {
                    out.push(boxed(kind, &line[at..end]));
                    at = end;
                }
                None => at += 1,
            }
        }
    }
    out
}

#[cfg(test)]
mod tests;
