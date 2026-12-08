//! Price history: one line a day for each product page visited while the add-on
//! is on, and what that history says about a discount.

use crate::migrator::VaultData;
use serde::{Deserialize, Serialize};

pub const MAX_PRODUCTS: usize = 200;
const MAX_DAYS: usize = 180;
/// Below this many days of history nothing is said about a discount.
const ENOUGH_DAYS: u32 = 7;
/// Prices within one percent are the same price.
const SAME: f64 = 1.01;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Observation {
    /// Days since 1970.
    pub day: u32,
    pub price: f64,
    /// The crossed-out price the page showed; 0 when it showed none.
    #[serde(default)]
    pub claimed: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Tracked {
    pub url: String,
    pub name: String,
    #[serde(default)]
    pub currency: String,
    pub seen: Vec<Observation>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Verdict {
    /// Not enough days yet.
    Learning { days: u32 },
    /// No discount is claimed.
    NoClaim,
    /// The "old" price was never asked while we watched.
    Inflated { highest: f64, days: u32 },
    /// It was cheaper within the last 30 days.
    NotLowest { lowest: f64 },
    Real,
}

pub fn judge(tracked: &Tracked) -> Verdict {
    let Some((today, before)) = tracked.seen.split_last() else { return Verdict::Learning { days: 0 } };
    let days = before.first().map_or(0, |first| today.day.saturating_sub(first.day));
    if days < ENOUGH_DAYS {
        return Verdict::Learning { days };
    }
    if today.claimed <= today.price * SAME {
        return Verdict::NoClaim;
    }
    let highest = before.iter().map(|o| o.price).fold(0.0, f64::max);
    if today.claimed > highest * SAME {
        return Verdict::Inflated { highest, days };
    }
    let lowest = before.iter().filter(|o| o.day + 30 >= today.day).map(|o| o.price).fold(f64::INFINITY, f64::min);
    if today.price > lowest * SAME {
        return Verdict::NotLowest { lowest };
    }
    Verdict::Real
}

/// Record what a product page shows today and answer its history. A day keeps its
/// lowest price.
pub fn observe(data: &mut VaultData, url: &str, name: &str, currency: &str, price: f64, claimed: f64, day: u32) -> Option<Tracked> {
    if !(price.is_finite() && price > 0.0) || url.len() > 2048 || !url.starts_with("http") {
        return None;
    }
    let claimed = if claimed.is_finite() && claimed > price { claimed } else { 0.0 };
    let url = url.split('#').next().unwrap_or(url);
    let currency: String = currency.chars().take(8).collect();
    let list = &mut data.addons.prices;
    let mut tracked = match list.iter().position(|t| t.url == url) {
        // A different currency is a different history.
        Some(at) => Some(list.remove(at)).filter(|t| t.currency == currency),
        None => None,
    }
    .unwrap_or_else(|| Tracked { url: url.to_string(), name: String::new(), currency, seen: Vec::new() });
    tracked.name = name.trim().chars().take(200).collect();
    let now = Observation { day, price, claimed };
    match tracked.seen.last_mut() {
        Some(last) if last.day == day => {
            if price <= last.price {
                *last = now;
            }
        }
        // A clock set back adds nothing.
        Some(last) if last.day > day => {}
        _ => tracked.seen.push(now),
    }
    let extra = tracked.seen.len().saturating_sub(MAX_DAYS);
    tracked.seen.drain(..extra);
    // Most recently visited first; the one forgotten is the longest unvisited.
    list.insert(0, tracked.clone());
    list.truncate(MAX_PRODUCTS);
    Some(tracked)
}

pub fn forget(data: &mut VaultData, url: &str) {
    let url = url.split('#').next().unwrap_or(url);
    data.addons.prices.retain(|t| t.url != url);
}
