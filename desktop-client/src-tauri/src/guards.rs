//! What happens to a page address before it loads: tracking identifiers are
//! removed and imitation addresses are held back. Runs inside navigation
//! callbacks, so it keeps its own switches instead of reading the vault.

use core_vault::{
    migrator::SiteRule,
    protect::{self, Lookalike},
    site_rules,
};
use parking_lot::Mutex;
use std::{
    collections::{HashMap, HashSet},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

/// A site that adds the identifiers back by redirecting is let through for this long.
const LOOP_WINDOW: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq)]
pub enum Verdict {
    Pass,
    /// Load this address instead.
    Clean(String),
    /// Ask the user first.
    Warn(Lookalike),
    /// Unencrypted page on a network anyone can listen to.
    Insecure,
    /// The site is closed while a focus session runs.
    Focus,
    /// The user's rule opens this site in another work space or account container.
    Elsewhere,
}

/// Exceptions remembered in one run.
const MAX_HERE: usize = 256;

/// Where an ordinary tab is open. Private tabs, the dock and the canvas have no place: no rule moves them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Place {
    pub space: String,
    pub container: String,
}

pub struct Guards {
    strip_tracking: AtomicBool,
    lookalike: AtomicBool,
    public_shield: AtomicBool,
    open_network: AtomicBool,
    /// Hosts the user chose to visit unencrypted (this run only).
    plain: Mutex<HashSet<String>>,
    /// Hosts the user chose to visit despite the warning (this run only).
    allowed: Mutex<HashSet<String>>,
    /// Pane id → the address it was last cleaned to, and when.
    cleaned: Mutex<HashMap<String, (String, Instant)>>,
    /// A running focus session: when it ends and what it closes.
    focus: Mutex<Option<(Instant, Vec<String>)>>,
    rules: Mutex<Vec<SiteRule>>,
    places: Mutex<HashMap<String, Place>>,
    /// Tab and site the user wants to stay together despite the rule (this run only).
    here: Mutex<HashSet<(String, String)>>,
}

impl Default for Guards {
    fn default() -> Self {
        Self {
            // Safe defaults while the vault is still locked.
            strip_tracking: AtomicBool::new(true),
            lookalike: AtomicBool::new(true),
            public_shield: AtomicBool::new(true),
            open_network: AtomicBool::new(false),
            plain: Mutex::default(),
            allowed: Mutex::default(),
            cleaned: Mutex::default(),
            focus: Mutex::default(),
            rules: Mutex::default(),
            places: Mutex::default(),
            here: Mutex::default(),
        }
    }
}

fn host_of(url: &str) -> Option<String> {
    tauri::Url::parse(url).ok()?.host_str().map(str::to_ascii_lowercase)
}

impl Guards {
    pub fn set(&self, strip_tracking: bool, lookalike: bool) {
        self.strip_tracking.store(strip_tracking, Ordering::Relaxed);
        self.lookalike.store(lookalike, Ordering::Relaxed);
    }

    pub fn set_public_shield(&self, on: bool) {
        self.public_shield.store(on, Ordering::Relaxed);
    }

    pub fn set_open_network(&self, open: bool) {
        self.open_network.store(open, Ordering::Relaxed);
    }

    pub fn open_network(&self) -> bool {
        self.open_network.load(Ordering::Relaxed)
    }

    /// The user wants this host unencrypted, e.g. the network's sign-in page.
    pub fn allow_plain(&self, url: &str) {
        if let Some(host) = host_of(url) {
            self.plain.lock().insert(host);
        }
    }

    fn insecure(&self, url: &str) -> bool {
        let strict = self.public_shield.load(Ordering::Relaxed) && self.open_network();
        strict
            && tauri::Url::parse(url).is_ok_and(|u| u.scheme() == "http" && !core_vault::ai::is_local(&u))
            && !host_of(url).is_some_and(|h| self.plain.lock().contains(&h))
    }

    /// The user read the warning and wants to go on.
    pub fn allow(&self, url: &str) {
        if let Some(host) = host_of(url) {
            self.allowed.lock().insert(host);
        }
    }

    pub fn forget(&self) {
        self.allowed.lock().clear();
        self.plain.lock().clear();
        self.cleaned.lock().clear();
        self.here.lock().clear();
    }

    pub fn set_rules(&self, rules: Vec<SiteRule>) {
        *self.rules.lock() = rules;
    }

    /// The tabs that are open and where, before any of them loads.
    pub fn set_places(&self, places: HashMap<String, Place>) {
        *self.places.lock() = places;
    }

    /// "Open it here this once".
    pub fn stay_here(&self, pane: &str, url: &str) {
        if let Some(host) = host_of(url) {
            let mut here = self.here.lock();
            if here.len() >= MAX_HERE {
                here.clear();
            }
            here.insert((pane.to_string(), host));
        }
    }

    fn elsewhere(&self, pane: &str, url: &str) -> bool {
        let rules = self.rules.lock();
        let Some(rule) = site_rules::rule_for(&rules, url) else { return false };
        let places = self.places.lock();
        let Some(place) = places.get(pane) else { return false };
        let fits = |wanted: &str, is: &str| wanted.is_empty() || wanted == is;
        if fits(&rule.space, &place.space) && fits(&rule.container, &place.container) {
            return false;
        }
        !host_of(url).is_some_and(|h| self.here.lock().contains(&(pane.to_string(), h)))
    }

    pub fn set_focus(&self, session: Option<(Instant, Vec<String>)>) {
        *self.focus.lock() = session;
    }

    pub fn closed_by_focus(&self, url: &str, now: Instant) -> bool {
        self.focus.lock().as_ref().is_some_and(|(end, sites)| now < *end && core_vault::addons::blocks(sites, url))
    }

