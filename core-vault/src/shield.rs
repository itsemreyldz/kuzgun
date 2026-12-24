//! Tracker / ad shield.
//!
//! Fully local: an Adblock-Plus-subset engine (plus hosts files and plain
//! domain lists) with atomic hot-reload, third-party cookie policy, a
//! fingerprint-guard script and a bounded X-Ray event log that the UI polls.
//!
//! Supported syntax: `||domain^`, `||domain/path^`, `|anchored`, `*` wildcard,
//! `^` separator, `@@` exceptions and the options `third-party`, `1p`, resource
//! types (`script`, `image`, `stylesheet`, `font`, `media`, `xmlhttprequest`,
//! `subdocument`, `websocket`, `ping`, `document`, `other`, each negatable with
//! `~`), `domain=`, `important`. Rules with options we cannot honour exactly
//! (`redirect=`, `csp=`, `removeparam=`, regex rules, cosmetic filters …) are
//! skipped rather than half-applied, so a list can never over-block.
//! `! @category ad|tracker|fingerprint|cookie|malware` lines label the rules
//! that follow.
//!
//! [`Shield::check`] runs for every sub-resource of every page, so the allow
//! path does not copy the request: URLs are only lower-cased when they actually
//! contain capitals, hosts are slices, host rules are found by hash lookup and
//! generic rules through a 4-byte gram index.

use crate::privacy::{self, BlockedHost};
use crate::{Error, Result};
use parking_lot::{Mutex, RwLock};
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

mod rules;
use rules::*;
pub use rules::{registrable_domain};
mod parse;
use parse::*;

/// Baseline list compiled into the binary (works offline from first launch).
pub const DEFAULT_LIST: &str = include_str!("default_filters.txt");
/// JavaScript injected at document-start to blunt fingerprinting.
pub const FINGERPRINT_GUARD_JS: &str = include_str!("fingerprint_guard.js");

const MAX_EVENTS: usize = 512;
const MAX_LINE_LEN: usize = 2048;
const MAX_STARS: usize = 6;
const MIN_GENERIC_LITERAL: usize = 3;
/// Length of the byte gram that indexes generic rules.
const GRAM: usize = 4;

// ───────────────────────────── public types ─────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Category {
    Ad,
    Tracker,
    Fingerprint,
    Cookie,
    Malware,
}

impl Category {
    const ALL: [Category; 5] = [
        Category::Ad,
        Category::Tracker,
        Category::Fingerprint,
        Category::Cookie,
        Category::Malware,
    ];

    fn idx(self) -> usize {
        self as usize
    }

