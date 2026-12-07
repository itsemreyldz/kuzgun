//! Exchange rates for the address-bar converter, read from the central bank's
//! public daily file (a static XML document; nothing about the user is sent).

use crate::{Error, Result};
use serde::Serialize;
use std::collections::BTreeMap;

pub const SOURCE_URL: &str = "https://www.tcmb.gov.tr/kurlar/today.xml";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Rates {
    /// The bank's date for these rates (`MM/DD/YYYY`).
    pub date: String,
    /// Turkish lira for one unit of each currency, `TRY` included.
    pub lira_per: BTreeMap<String, f64>,
}

/// The text between `<tag>` and `</tag>` inside `block`.
fn element<'a>(block: &'a str, tag: &str) -> Option<&'a str> {
    let start = block.find(&format!("<{tag}>"))? + tag.len() + 2;
    let end = start + block[start..].find(&format!("</{tag}>"))?;
    Some(block[start..end].trim())
}

fn attribute<'a>(block: &'a str, name: &str) -> Option<&'a str> {
    let start = block.find(&format!(" {name}=\""))? + name.len() + 3;
    let end = start + block[start..].find('"')?;
    Some(&block[start..end])
}

pub fn parse(xml: &str) -> Result<Rates> {
    let date = attribute(xml.split("<Currency ").next().unwrap_or_default(), "Date").unwrap_or_default().to_string();
    let mut lira_per = BTreeMap::from([("TRY".to_string(), 1.0)]);
    for block in xml.split("<Currency ").skip(1) {
        let Some(code) = attribute(&format!(" {block}"), "CurrencyCode").map(str::to_string) else { continue };
        let number = |tag| element(block, tag).and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite() && *v > 0.0);
        let unit = number("Unit").unwrap_or(1.0);
        if let Some(price) = number("ForexSelling").or_else(|| number("ForexBuying")) {
            if code.len() == 3 && code.bytes().all(|b| b.is_ascii_uppercase()) {
                lira_per.insert(code, price / unit);
            }
        }
    }
    if lira_per.len() < 2 {
        return Err(Error::Corrupted("no rates in the bank's file"));
    }
    Ok(Rates { date, lira_per })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<Tarih_Date Tarih="04.12.2026" Date="12/04/2026">
    <Currency CrossOrder="0" Kod="USD" CurrencyCode="USD">
        <Unit>1</Unit><ForexBuying>40.1000</ForexBuying><ForexSelling>40.2000</ForexSelling>
    </Currency>
    <Currency CrossOrder="1" Kod="JPY" CurrencyCode="JPY">
        <Unit>100</Unit><ForexBuying>26.0</ForexBuying><ForexSelling>27.0</ForexSelling>
    </Currency>
    <Currency CrossOrder="2" Kod="XDR" CurrencyCode="XDR">
        <Unit>1</Unit><ForexBuying>55.5</ForexBuying><ForexSelling></ForexSelling>
    </Currency>
</Tarih_Date>"#;

    #[test]
    fn rates_are_read_per_single_unit() {
        let r = parse(SAMPLE).unwrap();
        assert_eq!(r.date, "12/04/2026");
        assert_eq!(r.lira_per["USD"], 40.2);
        assert_eq!(r.lira_per["JPY"], 0.27);
        assert_eq!(r.lira_per["XDR"], 55.5, "falls back to the buying rate");
        assert_eq!(r.lira_per["TRY"], 1.0);
    }

    #[test]
    fn junk_is_an_error() {
        for junk in ["", "<html>503</html>", "<Currency CurrencyCode=\"USD\"><ForexSelling>abc</ForexSelling></Currency>"] {
            assert!(parse(junk).is_err(), "{junk}");
        }
    }
}
