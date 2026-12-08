//! The leak check, by k-anonymity: only the first five characters of a password's
//! SHA-1 leave the device; the match is made here. Passwords never leave the core.

use crate::migrator::VaultData;
use sha1::{Digest, Sha1};

pub const RANGE_URL: &str = "https://api.pwnedpasswords.com/range/";
const MAX_CHECKED: usize = 500;

/// What is needed to check one saved password, and to name it in the answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LeakQuery {
    pub id: String,
    pub title: String,
    pub username: String,
    /// The part that is sent.
    pub prefix: String,
    /// The part that stays.
    pub suffix: String,
}

pub fn range_of(password: &str) -> (String, String) {
    let hex: String = Sha1::digest(password.as_bytes()).iter().map(|b| format!("{b:02X}")).collect();
    let (prefix, suffix) = hex.split_at(5);
    (prefix.to_string(), suffix.to_string())
}

pub fn leak_queries(data: &VaultData) -> Vec<LeakQuery> {
    data.passwords
        .iter()
        .filter(|c| !c.password.is_empty())
        .take(MAX_CHECKED)
        .map(|c| {
            let (prefix, suffix) = range_of(&c.password);
            LeakQuery { id: c.id.clone(), title: c.title.clone(), username: c.username.clone(), prefix, suffix }
        })
        .collect()
}

/// How often `suffix` was seen in breaches, from a range answer (`SUFFIX:COUNT`
/// lines; padding lines count zero).
pub fn count_in(answer: &str, suffix: &str) -> u64 {
    answer
        .lines()
        .filter_map(|line| line.trim().split_once(':'))
        .find(|(found, _)| found.eq_ignore_ascii_case(suffix))
        .and_then(|(_, count)| count.parse().ok())
        .unwrap_or(0)
}
