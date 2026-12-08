//! Per-site privacy choices (wipe on close, blocked request hosts), mail aliases
//! and passkeys.
//!
//! A choice is kept under the host name itself, not under a guessed
//! "registrable domain": without the public suffix list a guess could make one
//! site's wipe take another site's data with it.

use crate::migrator::VaultData;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use std::fmt;
use zeroize::Zeroize;

pub const MAX_PASSKEYS: usize = 200;
const MAX_CHOICES: usize = 500;

/// The name a per-site choice is kept under: the host, without `www.`.
pub fn site_key(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    let host = parsed.host_str()?.trim_end_matches('.').to_ascii_lowercase();
    Some(host.strip_prefix("www.").unwrap_or(&host).to_string())
}

/// `host` is `name` or lies below it.
fn within(host: &str, name: &str) -> bool {
    host == name || host.strip_suffix(name).is_some_and(|rest| rest.ends_with('.'))
}

/// The choice in `keys` that covers the page at `url`.
pub fn shreds(keys: &[String], url: &str) -> Option<String> {
    let host = site_key(url)?;
    keys.iter().find(|k| within(&host, k)).cloned()
}

pub fn set_shred(data: &mut VaultData, url: &str, on: bool) -> Result<String> {
    let key = site_key(url).ok_or(Error::InvalidInput("not a web page"))?;
    // Switching off on a page lifts whatever covered it.
    data.shred_sites.retain(|k| if on { *k != key } else { !within(&key, k) });
    if on {
        if data.shred_sites.len() >= MAX_CHOICES {
            return Err(Error::InvalidInput("too many sites"));
        }
        data.shred_sites.push(key.clone());
    }
    Ok(key)
}

/// The chosen sites that `closed` pages were on and no `open` page shows.
pub fn to_wipe(chosen: &[String], closed: &[String], open: &[String]) -> Vec<String> {
    let shows = |urls: &[String], key: &str| urls.iter().any(|u| site_key(u).is_some_and(|host| within(&host, key)));
    chosen.iter().filter(|key| shows(closed, key) && !shows(open, key)).cloned().collect()
}

/// The origins whose storage goes with the site `key`: its usual ones and the
/// ones among `seen` that lie within it.
pub fn origins_of<'a>(key: &str, seen: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let mut out = vec![format!("https://{key}"), format!("http://{key}")];
    // An address given as numbers has no "www."; the engine refuses such an origin.
    if !key.starts_with('[') && key.parse::<std::net::IpAddr>().is_err() {
        out.extend([format!("https://www.{key}"), format!("http://www.{key}")]);
    }
    for url in seen {
        if out.len() >= 100 || !site_key(url).is_some_and(|host| within(&host, key)) {
            continue;
        }
        let Ok(parsed) = url::Url::parse(url) else { continue };
        let origin = parsed.origin().ascii_serialization();
        if !out.contains(&origin) {
            out.push(origin);
        }
    }
    out
}

pub const MAX_HOSTS: usize = 200;

/// What one page has called so far: counted by host, in memory only.
#[derive(Debug, Default)]
pub struct Traffic {
    page: String,
    hosts: std::collections::HashMap<String, (u32, u32)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HostRow {
    pub host: String,
    pub count: u32,
    /// How many of them were refused.
    pub stopped: u32,
}

impl Traffic {
    pub fn page(&self) -> &str {
        &self.page
    }

    pub fn note(&mut self, page: &str, request: &str, stopped: bool) {
        if self.page != page {
            self.page = page.to_string();
            self.hosts.clear();
        }
        let Some(host) = url::Url::parse(request).ok().filter(|u| matches!(u.scheme(), "http" | "https" | "ws" | "wss")).and_then(|u| u.host_str().map(str::to_ascii_lowercase)) else {
            return;
        };
        if self.hosts.len() >= MAX_HOSTS && !self.hosts.contains_key(&host) {
            return;
        }
        let row = self.hosts.entry(host).or_default();
        row.0 = row.0.saturating_add(1);
        row.1 = row.1.saturating_add(u32::from(stopped));
    }

    /// Busiest first, then by name.
    pub fn rows(&self) -> Vec<HostRow> {
        let mut rows: Vec<HostRow> = self.hosts.iter().map(|(host, &(count, stopped))| HostRow { host: host.clone(), count, stopped }).collect();
        rows.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.host.cmp(&b.host)));
        rows
    }
}