    pub fn judge(&self, pane: &str, url: &str, now: Instant) -> Verdict {
        if self.closed_by_focus(url, now) {
            return Verdict::Focus;
        }
        if self.lookalike.load(Ordering::Relaxed) {
            if let Some(found) = protect::lookalike(url) {
                if !host_of(url).is_some_and(|h| self.allowed.lock().contains(&h)) {
                    return Verdict::Warn(found);
                }
            }
        }
        if self.elsewhere(pane, url) {
            return Verdict::Elsewhere;
        }
        if self.insecure(url) {
            return Verdict::Insecure;
        }
        if !self.strip_tracking.load(Ordering::Relaxed) {
            return Verdict::Pass;
        }
        let Some(clean) = protect::clean_url(url) else { return Verdict::Pass };
        let mut cleaned = self.cleaned.lock();
        if let Some((last, at)) = cleaned.get(pane) {
            if *last == clean && now.duration_since(*at) < LOOP_WINDOW {
                return Verdict::Pass;
            }
        }
        cleaned.insert(pane.to_string(), (clean.clone(), now));
        Verdict::Clean(clean)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_are_cleaned_once_so_a_redirecting_site_cannot_loop() {
        let g = Guards::default();
        let now = Instant::now();
        let dirty = "https://a.example/p?utm_source=x";
        assert_eq!(g.judge("t1", dirty, now), Verdict::Clean("https://a.example/p".into()));
        assert_eq!(g.judge("t1", dirty, now + Duration::from_secs(1)), Verdict::Pass, "redirected back: let it be");
        assert_eq!(g.judge("t2", dirty, now), Verdict::Clean("https://a.example/p".into()), "per tab");
        assert!(matches!(g.judge("t1", dirty, now + LOOP_WINDOW), Verdict::Clean(_)), "a later click is cleaned again");
        assert_eq!(g.judge("t1", "https://a.example/p?id=1", now), Verdict::Pass);
    }

    #[test]
    fn a_ruled_site_leaves_the_wrong_place_before_anything_is_requested() {
        let g = Guards::default();
        let now = Instant::now();
        let rule = |host: &str, space: &str, container: &str| SiteRule { host: host.into(), subdomains: true, space: space.into(), container: container.into(), exempt: false };
        g.set_rules(vec![rule("bank.example", "", "personal"), rule("work.example", "work", "")]);
        let place = |space: &str, container: &str| Place { space: space.into(), container: container.into() };
        g.set_places([("daily".into(), place("daily", "")), ("work".into(), place("work", "ws-work")), ("own".into(), place("daily", "personal"))].into());
        assert_eq!(g.judge("daily", "https://www.bank.example/", now), Verdict::Elsewhere);
        assert_eq!(g.judge("daily", "https://work.example/", now), Verdict::Elsewhere);
        assert_eq!(g.judge("own", "https://bank.example/", now), Verdict::Pass, "already where it belongs");
        assert_eq!(g.judge("work", "https://a.work.example/", now), Verdict::Pass);
        assert_eq!(g.judge("private", "https://bank.example/", now), Verdict::Pass, "a private tab has no place");
        g.stay_here("daily", "https://bank.example/giris");
        assert_eq!(g.judge("daily", "https://bank.example/hesap", now), Verdict::Pass, "this once");
        assert_eq!(g.judge("work", "https://bank.example/", now), Verdict::Elsewhere, "in that tab only");
        g.set_places([("daily".into(), place("daily", ""))].into());
        g.forget();
        assert_eq!(g.judge("daily", "https://bank.example/", now), Verdict::Elsewhere);
    }

    #[test]
    fn a_focus_session_closes_its_sites_until_it_ends() {
        let g = Guards::default();
        let now = Instant::now();
        let end = now + Duration::from_secs(60);
        g.set_focus(Some((end, vec!["x.com".into()])));
        assert_eq!(g.judge("t", "https://x.com/a", now), Verdict::Focus);
        assert_eq!(g.judge("t", "https://a.example/", now), Verdict::Pass);
        assert_eq!(g.judge("t", "https://x.com/a", end), Verdict::Pass);
        g.set_focus(None);
        assert_eq!(g.judge("t", "https://x.com/a", now), Verdict::Pass);
    }

    #[test]
    fn an_open_network_holds_back_unencrypted_pages_until_allowed() {
        let g = Guards::default();
        let now = Instant::now();
        assert_eq!(g.judge("t", "http://example.test/", now), Verdict::Pass, "an ordinary network");
        g.set_open_network(true);
        assert_eq!(g.judge("t", "http://example.test/", now), Verdict::Insecure);
        assert_eq!(g.judge("t", "https://example.test/", now), Verdict::Pass);
        assert_eq!(g.judge("t", "http://192.168.1.1/", now), Verdict::Pass, "the router's own page");
        g.allow_plain("http://example.test/giris");
        assert_eq!(g.judge("t", "http://example.test/", now), Verdict::Pass);
        g.forget();
        g.set_public_shield(false);
        assert_eq!(g.judge("t", "http://example.test/", now), Verdict::Pass);
    }

    #[test]
    fn imitations_wait_for_the_user_and_the_switches_turn_both_off() {
        let g = Guards::default();
        let now = Instant::now();
        assert!(matches!(g.judge("t", "https://paypa1.com/", now), Verdict::Warn(_)));
        g.allow("https://paypa1.com/anything");
        assert_eq!(g.judge("t", "https://paypa1.com/", now), Verdict::Pass);
        g.forget();
        assert!(matches!(g.judge("t", "https://paypa1.com/", now), Verdict::Warn(_)));
        g.set(false, false);
        assert_eq!(g.judge("t", "https://paypa1.com/?gclid=1", now), Verdict::Pass);
    }
}
