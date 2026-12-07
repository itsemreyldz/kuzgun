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

use crate::{Error, Result};
use parking_lot::{Mutex, RwLock};
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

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

struct ParsedUrl<'a> {
    host: &'a str,
    /// Byte index in the lower-cased URL where the host ends.
    host_end: usize,
}

/// Lower-case only when needed; most request URLs already are.
fn lowered(s: &str) -> Cow<'_, str> {
    let s = s.trim();
    if s.bytes().any(|b| b.is_ascii_uppercase()) {
        Cow::Owned(s.to_ascii_lowercase())
    } else {
        Cow::Borrowed(s)
    }
}

fn parse_url(lower: &str) -> Option<ParsedUrl<'_>> {
    let scheme_end = lower.find("://")?;
    match &lower[..scheme_end] {
        "http" | "https" | "ws" | "wss" => {}
        _ => return None,
    }
    let auth_start = scheme_end + 3;
    let rest = &lower[auth_start..];
    let auth_len = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..auth_len];
    let user_len = authority.rfind('@').map(|i| i + 1).unwrap_or(0);
    let hostport = &authority[user_len..];
    let host_len = if hostport.starts_with('[') {
        hostport.find(']').map(|i| i + 1)?
    } else {
        hostport.find(':').unwrap_or(hostport.len())
    };
    let host = hostport[..host_len].trim_end_matches('.');
    if host.is_empty() {
        return None;
    }
    Some(ParsedUrl { host, host_end: auth_start + user_len + host_len })
}

const MULTI_PART_SUFFIXES: &[&str] = &[
    "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "com.au", "net.au", "org.au", "edu.au",
    "co.nz", "co.jp", "ne.jp", "or.jp", "ac.jp", "co.kr", "co.in", "co.za", "com.br", "com.mx",
    "com.ar", "com.tr", "org.tr", "net.tr", "gen.tr", "edu.tr", "gov.tr", "av.tr", "com.cn",
    "net.cn", "org.cn", "com.hk", "com.sg", "com.tw", "com.my", "com.ph", "com.ua", "github.io",
    "gitlab.io", "pages.dev", "netlify.app", "vercel.app", "herokuapp.com", "blogspot.com",
];

/// Approximate registrable domain (eTLD+1) without a full public-suffix list.
/// Returns a slice of `host`.
pub fn registrable_domain(host: &str) -> &str {
    let host = host.trim_end_matches('.');
    if host.contains(':') || host.bytes().all(|c| c.is_ascii_digit() || c == b'.') {
        return host; // IP literal
    }
    // Byte offset where the last `n` labels start (0 when there are fewer).
    let tail = |n: usize| host.rmatch_indices('.').nth(n - 1).map_or(0, |(i, _)| i + 1);
    let two = &host[tail(2)..];
    if MULTI_PART_SUFFIXES.contains(&two) {
        &host[tail(3)..]
    } else {
        two
    }
}

fn host_matches_domain(host: &str, domain: &str) -> bool {
    host == domain
        || (host.len() > domain.len()
            && host.ends_with(domain)
            && host.as_bytes()[host.len() - domain.len() - 1] == b'.')
}

// ───────────────────────────── patterns ─────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq)]
enum Tok {
    Lit(String),
    Star,
    Sep,
}

#[derive(Debug, Clone)]
struct Pattern {
    toks: Vec<Tok>,
    start_anchor: bool,
    end_anchor: bool,
    /// Longest literal – cheap pre-filter for generic rules.
    needle: String,
}

fn is_sep_byte(b: u8) -> bool {
    !(b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b'%'))
}

fn match_toks(toks: &[Tok], text: &[u8], pos: usize, end_anchor: bool) -> bool {
    match toks.split_first() {
        None => !end_anchor || pos == text.len(),
        Some((Tok::Lit(s), rest)) => {
            text[pos..].starts_with(s.as_bytes()) && match_toks(rest, text, pos + s.len(), end_anchor)
        }
        Some((Tok::Sep, rest)) => {
            if pos == text.len() {
                match_toks(rest, text, pos, end_anchor)
            } else if is_sep_byte(text[pos]) {
                match_toks(rest, text, pos + 1, end_anchor)
            } else {
                false
            }
        }
        Some((Tok::Star, rest)) => (pos..=text.len()).any(|k| match_toks(rest, text, k, end_anchor)),
    }
}

