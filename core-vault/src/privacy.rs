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
mod tests {
    use super::*;
    use crate::migrator::VaultData;

    #[test]
    fn a_choice_covers_the_host_and_what_is_below_it_only() {
        assert_eq!(site_key("https://www.Shop.com.pl./a?b").as_deref(), Some("shop.com.pl"));
        assert_eq!(site_key("http://127.0.0.1:8080/").as_deref(), Some("127.0.0.1"));
        assert_eq!(site_key("file:///c/x.html"), None);
        let mut data = VaultData::default();
        set_shred(&mut data, "https://www.shop.com.pl/", true).unwrap();
        set_shred(&mut data, "https://shop.com.pl/", true).unwrap();
        assert_eq!(data.shred_sites, ["shop.com.pl"], "once");
        let of = |url| shreds(&data.shred_sites, url);
        assert_eq!(of("https://m.shop.com.pl/x").as_deref(), Some("shop.com.pl"));
        assert_eq!(of("https://other.com.pl/"), None);
        assert_eq!(of("https://notshop.com.pl/"), None);

        // Cookies the site set or can read: its own, below it, and the parent's.
        for domain in ["shop.com.pl", ".shop.com.pl", "www.shop.com.pl", ".img.shop.com.pl"] {
            assert!(cookie_belongs(domain, "shop.com.pl"), "{domain}");
        }
        assert!(cookie_belongs(".example.org", "shop.example.org"), "a parent cookie reaches this site");
        for domain in ["other.com.pl", "notshop.com.pl", "shop.com.pl.evil.net"] {
            assert!(!cookie_belongs(domain, "shop.com.pl"), "{domain}");
        }
        set_shred(&mut data, "https://m.shop.com.pl/", false).unwrap();
        assert!(data.shred_sites.is_empty(), "switching off on a page lifts what covered it");
        assert!(set_shred(&mut data, "about:blank", true).is_err());
    }

    #[test]
    fn only_a_chosen_site_that_was_left_behind_is_wiped() {
        let urls = |l: &[&str]| l.iter().map(|u| u.to_string()).collect::<Vec<_>>();
        let chosen = urls(&["shop.example", "bank.example"]);
        let closed = urls(&["https://m.shop.example/cart", "https://news.test/"]);
        assert_eq!(to_wipe(&chosen, &closed, &[]), ["shop.example"]);
        assert!(to_wipe(&chosen, &closed, &urls(&["https://shop.example/"])).is_empty(), "still open elsewhere");
        assert!(to_wipe(&chosen, &urls(&["https://news.test/"]), &[]).is_empty());

        let seen = ["https://login.shop.example/a", "http://shop.example:8080/", "https://other.test/", "https://login.shop.example/b"];
        let origins = origins_of("shop.example", seen);
        for o in ["https://shop.example", "http://shop.example", "https://www.shop.example", "https://login.shop.example", "http://shop.example:8080"] {
            assert!(origins.iter().any(|x| x == o), "{o} in {origins:?}");
        }
        assert_eq!(origins.len(), 6, "each once, nobody else: {origins:?}");
        // "www.127.0.0.1" is no address at all, and the engine refuses it.
        assert_eq!(origins_of("127.0.0.1", ["http://127.0.0.1:5000/a"]), ["https://127.0.0.1", "http://127.0.0.1", "http://127.0.0.1:5000"]);
        assert_eq!(origins_of("[::1]", []), ["https://[::1]", "http://[::1]"]);
    }

    #[test]
    fn a_blocked_host_counts_only_on_the_site_it_was_blocked_on() {
        let mut data = VaultData::default();
        let page = "https://www.news.example/story";
        set_blocked(&mut data, page, "CDN.metrics.test", true).unwrap();
        let check = |p, r| blocked(&data.blocked_hosts, p, r);
        assert!(check(page, "https://cdn.metrics.test/p.js"));
        assert!(check("https://news.example/", "https://a.cdn.metrics.test/p.js"));
        assert!(!check("https://other.example/", "https://cdn.metrics.test/p.js"));
        assert!(!check(page, "https://metrics.test/p.js"), "only what was chosen and below");

        for own in ["news.example", "www.news.example", "example"] {
            assert!(set_blocked(&mut data, page, own, true).is_err(), "{own}: the page itself stays reachable");
        }
        for bad in ["", "a b", "https://x.test/", "x.test/path", "..", "-"] {
            assert!(set_blocked(&mut data, page, bad, true).is_err(), "{bad:?}");
        }
        set_blocked(&mut data, page, "cdn.metrics.test", false).unwrap();
        assert!(data.blocked_hosts.is_empty());
    }

    #[test]
    fn an_alias_is_the_users_own_address_with_a_tag() {
        assert_eq!(alias("deniz@posta.example", "shop.com.pl", "k7q2").as_deref(), Some("deniz+shop-k7q2@posta.example"));
        assert_eq!(alias("deniz+eski@posta.example", "a-b.example", "x1").as_deref(), Some("deniz+ab-x1@posta.example"));
        let long = alias(&format!("{}@posta.example", "a".repeat(60)), "averyveryverylongname.example", "k7q2").unwrap();
        assert!(long.split('@').next().unwrap().len() <= 64, "{long}");
        for bad in ["", "deniz", "@posta.example", "deniz@posta", "de niz@posta.example", "a@b@c.example"] {
            assert_eq!(alias(bad, "shop.example", "x"), None, "{bad:?}");
        }
        let mut data = VaultData::default();
        set_alias_address(&mut data, "  deniz@posta.example ").unwrap();
        assert_eq!(data.alias_address, "deniz@posta.example");
        assert!(set_alias_address(&mut data, "yanlış").is_err());
        set_alias_address(&mut data, "").unwrap();
        assert!(data.alias_address.is_empty());
    }

    fn key(id: &str, rp: &str, count: u32) -> Passkey {
        let mut key = Passkey::default();
        (key.credential_id, key.rp_id, key.private_key) = (id.into(), rp.into(), "gizli".into());
        (key.user_name, key.sign_count) = ("deniz".into(), count);
        key
    }

    #[test]
    fn passkeys_are_offered_to_their_own_site_and_never_leave_with_the_view() {
        let mut data = VaultData::default();
        assert_eq!(keep_passkeys(&mut data, vec![key("a", "site.example", 1), key("b", "other.example", 1)], 100), 2);
        assert_eq!(keep_passkeys(&mut data, vec![key("a", "site.example", 5)], 200), 0, "the same key again");
        assert_eq!((data.passkeys.len(), data.passkeys[0].sign_count, data.passkeys[0].created_ms, data.passkeys[0].used_ms), (2, 5, 100, 200));
        let ids = |url| passkeys_for(&data.passkeys, url).iter().map(|k| k.credential_id.as_str()).collect::<Vec<_>>();
        assert_eq!(ids("https://login.site.example/"), ["a"]);
        assert_eq!(ids("https://site.example.evil.test/"), Vec::<&str>::new());
        assert!(!format!("{:?}", data.passkeys).contains("gizli"), "not even in a debug print");
        assert!(data.public_view().passkeys.is_empty());
        let round: VaultData = serde_json::from_slice(&data.to_bytes().unwrap()).unwrap();
        assert_eq!(round.passkeys.len(), 2);

        keep_passkeys(&mut data, (0..MAX_PASSKEYS + 5).map(|i| key(&format!("n{i}"), "x.example", 1)).collect(), 300);
        assert_eq!(data.passkeys.len(), MAX_PASSKEYS);
    }
}