    fn parse(s: &str) -> Option<Category> {
        match s.trim().to_ascii_lowercase().as_str() {
            "ad" | "ads" => Some(Category::Ad),
            "tracker" | "trackers" | "privacy" => Some(Category::Tracker),
            "fingerprint" => Some(Category::Fingerprint),
            "cookie" => Some(Category::Cookie),
            "malware" => Some(Category::Malware),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ResourceType {
    Document,
    Subdocument,
    Script,
    Image,
    Stylesheet,
    Font,
    Media,
    Xhr,
    Websocket,
    Ping,
    Other,
}

impl ResourceType {
    fn bit(self) -> u16 {
        1 << (self as u16)
    }

    fn from_option(s: &str) -> Option<ResourceType> {
        Some(match s {
            "document" | "doc" => ResourceType::Document,
            "subdocument" | "frame" => ResourceType::Subdocument,
            "script" => ResourceType::Script,
            "image" => ResourceType::Image,
            "stylesheet" | "css" => ResourceType::Stylesheet,
            "font" => ResourceType::Font,
            "media" => ResourceType::Media,
            "xmlhttprequest" | "xhr" => ResourceType::Xhr,
            "websocket" => ResourceType::Websocket,
            "ping" => ResourceType::Ping,
            "other" => ResourceType::Other,
            _ => return None,
        })
    }
}

/// A network request to be judged.
#[derive(Debug, Clone, Copy)]
pub struct Request<'a> {
    pub url: &'a str,
    /// URL of the page that issued the request (`None` for top-level loads).
    pub source_url: Option<&'a str>,
    pub resource_type: ResourceType,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Verdict {
    Allow,
    Block { category: Category, rule: String },
}

impl Verdict {
    pub fn is_blocked(&self) -> bool {
        matches!(self, Verdict::Block { .. })
    }
}

/// One entry in the live X-Ray feed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShieldEvent {
    pub seq: u64,
    pub ts_ms: u64,
    pub kind: Category,
    /// Blocked URL, cookie domain or fingerprinting API name.
    pub target: String,
    /// Page that triggered it.
    pub source: Option<String>,
    /// Matching filter, or the policy that fired.
    pub rule: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stats {
    pub enabled: bool,
    pub rules: usize,
    pub exceptions: usize,
    pub list_version: Option<String>,
    pub blocked_total: u64,
    pub ads: u64,
    pub trackers: u64,
    pub fingerprints: u64,
    pub cookies: u64,
    pub malware: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReloadReport {
    pub rules: usize,
    pub exceptions: usize,
    pub skipped: usize,
    pub version: Option<String>,
}

// ───────────────────────────── URL helpers ─────────────────────────────

// ───────────────────────────── list parsing ─────────────────────────────

pub struct Shield {
    rules: RwLock<Arc<RuleSet>>,
    /// Registrable domains the user switched the shield off for.
    exceptions: RwLock<HashSet<String>>,
    /// Sites the shield is off for until a time (Unix milliseconds); never written down.
    paused: RwLock<HashMap<String, u64>>,
    /// Hosts the user blocked on particular sites.
    chosen: RwLock<Vec<BlockedHost>>,
    enabled: AtomicBool,
    events: Mutex<VecDeque<ShieldEvent>>,
    seq: AtomicU64,
    counters: [AtomicU64; 5],
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl Default for Shield {
    fn default() -> Self {
        Self::new_empty()
    }
}

impl Shield {
    /// A shield with no rules (everything allowed until a list is loaded).
    pub fn new_empty() -> Shield {
        Shield {
            rules: RwLock::new(Arc::new(RuleSet::default())),
            exceptions: RwLock::new(HashSet::new()),
            paused: RwLock::default(),
            chosen: RwLock::default(),
            enabled: AtomicBool::new(true),
            events: Mutex::new(VecDeque::with_capacity(MAX_EVENTS)),
            seq: AtomicU64::new(0),
            counters: Default::default(),
        }
    }

    /// A shield preloaded with the built-in baseline list.
    pub fn with_defaults() -> Shield {
        let s = Shield::new_empty();
        s.hot_reload(DEFAULT_LIST).expect("built-in filter list is valid");
        s
    }

    /// Parse `text` and atomically replace the active rule set. The previous
    /// rules stay active if parsing yields nothing usable.
    pub fn hot_reload(&self, text: &str) -> Result<ReloadReport> {
        let parsed = parse_list(text);
        if parsed.rules.is_empty() {
            return Err(Error::Filter("list contains no usable rules".into()));
        }
        let set = RuleSet::build(parsed.rules, parsed.version.clone());
        let report = ReloadReport {
            rules: set.blocks,
            exceptions: set.exceptions,
            skipped: parsed.skipped,
            version: parsed.version,
        };
        *self.rules.write() = Arc::new(set);
        Ok(report)
    }

    pub fn set_enabled(&self, on: bool) {
        self.enabled.store(on, Ordering::Relaxed);
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    /// Replace the per-site "shield off" list (registrable domains).
    pub fn set_exceptions<I: IntoIterator<Item = String>>(&self, sites: I) {
        *self.exceptions.write() = sites.into_iter().map(|s| s.to_ascii_lowercase()).collect();
    }

    /// Leave the shield off for the site of `url` until `until`.
    pub fn pause(&self, url: &str, until: u64) {
        if let Some(p) = parse_url(&lowered(url)) {
            self.paused.write().insert(registrable_domain(p.host).to_string(), until);
        }
    }

    /// End the pause of one site, or of all.
    pub fn resume(&self, url: Option<&str>) {
        match url {
            None => self.paused.write().clear(),
            Some(url) => {
                if let Some(p) = parse_url(&lowered(url)) {
                    self.paused.write().remove(registrable_domain(p.host));
                }
            }
        }
    }

    /// The sites paused right now.
    pub fn paused(&self) -> Vec<String> {
        let now = now_ms();
        self.paused.read().iter().filter(|(_, until)| now < **until).map(|(site, _)| site.clone()).collect()
    }

    pub fn set_blocked_hosts(&self, list: Vec<BlockedHost>) {
        *self.chosen.write() = list;
    }

    fn is_excepted_host(&self, host: &str) -> bool {
        let set = self.exceptions.read();
        if !set.is_empty() && set.contains(registrable_domain(host)) {
            return true;
        }
        let paused = self.paused.read();
        !paused.is_empty() && paused.get(registrable_domain(host)).is_some_and(|until| now_ms() < *until)
    }

    /// `true` if the user switched the shield off for the site of `url`.
    pub fn is_site_excepted(&self, url: &str) -> bool {
        parse_url(&lowered(url)).is_some_and(|p| self.is_excepted_host(p.host))
    }

    fn record(&self, kind: Category, target: &str, source: Option<&str>, rule: &str) {
        self.counters[kind.idx()].fetch_add(1, Ordering::Relaxed);
        let seq = self.seq.fetch_add(1, Ordering::SeqCst) + 1;
        let mut log = self.events.lock();
        if log.len() == MAX_EVENTS {
            log.pop_front();
        }
        log.push_back(ShieldEvent {
            seq,
            ts_ms: now_ms(),
            kind,
            target: target.to_string(),
            source: source.map(str::to_string),
            rule: rule.to_string(),
        });
    }

    /// Judge a request and log blocked ones to the X-Ray feed.
    pub fn check(&self, req: &Request) -> Verdict {
        // The user's own block comes first: it holds with the shield off, too.
        if req.source_url.is_some_and(|page| privacy::blocked(&self.chosen.read(), page, req.url)) {
            return Verdict::Block { category: Category::Tracker, rule: "blocked by you on this site".into() };
        }
        if !self.is_enabled() {
            return Verdict::Allow;
        }
        let url = lowered(req.url);
        let Some(parsed) = parse_url(&url) else {
            return Verdict::Allow; // data:, about:, file:, malformed …
        };
        let source_lower = req.source_url.map(lowered);
        let source_host = source_lower.as_deref().and_then(parse_url).map(|p| p.host);
        // The exception belongs to the page being visited, not to the resource.
        if self.is_excepted_host(source_host.unwrap_or(parsed.host)) {
            return Verdict::Allow;
        }
        let third_party = source_host.is_some_and(|sh| registrable_domain(sh) != registrable_domain(parsed.host));
        let ctx = Ctx {
            url: &url,
            host: parsed.host,
            host_end: parsed.host_end,
            source_host,
            third_party,
            rtype: req.resource_type,
        };
        let set = self.rules.read().clone();
        match set.judge(&ctx) {
            None => Verdict::Allow,
            Some(rule) => {
                self.record(rule.category, req.url, req.source_url, &rule.raw);
                Verdict::Block { category: rule.category, rule: rule.raw.clone() }
            }
        }
    }

    /// Third-party cookie policy: `true` if a cookie for `cookie_domain` may
    /// be set/sent while on `page_url`. Blocked attempts are logged.
    pub fn check_cookie(&self, page_url: &str, cookie_domain: &str) -> bool {
        if !self.is_enabled() {
            return true;
        }
        let page = lowered(page_url);
        let Some(p) = parse_url(&page) else { return true };
        let cd = cookie_domain.trim().trim_start_matches('.').to_ascii_lowercase();
        if cd.is_empty() || self.is_excepted_host(p.host) || registrable_domain(&cd) == registrable_domain(p.host) {
            return true;
        }
        self.record(Category::Cookie, &cd, Some(page_url), "policy: block third-party cookies");
        false
    }

    /// Called by the injected fingerprint guard for every intercepted probe.
    pub fn report_fingerprint(&self, source: &str, api: &str) {
        if self.is_enabled() {
            self.record(Category::Fingerprint, api, Some(source), "fingerprint guard");
        }
    }

    /// Log a block performed by the host engine itself (e.g. Gecko's built-in
    /// tracking protection on Android) so it shows up in X-Ray and the
    /// counters next to our own decisions.
    pub fn report_external_block(&self, kind: Category, target: &str, source: Option<&str>, rule: &str) {
        if self.is_enabled() {
            self.record(kind, target, source, rule);
        }
    }

    /// Events with `seq` greater than `after` (pass 0 for everything held).
    pub fn events_since(&self, after: u64) -> Vec<ShieldEvent> {
        self.events.lock().iter().filter(|e| e.seq > after).cloned().collect()
    }

    /// Latest `limit` events, oldest first.
    pub fn recent_events(&self, limit: usize) -> Vec<ShieldEvent> {
        let log = self.events.lock();
        let skip = log.len().saturating_sub(limit);
        log.iter().skip(skip).cloned().collect()
    }

    /// Ghost mode "RAM burn": forget every event and counter.
    pub fn burn(&self) {
        self.events.lock().clear();
        for c in &self.counters {
            c.store(0, Ordering::Relaxed);
        }
    }

    pub fn stats(&self) -> Stats {
        let set = self.rules.read().clone();
        let n = |c: Category| self.counters[c.idx()].load(Ordering::Relaxed);
        Stats {
            enabled: self.is_enabled(),
            rules: set.blocks,
            exceptions: set.exceptions,
            list_version: set.version.clone(),
            blocked_total: Category::ALL.iter().map(|&c| n(c)).sum(),
            ads: n(Category::Ad),
            trackers: n(Category::Tracker),
            fingerprints: n(Category::Fingerprint),
            cookies: n(Category::Cookie),
            malware: n(Category::Malware),
        }
    }

    /// Script to inject at document-start in every frame.
    pub fn fingerprint_guard_script(&self) -> &'static str {
        FINGERPRINT_GUARD_JS
    }
}

#[cfg(test)]
mod tests;