impl Pattern {
    /// Parse the pattern body (already lower-cased, without `||` / options).
    fn parse(body: &str, start_anchor: bool) -> Option<Pattern> {
        let mut body = body;
        let mut end_anchor = false;
        if let Some(b) = body.strip_suffix('|') {
            body = b;
            end_anchor = true;
        }
        let mut toks: Vec<Tok> = Vec::new();
        let mut lit = String::new();
        let mut stars = 0;
        for ch in body.chars() {
            match ch {
                '*' | '^' => {
                    if !lit.is_empty() {
                        toks.push(Tok::Lit(std::mem::take(&mut lit)));
                    }
                    if ch == '*' {
                        if toks.last() != Some(&Tok::Star) {
                            toks.push(Tok::Star);
                            stars += 1;
                        }
                    } else {
                        toks.push(Tok::Sep);
                    }
                }
                c => lit.push(c),
            }
        }
        if !lit.is_empty() {
            toks.push(Tok::Lit(lit));
        }
        if stars > MAX_STARS {
            return None;
        }
        let needle = toks
            .iter()
            .filter_map(|t| if let Tok::Lit(s) = t { Some(s.as_str()) } else { None })
            .max_by_key(|s| s.len())
            .unwrap_or("")
            .to_string();
        Some(Pattern { toks, start_anchor, end_anchor, needle })
    }

    fn matches_generic(&self, url: &str) -> bool {
        if !self.needle.is_empty() && !url.contains(&self.needle) {
            return false;
        }
        let bytes = url.as_bytes();
        if self.start_anchor {
            return match_toks(&self.toks, bytes, 0, self.end_anchor);
        }
        (0..=bytes.len()).any(|s| match_toks(&self.toks, bytes, s, self.end_anchor))
    }

    fn matches_at(&self, url: &str, pos: usize) -> bool {
        match_toks(&self.toks, url.as_bytes(), pos, self.end_anchor)
    }
}

// ───────────────────────────── rules ─────────────────────────────

#[derive(Debug, Clone)]
enum Target {
    /// `||host…` – the request host must be `host` or a subdomain of it, then
    /// `pattern` must match right after the host.
    Host { host: String, pattern: Pattern },
    Generic(Pattern),
}

#[derive(Debug, Clone)]
struct Rule {
    raw: String,
    target: Target,
    category: Category,
    exception: bool,
    important: bool,
    /// `Some(true)` third-party only, `Some(false)` first-party only.
    third_party: Option<bool>,
    types_allow: u16,
    types_deny: u16,
    domains_include: Vec<String>,
    domains_exclude: Vec<String>,
}

struct Ctx<'a> {
    url: &'a str,
    host: &'a str,
    host_end: usize,
    source_host: Option<&'a str>,
    third_party: bool,
    rtype: ResourceType,
}

impl Rule {
    fn applies(&self, c: &Ctx) -> bool {
        let bit = c.rtype.bit();
        if self.types_allow != 0 {
            if self.types_allow & bit == 0 {
                return false;
            }
        } else if self.types_deny == 0 && c.rtype == ResourceType::Document {
            // Rules without type options never act on top-level documents.
            return false;
        }
        if self.types_deny & bit != 0 {
            return false;
        }
        if let Some(want_3p) = self.third_party {
            if want_3p != c.third_party {
                return false;
            }
        }
        if !self.domains_include.is_empty() || !self.domains_exclude.is_empty() {
            let domain_ok = match c.source_host {
                None => self.domains_include.is_empty(),
                Some(src) => {
                    !self.domains_exclude.iter().any(|d| host_matches_domain(src, d))
                        && (self.domains_include.is_empty()
                            || self.domains_include.iter().any(|d| host_matches_domain(src, d)))
                }
            };
            if !domain_ok {
                return false;
            }
        }
        match &self.target {
            Target::Host { host, pattern } => {
                host_matches_domain(c.host, host) && pattern.matches_at(c.url, c.host_end)
            }
            Target::Generic(p) => p.matches_generic(c.url),
        }
    }
}

/// Generic (not host-anchored) rules, bucketed by one 4-byte gram of their
/// longest literal: a URL can only match a rule whose gram it contains.
#[derive(Default)]
struct GenericIndex {
    by_gram: HashMap<[u8; GRAM], Vec<u32>>,
    /// Literals shorter than a gram: always checked.
    short: Vec<u32>,
}

impl GenericIndex {
    fn insert(&mut self, id: u32, needle: &str) {
        // The least crowded bucket keeps scans short when literals share prefixes.
        let gram = needle
            .as_bytes()
            .windows(GRAM)
            .filter_map(|w| <[u8; GRAM]>::try_from(w).ok())
            .min_by_key(|g| self.by_gram.get(g).map_or(0, Vec::len));
        match gram {
            Some(g) => self.by_gram.entry(g).or_default().push(id),
            None => self.short.push(id),
        }
    }
}

