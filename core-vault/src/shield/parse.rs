//! Reading Adblock-style filter lists.

use super::*;

pub(super) struct ParsedList {
    pub(super) rules: Vec<Rule>,
    pub(super) skipped: usize,
    pub(super) version: Option<String>,
}

pub(super) fn looks_like_domain(s: &str) -> bool {
    s.contains('.')
        && !s.starts_with('.')
        && !s.ends_with('.')
        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

pub(super) fn parse_options(opts: &str, rule: &mut Rule) -> bool {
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

pub(super) fn parse_rule(line: &str, category: Category) -> Option<Rule> {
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

pub(super) fn parse_list(text: &str) -> ParsedList {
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