/// A cookie of this domain was set by the site `key`, or is sent to it.
pub fn cookie_belongs(domain: &str, key: &str) -> bool {
    let domain = domain.trim_start_matches('.').to_ascii_lowercase();
    // The engine never keeps a cookie for a public suffix, so a parent is safe.
    within(&domain, key) || within(key, &domain)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BlockedHost {
    /// The site the choice was made on.
    pub site: String,
    /// Requests to this host (and below it) are refused there.
    pub host: String,
}

fn host_name(text: &str) -> Option<String> {
    let host = text.trim().trim_end_matches('.').to_ascii_lowercase();
    let label = |l: &str| !l.is_empty() && !l.starts_with('-') && !l.ends_with('-') && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    (host.len() <= 253 && host.split('.').all(label)).then_some(host)
}

pub fn set_blocked(data: &mut VaultData, page: &str, host: &str, on: bool) -> Result<()> {
    let site = site_key(page).ok_or(Error::InvalidInput("not a web page"))?;
    let host = host_name(host).ok_or(Error::InvalidInput("not a host name"))?;
    data.blocked_hosts.retain(|b| b.site != site || b.host != host);
    if !on {
        return Ok(());
    }
    // Refusing the page's own name (or a parent of it) would refuse the page.
    if within(&site, &host) || within(&format!("www.{site}"), &host) {
        return Err(Error::InvalidInput("that is the page itself"));
    }
    if data.blocked_hosts.len() >= MAX_CHOICES {
        return Err(Error::InvalidInput("too many blocked hosts"));
    }
    data.blocked_hosts.push(BlockedHost { site, host });
    Ok(())
}

/// Did the user block this request on this page's site?
pub fn blocked(list: &[BlockedHost], page: &str, request: &str) -> bool {
    if list.is_empty() {
        return false;
    }
    let (Some(page), Some(host)) = (site_key(page), url::Url::parse(request).ok().and_then(|u| u.host_str().map(str::to_ascii_lowercase))) else {
        return false;
    };
    list.iter().any(|b| within(&page, &b.site) && within(&host, &b.host))
}

fn address(text: &str) -> Option<(&str, &str)> {
    let text = text.trim();
    let (local, domain) = text.split_once('@')?;
    let fine = text.len() <= 254
        && !local.is_empty()
        && !domain.contains('@')
        && domain.contains('.')
        && host_name(domain).is_some()
        && !text.chars().any(|c| c.is_whitespace() || c.is_control() || "<>(),;:\"\\".contains(c));
    fine.then_some((local, domain))
}

/// Six characters to tell one alias from another; nothing is derived from them.
pub fn random_tag() -> Result<String> {
    // 32 symbols, so every byte maps to one without favouring any.
    const SYMBOLS: &[u8; 32] = b"abcdefghijklmnopqrstuvwx23456789";
    Ok(crate::crypto::random_bytes::<6>()?.iter().map(|b| SYMBOLS[usize::from(b % 32)] as char).collect())
}

/// `name+site-random@domain`: mail still reaches the user, and shows who passed it on.
pub fn alias(own: &str, site: &str, random: &str) -> Option<String> {
    let (local, domain) = address(own)?;
    let local = local.split('+').next().filter(|l| !l.is_empty())?;
    let name: String = site.split('.').next().unwrap_or_default().chars().filter(char::is_ascii_alphanumeric).collect();
    // The part before "@" may hold 64 characters at most.
    let local: String = local.chars().take(40).collect();
    let room = 64usize.saturating_sub(local.len() + random.len() + 2);
    let name: String = name.chars().take(room).collect();
    Some(format!("{local}+{name}-{random}@{domain}"))
}

pub fn set_alias_address(data: &mut VaultData, text: &str) -> Result<()> {
    let text = text.trim();
    if !text.is_empty() && address(text).is_none() {
        return Err(Error::InvalidInput("not a mail address"));
    }
    data.alias_address = text.to_string();
    Ok(())
}

/// A passkey made by a site, as the engine hands it out. Wiped when dropped.
#[derive(Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Passkey {
    #[serde(default)]
    pub credential_id: String,
    #[serde(default)]
    pub rp_id: String,
    #[serde(default)]
    pub user_handle: String,
    #[serde(default)]
    pub user_name: String,
    #[serde(default)]
    pub user_display_name: String,
    /// Base64 PKCS#8.
    #[serde(default)]
    pub private_key: String,
    #[serde(default)]
    pub resident: bool,
    #[serde(default)]
    pub sign_count: u32,
    #[serde(default)]
    pub backup_eligible: bool,
    #[serde(default)]
    pub backup_state: bool,
    #[serde(default)]
    pub created_ms: u64,
    #[serde(default)]
    pub used_ms: u64,
}

impl Drop for Passkey {
    fn drop(&mut self) {
        self.private_key.zeroize();
        self.user_handle.zeroize();
        self.user_name.zeroize();
        self.user_display_name.zeroize();
    }
}

impl fmt::Debug for Passkey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Passkey").field("rp_id", &self.rp_id).finish_non_exhaustive()
    }
}

/// The passkeys the page at `url` may be offered.
pub fn passkeys_for<'a>(keys: &'a [Passkey], url: &str) -> Vec<&'a Passkey> {
    let Some(host) = url::Url::parse(url).ok().and_then(|u| u.host_str().map(str::to_ascii_lowercase)) else { return Vec::new() };
    keys.iter().filter(|k| within(&host, &k.rp_id)).collect()
}

/// Add or refresh passkeys; answers how many are new.
pub fn keep_passkeys(data: &mut VaultData, found: Vec<Passkey>, now_ms: u64) -> usize {
    let mut new = 0;
    for mut key in found {
        if key.credential_id.is_empty() || key.private_key.is_empty() || key.rp_id.is_empty() {
            continue;
        }
        key.used_ms = now_ms;
        let known = data.passkeys.iter().position(|k| k.credential_id == key.credential_id && k.rp_id == key.rp_id);
        match known {
            Some(i) => {
                key.created_ms = data.passkeys[i].created_ms;
                data.passkeys[i] = key;
            }
            None if data.passkeys.len() < MAX_PASSKEYS => {
                key.created_ms = now_ms;
                data.passkeys.push(key);
                new += 1;
            }
            None => {}
        }
    }
    new
}

#[cfg(test)]
mod tests;
