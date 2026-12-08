//! The two add-ons that ask the internet something, when the user opens them:
//! public price sources, and the leaked-password range service.

use crate::{CmdError, CmdResult};
use core_vault::addons::{self, Asset, Holding, LeakQuery, Quote};
use core_vault::rates;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(12);
const MAX_ANSWER: u64 = 4 * 1024 * 1024;

pub(super) fn get(url: &str, https_only: bool, padded: bool) -> Option<String> {
    let config = ureq::Agent::config_builder().timeout_global(Some(TIMEOUT)).https_only(https_only).max_redirects(0).build();
    let mut request = ureq::Agent::new_with_config(config).get(url).header("user-agent", "Mozilla/5.0 (compatible; KUZGUN)");
    // Answers of one size, so that their length says nothing about the question.
    if padded {
        request = request.header("add-padding", "true");
    }
    let mut response = request.call().ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.body_mut().with_config().limit(MAX_ANSWER).read_to_string().ok()
}

#[derive(Debug, Serialize)]
pub struct Market {
    /// The central bank's date for the currency rates.
    date: String,
    quotes: Vec<Quote>,
    worth: f64,
    paid: f64,
    worth_of_paid: f64,
    /// Symbols no source answered for.
    failed: Vec<String>,
}

/// Dollar, euro, gold and bitcoin are always shown; then what is held.
pub fn market(holdings: &[Holding]) -> CmdResult<Market> {
    let bank = get(rates::SOURCE_URL, true, false).ok_or_else(|| CmdError::new("network", "the central bank did not answer"))?;
    let rates = rates::parse(&bank)?;
    let mut wanted: Vec<(Asset, String)> = vec![(Asset::Fx, "USD".into()), (Asset::Fx, "EUR".into()), (Asset::Gold, "XAU".into()), (Asset::Crypto, "bitcoin".into())];
    for h in holdings {
        let pair = (h.asset, h.symbol.clone());
        if !wanted.contains(&pair) {
            wanted.push(pair);
        }
    }
    let coins: Vec<String> = wanted.iter().filter(|(a, _)| *a == Asset::Crypto).map(|(_, s)| s.clone()).collect();
    let coin_answer = get(&addons::coins_url(&coins), true, false).unwrap_or_default();
    let gold = get(addons::GOLD_URL, true, false).and_then(|answer| addons::parse_gold(&answer, &rates));

    let mut quotes = Vec::new();
    let mut failed = Vec::new();
    for (asset, symbol) in wanted {
        let found = match asset {
            Asset::Fx => rates.lira_per.get(&symbol).map(|lira| (*lira, None)),
            Asset::Gold => gold.map(|lira| (lira, None)),
            Asset::Crypto => addons::parse_coin(&coin_answer, &symbol),
            Asset::Stock => get(&addons::stock_url(&symbol), true, false).and_then(|answer| addons::parse_stock(&answer, &rates)),
        };
        match found {
            Some((lira, change)) => quotes.push(Quote { asset, symbol, lira, change }),
            None => failed.push(symbol),
        }
    }
    let (worth, paid, worth_of_paid) = addons::totals(holdings, &quotes);
    Ok(Market { date: rates.date, quotes, worth, paid, worth_of_paid, failed })
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Leaked {
    id: String,
    title: String,
    username: String,
    /// Times seen in breaches.
    seen: u64,
}

#[derive(Debug, Serialize)]
pub struct Leaks {
    checked: usize,
    found: Vec<Leaked>,
    /// Entries that could not be checked.
    unchecked: usize,
}

/// One request for each different five-character prefix.
pub fn leaks(base: &str, https_only: bool, queries: Vec<LeakQuery>) -> CmdResult<Leaks> {
    let prefixes: BTreeSet<&str> = queries.iter().map(|q| q.prefix.as_str()).collect();
    let answers: HashMap<&str, String> = prefixes.into_iter().filter_map(|p| Some((p, get(&format!("{base}{p}"), https_only, true)?))).collect();
    if answers.is_empty() && !queries.is_empty() {
        return Err(CmdError::new("network", "the leak service did not answer"));
    }
    let mut result = Leaks { checked: 0, found: Vec::new(), unchecked: 0 };
    for q in &queries {
        let Some(answer) = answers.get(q.prefix.as_str()) else {
            result.unchecked += 1;
            continue;
        };
        result.checked += 1;
        let seen = addons::count_in(answer, &q.suffix);
        if seen > 0 {
            result.found.push(Leaked { id: q.id.clone(), title: q.title.clone(), username: q.username.clone(), seen });
        }
    }
    result.found.sort_by_key(|l| std::cmp::Reverse(l.seen));
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    #[test]
    fn asks_with_the_prefix_only_and_matches_here() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/range/", listener.local_addr().unwrap());
        let (prefix, suffix) = addons::range_of("password");
        let answer = format!("{suffix}:7\r\n");
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut asked = [0u8; 2048];
            let n = stream.read(&mut asked).unwrap();
            let _ = write!(stream, "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}", answer.len());
            String::from_utf8_lossy(&asked[..n]).into_owned()
        });
        let query = LeakQuery { id: "1".into(), title: "Site".into(), username: "ada".into(), prefix: prefix.clone(), suffix: suffix.clone() };
        let found = leaks(&base, false, vec![query.clone(), LeakQuery { id: "2".into(), ..query }]).unwrap();
        let asked = server.join().unwrap();
        assert!(asked.starts_with(&format!("GET /range/{prefix} ")), "{asked}");
        assert!(asked.to_ascii_lowercase().contains("add-padding: true"));
        assert!(!asked.contains(&suffix) && !asked.contains("password") && !asked.contains("ada"));
        assert_eq!((found.checked, found.found.len(), found.found[0].seen), (2, 2, 7));
    }
}
