//! Which work space or account container a site opens in. The interface asks before it opens an address and the
//! shell asks before a page leaves for another site, so the first request never goes out of the wrong profile.
//! The same rules in TypeScript: `shared-ui/src/lib/siteRules.ts`.

use crate::{migrator::SiteRule, sites::host_key, Error, Result};

pub const MAX_RULES: usize = 200;

fn covers(rule: &SiteRule, host: &str) -> bool {
    host == rule.host || rule.subdomains && host.strip_suffix(&rule.host).is_some_and(|rest| rest.ends_with('.'))
}

/// The rule for an address: the longest host wins, and an exemption stops every wider rule.
pub fn rule_for<'a>(rules: &'a [SiteRule], url: &str) -> Option<&'a SiteRule> {
    let host = host_key(url)?;
    rules.iter().filter(|r| covers(r, &host)).max_by_key(|r| r.host.len()).filter(|r| !r.exempt)
}

/// Tidy hosts, one rule for each, and only places that exist.
pub fn validated(rules: Vec<SiteRule>) -> Result<Vec<SiteRule>> {
    if rules.len() > MAX_RULES {
        return Err(Error::InvalidInput("too many site rules"));
    }
    let mut out: Vec<SiteRule> = Vec::with_capacity(rules.len());
    for mut rule in rules {
        let host = rule.host.trim().trim_end_matches('.');
        // A host and nothing else: no port, path or sign-in part may hide in it.
        let key = host_key(&format!("http://{host}/")).filter(|_| !host.is_empty() && !host.contains(['/', ':', '@', '?', '#', '\\', ' ']));
        rule.host = key.ok_or(Error::InvalidInput("a site rule needs a host name"))?;
        if rule.exempt {
            (rule.space, rule.container) = Default::default();
        } else if rule.space.is_empty() && rule.container.is_empty() {
            return Err(Error::InvalidInput("a site rule needs a place"));
        }
        let known = |list: &[&str], id: &str| id.is_empty() || list.contains(&id);
        if !known(&crate::library::SPACES, &rule.space) && rule.space != "daily" || !known(&crate::library::CONTAINERS, &rule.container) {
            return Err(Error::InvalidInput("a site rule names an unknown place"));
        }
        out.retain(|r| r.host != rule.host);
        out.push(rule);
    }
    Ok(out)
}

#[cfg(test)]
mod tests;
