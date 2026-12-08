//! The market strip and portfolio: what is held, and how the public answers of
//! the price sources are read. Everything is valued in Turkish lira.

use crate::migrator::VaultData;
use crate::rates::Rates;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const MAX_HOLDINGS: usize = 50;
const GRAMS_PER_OUNCE: f64 = 31.103_476_8;
pub const GOLD_URL: &str = "https://api.gold-api.com/price/XAU";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Asset {
    Fx,
    /// Grams of gold.
    Gold,
    Crypto,
    Stock,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Holding {
    pub asset: Asset,
    pub symbol: String,
    /// 0 = only watched.
    #[serde(default)]
    pub amount: f64,
    /// Lira paid for all of it; 0 = not said.
    #[serde(default)]
    pub cost: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Quote {
    pub asset: Asset,
    pub symbol: String,
    /// Lira for one unit (one gram for gold).
    pub lira: f64,
    /// Percent since the previous day, where the source says.
    pub change: Option<f64>,
}

/// The usual ticker or the source's own name for a coin.
pub fn coin(symbol: &str) -> String {
    let lower = symbol.trim().to_ascii_lowercase();
    match lower.as_str() {
        "btc" => "bitcoin",
        "eth" => "ethereum",
        "sol" => "solana",
        "xrp" => "ripple",
        "bnb" => "binancecoin",
        "ada" => "cardano",
        "doge" => "dogecoin",
        "avax" => "avalanche-2",
        "usdt" => "tether",
        _ => return lower,
    }
    .to_string()
}

fn symbol_of(asset: Asset, text: &str) -> Option<String> {
    let text = text.trim();
    let plain = |extra: &str, max: usize| !text.is_empty() && text.len() <= max && text.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(c));
    match asset {
        Asset::Gold => Some("XAU".into()),
        Asset::Fx => (text.len() == 3 && plain("", 3)).then(|| text.to_ascii_uppercase()),
        Asset::Crypto => plain("-", 40).then(|| coin(text)),
        Asset::Stock => plain(".-^=", 15).then(|| text.to_ascii_uppercase()),
    }
}

pub fn set_holdings(data: &mut VaultData, holdings: Vec<Holding>) -> Result<()> {
    if holdings.len() > MAX_HOLDINGS {
        return Err(Error::InvalidInput("too many holdings"));
    }
    let number = |n: f64| n.is_finite() && (0.0..1e15).contains(&n);
    let checked: Option<Vec<Holding>> = holdings
        .into_iter()
        .map(|h| {
            let symbol = symbol_of(h.asset, &h.symbol)?;
            (number(h.amount) && number(h.cost)).then_some(Holding { symbol, ..h })
        })
        .collect();
    data.addons.holdings = checked.ok_or(Error::InvalidInput("a symbol or number is not valid"))?;
    Ok(())
}

pub fn coins_url(ids: &[String]) -> String {
    format!("https://api.coingecko.com/api/v3/simple/price?ids={}&vs_currencies=try&include_24hr_change=true", ids.join(","))
}

pub fn parse_coin(answer: &str, id: &str) -> Option<(f64, Option<f64>)> {
    let value: Value = serde_json::from_str(answer).ok()?;
    let coin = &value[id];
    Some((coin["try"].as_f64().filter(|p| *p > 0.0)?, coin["try_24h_change"].as_f64()))
}

/// Dollars for an ounce of gold, as lira for a gram.
pub fn parse_gold(answer: &str, rates: &Rates) -> Option<f64> {
    let value: Value = serde_json::from_str(answer).ok()?;
    let ounce = value["price"].as_f64().filter(|p| *p > 0.0)?;
    Some(ounce * rates.lira_per.get("USD")? / GRAMS_PER_OUNCE)
}

pub fn stock_url(symbol: &str) -> String {
    let safe = symbol.replace('^', "%5E").replace('=', "%3D");
    format!("https://query1.finance.yahoo.com/v8/finance/chart/{safe}?range=1d&interval=1d")
}

pub fn parse_stock(answer: &str, rates: &Rates) -> Option<(f64, Option<f64>)> {
    let value: Value = serde_json::from_str(answer).ok()?;
    let meta = &value["chart"]["result"][0]["meta"];
    let price = meta["regularMarketPrice"].as_f64().filter(|p| *p > 0.0)?;
    let change = meta["regularMarketChangePercent"].as_f64().or_else(|| {
        let before = meta["chartPreviousClose"].as_f64().filter(|p| *p > 0.0)?;
        Some((price / before - 1.0) * 100.0)
    });
    // London quotes in pence.
    let (currency, scale) = match meta["currency"].as_str()? {
        "GBp" => ("GBP", 0.01),
        other => (other, 1.0),
    };
    Some((price * scale * rates.lira_per.get(currency)?, change))
}

/// `(worth now, paid)` in lira, over the holdings that have both a price and, for
/// the second number, a stated cost.
pub fn totals(holdings: &[Holding], quotes: &[Quote]) -> (f64, f64, f64) {
    let mut worth = 0.0;
    let mut paid = 0.0;
    let mut worth_of_paid = 0.0;
    for h in holdings {
        let Some(quote) = quotes.iter().find(|q| q.asset == h.asset && q.symbol == h.symbol) else { continue };
        let now = quote.lira * h.amount;
        worth += now;
        if h.cost > 0.0 && h.amount > 0.0 {
            paid += h.cost;
            worth_of_paid += now;
        }
    }
    (worth, paid, worth_of_paid)
}
