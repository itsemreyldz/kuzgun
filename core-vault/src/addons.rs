//! The built-in add-ons: which are switched on, and what they keep in the vault.
//! An add-on that is off reads nothing, sends nothing and loads nothing.

use crate::migrator::VaultData;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};

mod focus;
mod leaks;
mod market;
mod tunnel;
mod prices;
mod study;
pub use focus::*;
pub use leaks::*;
pub use market::*;
pub use tunnel::*;
pub use prices::*;
pub use study::*;

/// Every built-in add-on that exists.
pub const IDS: [&str; 10] = ["prices", "market", "focus", "feeds", "design", "leaks", "cite", "traps", "cards", "tunnel"];

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Addons {
    #[serde(default)]
    pub on: Vec<String>,
    /// The bibliography.
    #[serde(default)]
    pub sources: Vec<Source>,
    #[serde(default)]
    pub cards: Vec<Flashcard>,
    #[serde(default)]
    pub prices: Vec<Tracked>,
    /// Sites closed during a focus session.
    #[serde(default)]
    pub blocked: Vec<String>,
    /// Feed items already opened, oldest first.
    #[serde(default)]
    pub read: Vec<String>,
    #[serde(default)]
    pub holdings: Vec<Holding>,
    /// Show the market strip under the pages.
    #[serde(default)]
    pub strip: bool,
    #[serde(default)]
    pub tunnels: Vec<Tunnel>,
    /// Work space → tunnel every tab of it goes through.
    #[serde(default)]
    pub space_tunnels: std::collections::BTreeMap<String, String>,
    /// Installed third-party tools and themes (`crate::sdk`).
    #[serde(default)]
    pub packages: Vec<crate::sdk::Package>,
    #[serde(default)]
    pub look: Option<crate::sdk::Look>,
}

pub fn is_on(data: &VaultData, id: &str) -> bool {
    data.addons.on.iter().any(|a| a == id)
}

/// Refuses when the add-on is switched off: what the shell asks before acting.
pub fn require(data: &VaultData, id: &str) -> Result<()> {
    if is_on(data, id) {
        Ok(())
    } else {
        Err(Error::InvalidInput("the add-on is switched off"))
    }
}

const MAX_READ: usize = 1500;

pub fn mark_read(data: &mut VaultData, urls: Vec<String>) {
    for url in urls.into_iter().filter(|u| u.len() <= 2048 && u.starts_with("http")) {
        data.addons.read.retain(|r| *r != url);
        data.addons.read.push(url);
    }
    let extra = data.addons.read.len().saturating_sub(MAX_READ);
    data.addons.read.drain(..extra);
}

pub fn set_on(data: &mut VaultData, id: &str, on: bool) -> Result<()> {
    if !IDS.contains(&id) {
        return Err(Error::InvalidInput("unknown add-on"));
    }
    data.addons.on.retain(|a| a != id);
    if on {
        data.addons.on.push(id.to_string());
    }
    Ok(())
}

/// What a page add-on runs in the page to read it; `None` for the others.
pub fn page_script(id: &str) -> Option<&'static str> {
    match id {
        "prices" => Some(include_str!("addons/prices.js")),
        "design" => Some(include_str!("addons/design.js")),
        "cite" => Some(include_str!("addons/cite.js")),
        "traps" => Some(include_str!("addons/traps.js")),
        "cards" => Some(include_str!("addons/text.js")),
        _ => None,
    }
}

#[cfg(test)]
mod tests;
