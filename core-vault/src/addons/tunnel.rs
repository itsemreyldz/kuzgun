//! Tab tunnels: proxies a tab or a work space is routed through. The address ends
//! up on the engine's command line, so only a bare `scheme://host:port` is taken.

use crate::migrator::VaultData;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};

pub const MAX_TUNNELS: usize = 8;
const MAX_NAME_CHARS: usize = 40;
/// The work spaces of the interface.
const SPACES: [&str; 8] = ["daily", "work", "school", "research", "game", "dev", "finance", "ghost"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tunnel {
    pub id: String,
    pub name: String,
    pub address: String,
}

pub fn tunnel_id_ok(id: &str) -> bool {
    !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// `socks5://host:port`, `http://…` or `https://…`, written one way. Anything
/// with a user, a path, a space or a quote is refused.
pub fn proxy_address(text: &str) -> Option<String> {
    let lower = text.trim().trim_end_matches('/').to_ascii_lowercase();
    let (scheme, rest) = lower.split_once("://")?;
    if !matches!(scheme, "socks5" | "http" | "https") {
        return None;
    }
    let (host, port) = rest.rsplit_once(':')?;
    let port: u16 = port.parse().ok().filter(|p| *p > 0)?;
    let host_ok = match host.strip_prefix('[').and_then(|h| h.strip_suffix(']')) {
        Some(six) => six.parse::<std::net::Ipv6Addr>().is_ok(),
        None => !host.is_empty() && host.len() <= 253 && !host.starts_with(['-', '.']) && host.bytes().all(|b| b.is_ascii_alphanumeric() || b"-.".contains(&b)),
    };
    host_ok.then(|| format!("{scheme}://{host}:{port}"))
}

pub fn set_tunnels(data: &mut VaultData, tunnels: Vec<Tunnel>) -> Result<()> {
    if tunnels.len() > MAX_TUNNELS {
        return Err(Error::InvalidInput("too many tunnels"));
    }
    let mut checked: Vec<Tunnel> = Vec::new();
    for t in tunnels {
        let name: String = t.name.trim().chars().take(MAX_NAME_CHARS).collect();
        let address = proxy_address(&t.address).ok_or(Error::InvalidInput("not a proxy address"))?;
        if !tunnel_id_ok(&t.id) || name.is_empty() || checked.iter().any(|c| c.id == t.id) {
            return Err(Error::InvalidInput("a tunnel needs a name"));
        }
        checked.push(Tunnel { id: t.id, name, address });
    }
    data.addons.tunnels = checked;
    Ok(())
}

/// Route every tab of a work space; an empty `tunnel` ends that.
pub fn set_space_tunnel(data: &mut VaultData, space: &str, tunnel: &str) -> Result<()> {
    if !SPACES.contains(&space) {
        return Err(Error::InvalidInput("unknown work space"));
    }
    if tunnel.is_empty() {
        data.addons.space_tunnels.remove(space);
    } else if data.addons.tunnels.iter().any(|t| t.id == tunnel) {
        data.addons.space_tunnels.insert(space.to_string(), tunnel.to_string());
    } else {
        return Err(Error::InvalidInput("no such tunnel"));
    }
    Ok(())
}

/// Where a page of `tunnel` must go. `None` means the page must not load at all:
/// an assignment that outlives its tunnel never turns into a direct connection.
pub fn tunnel_address(data: &VaultData, tunnel: &str) -> Option<String> {
    if !super::is_on(data, "tunnel") {
        return None;
    }
    data.addons.tunnels.iter().find(|t| t.id == tunnel).and_then(|t| proxy_address(&t.address))
}
