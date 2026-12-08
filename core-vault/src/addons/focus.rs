//! Deep focus: the sites closed while a focus session runs. The session itself is
//! held in memory by the shell; only the list is kept.

use crate::migrator::VaultData;

pub const MAX_BLOCKED: usize = 100;

/// The host a user means by "youtube.com" or a pasted address; `None` if neither.
pub fn site(text: &str) -> Option<String> {
    let text = text.trim();
    let with_scheme = if text.contains("://") { text.to_string() } else { format!("https://{text}") };
    let url = url::Url::parse(&with_scheme).ok()?;
    let host = url.host_str()?.trim_end_matches('.').to_ascii_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    (host.contains('.') || host == "localhost").then(|| host.to_string())
}

/// Keep the list: one entry a site, in the order given.
pub fn set_blocked(data: &mut VaultData, entries: &[String]) {
    let mut kept: Vec<String> = Vec::new();
    for host in entries.iter().filter_map(|e| site(e)) {
        if kept.len() < MAX_BLOCKED && !kept.contains(&host) {
            kept.push(host);
        }
    }
    data.addons.blocked = kept;
}

/// Whether `url` is on a listed site or one of its subdomains.
pub fn blocks(list: &[String], url: &str) -> bool {
    let Some(host) = url::Url::parse(url).ok().and_then(|u| u.host_str().map(|h| h.trim_end_matches('.').to_ascii_lowercase())) else {
        return false;
    };
    list.iter().any(|entry| host.strip_suffix(entry.as_str()).is_some_and(|rest| rest.is_empty() || rest.ends_with('.')))
}