#[derive(Default)]
struct RuleSet {
    rules: Vec<Rule>,
    block_host: HashMap<String, Vec<u32>>,
    block_generic: GenericIndex,
    exc_host: HashMap<String, Vec<u32>>,
    exc_generic: GenericIndex,
    blocks: usize,
    exceptions: usize,
    version: Option<String>,
}

impl RuleSet {
    fn build(rules: Vec<Rule>, version: Option<String>) -> RuleSet {
        let mut rs = RuleSet { version, ..Default::default() };
        for (i, r) in rules.iter().enumerate() {
            let i = i as u32;
            let (host_map, generic) = if r.exception {
                rs.exceptions += 1;
                (&mut rs.exc_host, &mut rs.exc_generic)
            } else {
                rs.blocks += 1;
                (&mut rs.block_host, &mut rs.block_generic)
            };
            match &r.target {
                Target::Host { host, .. } => host_map.entry(host.clone()).or_default().push(i),
                Target::Generic(p) => generic.insert(i, &p.needle),
            }
        }
        rs.rules = rules;
        rs
    }

    /// Scan `ids`, remembering the first applicable rule in `best`. Returns
    /// `true` as soon as an `important` rule matches (it always wins).
    fn scan<'a>(&'a self, ids: &[u32], c: &Ctx, best: &mut Option<&'a Rule>) -> bool {
        for &id in ids {
            let r = &self.rules[id as usize];
            if r.applies(c) {
                if r.important {
                    *best = Some(r);
                    return true;
                }
                if best.is_none() {
                    *best = Some(r);
                }
            }
        }
        false
    }

    fn find(&self, host_map: &HashMap<String, Vec<u32>>, generic: &GenericIndex, c: &Ctx) -> Option<&Rule> {
        let mut best: Option<&Rule> = None;
        // Walk `a.b.example.com`, `b.example.com`, `example.com`, `com`.
        let mut suffix = c.host;
        loop {
            if let Some(ids) = host_map.get(suffix) {
                if self.scan(ids, c, &mut best) {
                    return best;
                }
            }
            match suffix.find('.') {
                Some(i) => suffix = &suffix[i + 1..],
                None => break,
            }
        }
        if self.scan(&generic.short, c, &mut best) {
            return best;
        }
        if !generic.by_gram.is_empty() {
            for window in c.url.as_bytes().windows(GRAM) {
                if let Some(ids) = <[u8; GRAM]>::try_from(window).ok().and_then(|g| generic.by_gram.get(&g)) {
                    if self.scan(ids, c, &mut best) {
                        return best;
                    }
                }
            }
        }
        best
    }

    fn judge(&self, c: &Ctx) -> Option<&Rule> {
        let block = self.find(&self.block_host, &self.block_generic, c)?;
        if block.important {
            return Some(block);
        }
        if self.find(&self.exc_host, &self.exc_generic, c).is_some() {
            return None;
        }
        Some(block)
    }
}

// ───────────────────────────── list parsing ─────────────────────────────

struct ParsedList {
    rules: Vec<Rule>,
    skipped: usize,
    version: Option<String>,
}

