//! Named sessions. A capsule keeps the tabs of one work space with their order, pins and groups; saving it again
//! keeps the versions before. The last few sessions are kept by themselves, so that one that was lost can be chosen
//! again. Only addresses and titles are kept: no form text, no sign-in, nothing of a private tab.

use crate::{library, migrator::{SessionTab, VaultData}, Error, Result};
use serde::{Deserialize, Serialize};

pub const MAX_NAMED: usize = 50;
pub const MAX_AUTOMATIC: usize = 10;
pub const MAX_VERSIONS: usize = 5;
const MAX_NAME_CHARS: usize = 60;

/// Two tabs side by side, by their place in the list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pair {
    pub left: u16,
    pub right: u16,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Version {
    pub saved_ms: u64,
    pub tabs: Vec<SessionTab>,
    /// The tab in front, by its place in the list.
    pub active: u16,
    pub split: Option<Pair>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Capsule {
    pub id: String,
    pub name: String,
    /// Kept by itself when a session ended; not by the user.
    pub automatic: bool,
    /// Newest first; never empty.
    pub versions: Vec<Version>,
}

/// What a list shows: no addresses.
#[derive(Debug, Clone, Serialize)]
pub struct Card {
    pub id: String,
    pub name: String,
    pub automatic: bool,
    /// Time and number of tabs of each version, newest first.
    pub versions: Vec<(u64, usize)>,
}

fn tidy(mut version: Version, now_ms: u64) -> Result<Version> {
    let all = version.tabs.len();
    version.tabs = library::clean_tabs(version.tabs);
    if version.tabs.is_empty() {
        return Err(Error::InvalidInput("there is no page to keep"));
    }
    let last = version.tabs.len() - 1;
    // A dropped entry moves the ones after it, so places are kept only when every tab was.
    let same = all == version.tabs.len();
    version.active = if same { version.active.min(last as u16) } else { 0 };
    version.split = version.split.filter(|p| same && p.left != p.right && p.left.max(p.right) as usize <= last);
    version.saved_ms = now_ms;
    Ok(version)
}

/// Save under a name. The same name gets another version. Returns the id.
pub fn save(data: &mut VaultData, name: &str, version: Version, now_ms: u64) -> Result<String> {
    let name: String = name.trim().chars().filter(|c| !c.is_control()).take(MAX_NAME_CHARS).collect();
    if name.is_empty() {
        return Err(Error::InvalidInput("a session needs a name"));
    }
    let version = tidy(version, now_ms)?;
    if let Some(known) = data.capsules.iter_mut().find(|c| !c.automatic && c.name == name) {
        known.versions.insert(0, version);
        known.versions.truncate(MAX_VERSIONS);
        return Ok(known.id.clone());
    }
    if data.capsules.iter().filter(|c| !c.automatic).count() >= MAX_NAMED {
        return Err(Error::InvalidInput("too many saved sessions"));
    }
    let id = new_id(&name, now_ms);
    data.capsules.insert(0, Capsule { id: id.clone(), name, automatic: false, versions: vec![version] });
    Ok(id)
}

fn new_id(name: &str, now_ms: u64) -> String {
    crate::crypto::blake3_hex(format!("{now_ms}\n{name}").as_bytes())[..16].to_string()
}

/// Keep the session a vault was last closed with, before a new one replaces it. Returns whether anything was kept.
pub fn keep_last(data: &mut VaultData, now_ms: u64) -> bool {
    if !data.settings.save_history {
        return false;
    }
    let pages = |tabs: &[SessionTab]| tabs.iter().map(|t| (t.url.clone(), t.space.clone(), t.container.clone())).collect::<Vec<_>>();
    let known = data.capsules.iter().filter(|c| c.automatic).flat_map(|c| c.versions.first()).any(|v| pages(&v.tabs) == pages(&data.session));
    if known {
        return false;
    }
    let Ok(version) = tidy(Version { tabs: data.session.clone(), ..Default::default() }, now_ms) else { return false };
    data.capsules.insert(0, Capsule { id: new_id("", now_ms), name: String::new(), automatic: true, versions: vec![version] });
    let mut automatic = 0;
    data.capsules.retain(|c| {
        automatic += c.automatic as usize;
        !c.automatic || automatic <= MAX_AUTOMATIC
    });
    true
}

pub fn cards(data: &VaultData) -> Vec<Card> {
    let card = |c: &Capsule| Card { id: c.id.clone(), name: c.name.clone(), automatic: c.automatic, versions: c.versions.iter().map(|v| (v.saved_ms, v.tabs.len())).collect() };
    data.capsules.iter().map(card).collect()
}

pub fn version(data: &VaultData, id: &str, index: usize) -> Result<Version> {
    let capsule = data.capsules.iter().find(|c| c.id == id);
    capsule.and_then(|c| c.versions.get(index)).cloned().ok_or(Error::InvalidInput("no such session"))
}

pub fn remove(data: &mut VaultData, id: &str) {
    data.capsules.retain(|c| c.id != id);
}

/// What was kept without being asked for goes with the history and the session.
pub fn forget_automatic(data: &mut VaultData) {
    data.capsules.retain(|c| !c.automatic);
}

#[cfg(test)]
mod tests;
