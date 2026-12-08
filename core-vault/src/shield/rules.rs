//! URL splitting, wildcard patterns and the indexed rule set.

use super::*;

pub(super) struct ParsedUrl<'a> {
    pub(super) host: &'a str,
    /// Byte index in the lower-cased URL where the host ends.
    pub(super) host_end: usize,
}

/// Lower-case only when needed; most request URLs already are.
pub(super) fn lowered(s: &str) -> Cow<'_, str> {
    let s = s.trim();
    if s.bytes().any(|b| b.is_ascii_uppercase()) {
        Cow::Owned(s.to_ascii_lowercase())
    } else {
        Cow::Borrowed(s)
    }
}

pub(super) fn parse_url(lower: &str) -> Option<ParsedUrl<'_>> {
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

pub(super) const MULTI_PART_SUFFIXES: &[&str] = &[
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

pub(super) fn host_matches_domain(host: &str, domain: &str) -> bool {
    host == domain
        || (host.len() > domain.len()
            && host.ends_with(domain)
            && host.as_bytes()[host.len() - domain.len() - 1] == b'.')
}

// ───────────────────────────── patterns ─────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Tok {
    Lit(String),
    Star,
    Sep,
}

#[derive(Debug, Clone)]
pub(super) struct Pattern {
    pub(super) toks: Vec<Tok>,
    pub(super) start_anchor: bool,
    pub(super) end_anchor: bool,
    /// Longest literal – cheap pre-filter for generic rules.
    pub(super) needle: String,
}

pub(super) fn is_sep_byte(b: u8) -> bool {
    !(b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b'%'))
}

pub(super) fn match_toks(toks: &[Tok], text: &[u8], pos: usize, end_anchor: bool) -> bool {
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
    pub(super) fn parse(body: &str, start_anchor: bool) -> Option<Pattern> {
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

    pub(super) fn matches_generic(&self, url: &str) -> bool {
        if !self.needle.is_empty() && !url.contains(&self.needle) {
            return false;
        }
        let bytes = url.as_bytes();
        if self.start_anchor {
            return match_toks(&self.toks, bytes, 0, self.end_anchor);
        }
        (0..=bytes.len()).any(|s| match_toks(&self.toks, bytes, s, self.end_anchor))
    }

    pub(super) fn matches_at(&self, url: &str, pos: usize) -> bool {
        match_toks(&self.toks, url.as_bytes(), pos, self.end_anchor)
    }
}

// ───────────────────────────── rules ─────────────────────────────

#[derive(Debug, Clone)]
pub(super) enum Target {
    /// `||host…` – the request host must be `host` or a subdomain of it, then
    /// `pattern` must match right after the host.
    Host { host: String, pattern: Pattern },
    Generic(Pattern),
}

#[derive(Debug, Clone)]
pub(super) struct Rule {
    pub(super) raw: String,
    pub(super) target: Target,
    pub(super) category: Category,
    pub(super) exception: bool,
    pub(super) important: bool,
    /// `Some(true)` third-party only, `Some(false)` first-party only.
    pub(super) third_party: Option<bool>,
    pub(super) types_allow: u16,
    pub(super) types_deny: u16,
    pub(super) domains_include: Vec<String>,
    pub(super) domains_exclude: Vec<String>,
}

pub(super) struct Ctx<'a> {
    pub(super) url: &'a str,
    pub(super) host: &'a str,
    pub(super) host_end: usize,
    pub(super) source_host: Option<&'a str>,
    pub(super) third_party: bool,
    pub(super) rtype: ResourceType,
}

impl Rule {
    pub(super) fn applies(&self, c: &Ctx) -> bool {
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
pub(super) struct GenericIndex {
    pub(super) by_gram: HashMap<[u8; GRAM], Vec<u32>>,
    /// Literals shorter than a gram: always checked.
    pub(super) short: Vec<u32>,
}

impl GenericIndex {
    pub(super) fn insert(&mut self, id: u32, needle: &str) {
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
pub(super) struct RuleSet {
    pub(super) rules: Vec<Rule>,
    pub(super) block_host: HashMap<String, Vec<u32>>,
    pub(super) block_generic: GenericIndex,
    pub(super) exc_host: HashMap<String, Vec<u32>>,
    pub(super) exc_generic: GenericIndex,
    pub(super) blocks: usize,
    pub(super) exceptions: usize,
    pub(super) version: Option<String>,
}

impl RuleSet {
    pub(super) fn build(rules: Vec<Rule>, version: Option<String>) -> RuleSet {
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
    pub(super) fn scan<'a>(&'a self, ids: &[u32], c: &Ctx, best: &mut Option<&'a Rule>) -> bool {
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

    pub(super) fn find(&self, host_map: &HashMap<String, Vec<u32>>, generic: &GenericIndex, c: &Ctx) -> Option<&Rule> {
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

    pub(super) fn judge(&self, c: &Ctx) -> Option<&Rule> {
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