fn looks_like_domain(s: &str) -> bool {
    s.contains('.')
        && !s.starts_with('.')
        && !s.ends_with('.')
        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

fn parse_options(opts: &str, rule: &mut Rule) -> bool {
    for raw in opts.split(',') {
        let opt = raw.trim();
        if opt.is_empty() {
            continue;
        }
        let (neg, name) = match opt.strip_prefix('~') {
            Some(n) => (true, n),
            None => (false, opt),
        };
        if let Some(list) = name.strip_prefix("domain=") {
            if neg {
                return false;
            }
            for d in list.split('|') {
                let d = d.trim();
                if let Some(x) = d.strip_prefix('~') {
                    rule.domains_exclude.push(x.to_string());
                } else if !d.is_empty() {
                    rule.domains_include.push(d.to_string());
                }
            }
            continue;
        }
        match name {
            "third-party" | "3p" => rule.third_party = Some(!neg),
            "first-party" | "1p" => rule.third_party = Some(neg),
            "important" if !neg => rule.important = true,
            "all" if !neg => {}
            other => match ResourceType::from_option(other) {
                Some(t) if neg => rule.types_deny |= t.bit(),
                Some(t) => rule.types_allow |= t.bit(),
                None => return false, // unsupported option: skip whole rule
            },
        }
    }
    true
}

fn parse_rule(line: &str, category: Category) -> Option<Rule> {
    let line = line.trim();
    let (exception, body) = match line.strip_prefix("@@") {
        Some(b) => (true, b),
        None => (false, line),
    };
    // Split off options at the last `$` that is followed by option-like text.
    let (pat, opts) = match body.rfind('$') {
        Some(i) if !body[i + 1..].contains('/') => (&body[..i], Some(&body[i + 1..])),
        _ => (body, None),
    };
    if pat.is_empty() || (pat.len() > 1 && pat.starts_with('/') && pat.ends_with('/')) {
        return None; // empty or regex rule
    }
    let lower = pat.to_ascii_lowercase();
    let mut rule = Rule {
        raw: line.to_string(),
        target: Target::Generic(Pattern { toks: vec![], start_anchor: false, end_anchor: false, needle: String::new() }),
        category,
        exception,
        important: false,
        third_party: None,
        types_allow: 0,
        types_deny: 0,
        domains_include: vec![],
        domains_exclude: vec![],
    };
    if let Some(opts) = opts {
        if !parse_options(&opts.to_ascii_lowercase(), &mut rule) {
            return None;
        }
    }
    rule.target = if let Some(rest) = lower.strip_prefix("||") {
        let cut = rest.find(['/', '^', '*', '?', ':', '|']).unwrap_or(rest.len());
        let host = &rest[..cut];
        if host.is_empty() || !host.contains('.') {
            return None;
        }
        Target::Host { host: host.to_string(), pattern: Pattern::parse(&rest[cut..], false)? }
    } else {
        let (anchored, body) = match lower.strip_prefix('|') {
            Some(b) => (true, b),
            None => (false, lower.as_str()),
        };
        let p = Pattern::parse(body, anchored)?;
        if p.needle.len() < MIN_GENERIC_LITERAL {
            return None; // would match far too much
        }
        Target::Generic(p)
    };
    Some(rule)
}

fn parse_list(text: &str) -> ParsedList {
    let mut rules = Vec::new();
    let mut skipped = 0usize;
    let mut version = None;
    let mut category = Category::Ad;
    for raw in text.trim_start_matches('\u{feff}').lines() {
        let line = raw.trim();
        if line.is_empty() || line.len() > MAX_LINE_LEN {
            if line.len() > MAX_LINE_LEN {
                skipped += 1;
            }
            continue;
        }
        if line.starts_with('[') {
            continue; // [Adblock Plus 2.0]
        }
        if let Some(c) = line.strip_prefix('!').or_else(|| line.strip_prefix('#')) {
            let c = c.trim();
            if let Some(cat) = c.strip_prefix("@category") {
                if let Some(cat) = Category::parse(cat) {
                    category = cat;
                }
            } else if let Some(v) = c.strip_prefix("Version:") {
                version = Some(v.trim().to_string());
            }
            continue;
        }
        if ["##", "#@#", "#?#", "#$#", "#%#"].iter().any(|m| line.contains(m)) {
            skipped += 1; // cosmetic filters are out of scope
            continue;
        }
        // hosts-file entries
        let mut words = line.split_whitespace();
        if let (Some(ip), Some(host)) = (words.next(), words.next()) {
            if matches!(ip, "0.0.0.0" | "127.0.0.1" | "::1" | "::") {
                let host = host.to_ascii_lowercase();
                if looks_like_domain(&host) && host != "localhost.localdomain" {
                    if let Some(r) = parse_rule(&format!("||{host}^"), category) {
                        rules.push(r);
                    }
                }
                continue;
            }
        }
        // bare domain lists
        if looks_like_domain(&line.to_ascii_lowercase()) && !line.contains('/') {
            if let Some(r) = parse_rule(&format!("||{}^", line.to_ascii_lowercase()), category) {
                rules.push(r);
            }
            continue;
        }
        match parse_rule(line, category) {
            Some(r) => rules.push(r),
            None => skipped += 1,
        }
    }
    ParsedList { rules, skipped, version }
}

// ───────────────────────────── the shield ─────────────────────────────

pub struct Shield {
    rules: RwLock<Arc<RuleSet>>,
    /// Registrable domains the user switched the shield off for.
    exceptions: RwLock<HashSet<String>>,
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

    fn is_excepted_host(&self, host: &str) -> bool {
        let set = self.exceptions.read();
        !set.is_empty() && set.contains(registrable_domain(host))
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
mod tests {
    use super::*;

    fn shield(list: &str) -> Shield {
        let s = Shield::new_empty();
        s.hot_reload(list).unwrap();
        s
    }

    fn req<'a>(url: &'a str, src: Option<&'a str>, t: ResourceType) -> Request<'a> {
        Request { url, source_url: src, resource_type: t }
    }

    fn blocked(s: &Shield, url: &str) -> bool {
        s.check(&req(url, Some("https://news.example.org/"), ResourceType::Script)).is_blocked()
    }

    #[test]
    fn domain_rule_blocks_subdomains_not_lookalikes() {
        let s = shield("||doubleclick.net^");
        assert!(blocked(&s, "https://doubleclick.net/x.js"));
        assert!(blocked(&s, "https://ad.doubleclick.net/x.js"));
        assert!(blocked(&s, "https://ad.doubleclick.net:8443/x.js"));
        assert!(!blocked(&s, "https://notdoubleclick.net/x.js"));
        assert!(!blocked(&s, "https://doubleclick.net.evil.com/x.js"));
        assert!(!blocked(&s, "https://evil.com/doubleclick.net/x.js"));
    }

    #[test]
    fn userinfo_tricks_do_not_confuse_host_detection() {
        let s = shield("||google-analytics.com^");
        assert!(!blocked(&s, "https://google-analytics.com@evil.com/"));
        assert!(blocked(&s, "https://evil.com@google-analytics.com/collect"));
    }

    #[test]
    fn path_rule_respects_separator() {
        let s = shield("||facebook.com/tr^");
        assert!(blocked(&s, "https://www.facebook.com/tr?id=1&ev=PageView"));
        assert!(blocked(&s, "https://facebook.com/tr/"));
        assert!(blocked(&s, "https://facebook.com/tr"));
        assert!(!blocked(&s, "https://facebook.com/trending"));
        assert!(!blocked(&s, "https://facebook.com/groups"));
    }

    #[test]
    fn exceptions_beat_blocks_but_important_beats_exceptions() {
        let s = shield("||ads.example.com^\n@@||ads.example.com^");
        assert!(!blocked(&s, "https://ads.example.com/a.js"));
        let s = shield("||ads.example.com^$important\n@@||ads.example.com^");
        assert!(blocked(&s, "https://ads.example.com/a.js"));
        let s = shield("||example.com^\n@@||safe.example.com^");
        assert!(blocked(&s, "https://example.com/a.js"));
        assert!(!blocked(&s, "https://safe.example.com/a.js"));
    }

    #[test]
    fn third_party_option_uses_registrable_domain() {
        let s = shield("||cdn.example.com^$third-party");
        let t = ResourceType::Script;
        assert!(!s.check(&req("https://cdn.example.com/x.js", Some("https://www.example.com/"), t)).is_blocked());
        assert!(s.check(&req("https://cdn.example.com/x.js", Some("https://other.org/"), t)).is_blocked());
        // top-level load (no source) counts as first party
        assert!(!s.check(&req("https://cdn.example.com/x.js", None, t)).is_blocked());
        let s = shield("||cdn.example.com^$~third-party");
        assert!(s.check(&req("https://cdn.example.com/x.js", Some("https://www.example.com/"), t)).is_blocked());
    }

    #[test]
    fn registrable_domain_handles_multi_part_suffixes_and_ips() {
        assert_eq!(registrable_domain("a.b.example.com"), "example.com");
        assert_eq!(registrable_domain("foo.bar.co.uk"), "bar.co.uk");
        assert_eq!(registrable_domain("shop.site.com.tr"), "site.com.tr");
        assert_eq!(registrable_domain("example.com"), "example.com");
        assert_eq!(registrable_domain("localhost"), "localhost");
        assert_eq!(registrable_domain("192.168.1.10"), "192.168.1.10");
        assert_eq!(registrable_domain("[::1]"), "[::1]");
    }

    #[test]
    fn resource_type_options_allow_and_deny() {
        let s = shield("||x.com^$script\n||y.com^$~image");
        let r = |u, t| s.check(&req(u, Some("https://p.org/"), t)).is_blocked();
        assert!(r("https://x.com/a", ResourceType::Script));
        assert!(!r("https://x.com/a", ResourceType::Image));
        assert!(r("https://y.com/a", ResourceType::Script));
        assert!(!r("https://y.com/a", ResourceType::Image));
    }

    #[test]
    fn plain_rules_do_not_block_top_level_documents() {
        let s = shield("||x.com^");
        assert!(!s.check(&req("https://x.com/", None, ResourceType::Document)).is_blocked());
        let s = shield("||x.com^$document");
        assert!(s.check(&req("https://x.com/", None, ResourceType::Document)).is_blocked());
    }

    #[test]
    fn domain_option_limits_by_source_page() {
        let s = shield("||widget.net^$domain=a.com|~b.a.com");
        let t = ResourceType::Script;
        assert!(s.check(&req("https://widget.net/w.js", Some("https://www.a.com/"), t)).is_blocked());
        assert!(!s.check(&req("https://widget.net/w.js", Some("https://b.a.com/"), t)).is_blocked());
        assert!(!s.check(&req("https://widget.net/w.js", Some("https://c.com/"), t)).is_blocked());
        assert!(!s.check(&req("https://widget.net/w.js", None, t)).is_blocked());
    }

    #[test]
    fn wildcards_and_separators_in_generic_rules() {
        let s = shield("/adserver/*$script,third-party\n|https://track.*/pixel^\n/banner.gif|");
        let t = ResourceType::Script;
        let src = Some("https://site.org/");
        assert!(s.check(&req("https://cdn.other.com/adserver/v2/load.js", src, t)).is_blocked());
        assert!(!s.check(&req("https://cdn.other.com/adserver/v2/load.js", src, ResourceType::Image)).is_blocked());
        assert!(!s.check(&req("https://site.org/adserver/load.js", src, t)).is_blocked());
        assert!(s.check(&req("https://track.cdn.net/pixel?a=1", src, t)).is_blocked());
        assert!(!s.check(&req("https://track.cdn.net/pixels", src, t)).is_blocked());
        assert!(s.check(&req("https://a.com/img/banner.gif", src, ResourceType::Image)).is_blocked());
        assert!(!s.check(&req("https://a.com/img/banner.gif?x=1", src, ResourceType::Image)).is_blocked());
    }

    #[test]
    fn overly_broad_generic_rules_are_skipped() {
        let s = shield("||real.com^\n*\n^\n/a/\nab");
        let rep = s.hot_reload("||real.com^\n*\n^\nab").unwrap();
        assert_eq!(rep.rules, 1);
        assert_eq!(rep.skipped, 3);
        assert!(!blocked(&s, "https://example.org/anything"));
    }

    #[test]
    fn parser_handles_comments_crlf_blank_lines_and_junk() {
        let list = "\u{feff}[Adblock Plus 2.0]\r\n! Title: t\r\n! Version: 202612070001\r\n\r\n\
                    ||tracker.net^\r\nexample.com##.banner\r\n||x.com^$redirect=noop.js\r\n\
                    /ads/*^$badfilter-ish\r\n   \r\n# hosts style comment\r\n\
                    0.0.0.0 evil.example\r\n127.0.0.1 localhost\r\nplain-domain.org\r\n";
        let s = Shield::new_empty();
        let rep = s.hot_reload(list).unwrap();
        assert_eq!(rep.version.as_deref(), Some("202612070001"));
        assert_eq!(rep.rules, 3); // tracker.net, evil.example, plain-domain.org
        assert_eq!(rep.skipped, 3); // cosmetic, redirect=, unknown option
        assert!(blocked(&s, "https://sub.tracker.net/a"));
        assert!(blocked(&s, "https://evil.example/a"));
        assert!(blocked(&s, "https://plain-domain.org/a"));
        assert!(!blocked(&s, "http://localhost/a"));
        assert_eq!(s.stats().list_version.as_deref(), Some("202612070001"));
    }

    #[test]
    fn category_directive_labels_following_rules() {
        let s = shield("! @category tracker\n||t.net^\n! @category malware\n||m.net^\n||a.net^");
        let cat = |u: &str| match s.check(&req(u, None, ResourceType::Script)) {
            Verdict::Block { category, .. } => category,
            Verdict::Allow => panic!("should block {u}"),
        };
        assert_eq!(cat("https://t.net/x"), Category::Tracker);
        assert_eq!(cat("https://m.net/x"), Category::Malware);
        assert_eq!(cat("https://a.net/x"), Category::Malware);
    }

    #[test]
    fn hot_reload_swaps_rules_and_keeps_old_ones_on_failure() {
        let s = shield("||old.com^");
        assert!(blocked(&s, "https://old.com/x"));
        assert!(s.hot_reload("! only comments\n\n").is_err());
        assert!(s.hot_reload("").is_err());
        assert!(blocked(&s, "https://old.com/x"), "failed reload must not drop rules");
        s.hot_reload("||new.com^").unwrap();
        assert!(!blocked(&s, "https://old.com/x"));
        assert!(blocked(&s, "https://new.com/x"));
    }

    #[test]
    fn hot_reload_is_atomic_under_concurrent_checks() {
        // `a.com` is in both lists: a reader must never observe a gap where
        // the old rules are gone and the new ones are not yet installed.
        let s = Arc::new(shield("||a.com^\n||b.com^"));
        let reader = {
            let s = s.clone();
            std::thread::spawn(move || {
                for _ in 0..3000 {
                    let v = s.check(&req("https://a.com/x", None, ResourceType::Script));
                    assert!(v.is_blocked(), "rules vanished during hot reload");
                }
            })
        };
        for i in 0..300 {
            s.hot_reload(if i % 2 == 0 { "||a.com^\n||c.com^" } else { "||a.com^\n||b.com^" }).unwrap();
        }
        reader.join().unwrap();
    }

    #[test]
    fn built_in_defaults_block_trackers_and_spare_sign_in() {
        let s = Shield::with_defaults();
        let src = Some("https://news.example.org/");
        let t = ResourceType::Script;
        assert!(s.stats().rules > 100);
        assert!(s.check(&req("https://www.google-analytics.com/g/collect?v=2", src, t)).is_blocked());
        assert!(s.check(&req("https://securepubads.g.doubleclick.net/tag.js", src, t)).is_blocked());
        assert!(s.check(&req("https://www.facebook.com/tr?id=1", src, ResourceType::Image)).is_blocked());
        assert!(!s.check(&req("https://accounts.google.com/signin", src, t)).is_blocked());
        assert!(!s.check(&req("https://js.stripe.com/v3/", src, t)).is_blocked());
        assert!(!s.check(&req("https://example.org/app.js", src, t)).is_blocked());
        let v = s.check(&req("https://static.hotjar.com/c/hotjar.js", src, t));
        assert!(matches!(v, Verdict::Block { category: Category::Tracker, .. }));
    }

    #[test]
    fn non_http_and_malformed_urls_are_allowed_without_panicking() {
        let s = Shield::with_defaults();
        for u in [
            "", "about:blank", "data:text/html,<b>x</b>", "file:///etc/passwd", "javascript:alert(1)",
            "http://", "https:///path", "https://[::1", "://x", "https://@", "\u{0}\u{1}",
            "https://exa mple.com/ü", "blob:https://doubleclick.net/uuid",
        ] {
            assert_eq!(s.check(&req(u, None, ResourceType::Other)), Verdict::Allow, "{u:?}");
        }
        assert!(!s.check(&req("https://[::1]:8080/x", None, ResourceType::Other)).is_blocked());
    }

    #[test]
    fn events_stats_and_ring_buffer() {
        let s = shield("||t.net^");
        for i in 0..(MAX_EVENTS + 40) {
            let url = format!("https://t.net/{i}");
            s.check(&req(&url, Some("https://page.org/"), ResourceType::Script));
        }
        let all = s.events_since(0);
        assert_eq!(all.len(), MAX_EVENTS);
        assert_eq!(all.last().unwrap().seq, (MAX_EVENTS + 40) as u64);
        assert_eq!(all.last().unwrap().source.as_deref(), Some("https://page.org/"));
        assert_eq!(s.events_since(all.last().unwrap().seq).len(), 0);
        assert_eq!(s.recent_events(3).len(), 3);
        assert_eq!(s.stats().blocked_total, (MAX_EVENTS + 40) as u64);
        s.burn();
        assert!(s.events_since(0).is_empty());
        assert_eq!(s.stats().blocked_total, 0);
        // sequence keeps increasing after a burn so pollers never see reuse
        s.check(&req("https://t.net/after", None, ResourceType::Script));
        assert!(s.events_since(0)[0].seq > (MAX_EVENTS + 40) as u64);
    }

    #[test]
    fn third_party_cookies_are_blocked_and_logged() {
        let s = shield("||x.com^");
        assert!(s.check_cookie("https://www.shop.com/cart", "shop.com"));
        assert!(s.check_cookie("https://www.shop.com/cart", ".shop.com"));
        assert!(s.check_cookie("https://www.shop.com/cart", "api.shop.com"));
        assert!(s.check_cookie("about:blank", "tracker.net"));
        assert!(!s.check_cookie("https://www.shop.com/cart", ".tracker.net"));
        let ev = s.events_since(0);
        assert_eq!(ev.len(), 1);
        assert_eq!(ev[0].kind, Category::Cookie);
        assert_eq!(ev[0].target, "tracker.net");
        assert_eq!(s.stats().cookies, 1);
    }

    #[test]
    fn disabled_shield_allows_everything_and_logs_nothing() {
        let s = shield("||t.net^");
        s.set_enabled(false);
        assert!(!blocked(&s, "https://t.net/x"));
        assert!(s.check_cookie("https://a.com/", "t.net"));
        s.report_fingerprint("https://a.com/", "canvas.toDataURL");
        assert!(s.events_since(0).is_empty());
        s.set_enabled(true);
        assert!(blocked(&s, "https://t.net/x"));
    }

    #[test]
    fn fingerprint_reports_feed_xray_and_script_is_embedded() {
        let s = Shield::new_empty();
        s.report_fingerprint("https://page.org/", "canvas.toDataURL");
        let ev = s.events_since(0);
        assert_eq!(ev[0].kind, Category::Fingerprint);
        assert_eq!(ev[0].target, "canvas.toDataURL");
        assert_eq!(s.stats().fingerprints, 1);
        let js = s.fingerprint_guard_script();
        for needle in ["__KUZGUN_FP__", "toDataURL", "getChannelData", "UNMASKED_VENDOR", "hardwareConcurrency"] {
            assert!(js.contains(needle), "script lacks {needle}");
        }
    }

    #[test]
    fn site_exceptions_switch_the_shield_off_for_one_site_only() {
        let s = shield("||t.net^");
        s.set_exceptions(["Shop.com".to_string()]);
        let t = ResourceType::Script;
        assert!(!s.check(&req("https://t.net/x", Some("https://www.shop.com/cart"), t)).is_blocked());
        assert!(s.check(&req("https://t.net/x", Some("https://other.org/"), t)).is_blocked());
        assert!(s.is_site_excepted("https://m.shop.com/"));
        assert!(!s.is_site_excepted("https://shop.com.evil.org/"));
        assert!(s.check_cookie("https://shop.com/", "t.net"));
        s.set_exceptions(Vec::new());
        assert!(s.check(&req("https://t.net/x", Some("https://www.shop.com/cart"), t)).is_blocked());
    }

    #[test]
    fn gram_index_agrees_with_a_brute_force_scan() {
        let list = "/ad/\n/adserver/*\n-banner-728.\n/track.js|\n|https://px.\n_ad_slot^\n@@/adserver/allowed/*\n/zz$important";
        let s = shield(list);
        let rules = parse_list(list).rules;
        let urls = [
            "https://a.com/ad/x", "https://a.com/lead/x", "https://a.com/adserver/1", "https://a.com/adserver/allowed/1",
            "https://a.com/x-banner-728.png", "https://a.com/js/track.js", "https://a.com/js/track.json",
            "https://px.example.com/", "https://a.com/_ad_slot?x", "https://a.com/zz", "https://a.com/", "https://a.com/AD/Y",
        ];
        for u in urls {
            let lower = u.to_ascii_lowercase();
            let parsed = parse_url(&lower).unwrap();
            let ctx = Ctx {
                url: &lower,
                host: parsed.host,
                host_end: parsed.host_end,
                source_host: Some("p.org"),
                third_party: true,
                rtype: ResourceType::Script,
            };
            let hit = |exception: bool| rules.iter().any(|r| r.exception == exception && r.applies(&ctx));
            let important = rules.iter().any(|r| r.important && !r.exception && r.applies(&ctx));
            let want = important || (hit(false) && !hit(true));
            let got = s.check(&req(u, Some("https://p.org/"), ResourceType::Script)).is_blocked();
            assert_eq!(got, want, "{u}");
        }
    }

    /// `cargo test -p core-vault --release -- --ignored --nocapture shield_throughput`
    #[test]
    #[ignore = "benchmark"]
    fn shield_throughput() {
        let mut list = String::from(DEFAULT_LIST);
        for i in 0..20_000 {
            list.push_str(&format!("\n||t{i}.example^\n/generic-ad-{i}/*"));
        }
        let s = shield(&list);
        let n = 200_000u32;
        let start = std::time::Instant::now();
        for _ in 0..n {
            let v = s.check(&req(
                "https://static.cdn.example.org/assets/js/app.bundle.min.js?v=1234",
                Some("https://www.example.org/"),
                ResourceType::Script,
            ));
            assert!(!v.is_blocked());
        }
        println!("{} rules, {} ns/check", s.stats().rules, start.elapsed().as_nanos() / u128::from(n));
    }

    #[test]
    fn verdicts_serialize_for_the_ui() {
        let v = Verdict::Block { category: Category::Tracker, rule: "||t.net^".into() };
        let json = serde_json::to_string(&v).unwrap();
        assert_eq!(json, r#"{"action":"block","category":"tracker","rule":"||t.net^"}"#);
        assert_eq!(serde_json::to_string(&Verdict::Allow).unwrap(), r#"{"action":"allow"}"#);
    }
}
