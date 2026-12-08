//! Finding KUZGUN devices on the local network (mDNS). A device announces itself
//! only while its pairing window is open, under a random name that says nothing
//! about the computer; searching happens only when the user asks. Finding a
//! device gives nothing away: joining still needs the code on its screen.

use std::{
    collections::BTreeMap,
    net::{IpAddr, SocketAddr},
    time::{Duration, Instant},
};

use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use serde::Serialize;

const SERVICE: &str = "_kuzgun-sync._tcp.local.";
const SEARCH: Duration = Duration::from_secs(3);

fn daemon() -> Option<ServiceDaemon> {
    let daemon = ServiceDaemon::new().ok()?;
    // Test builds never leave this machine.
    #[cfg(feature = "e2e")]
    {
        daemon.disable_interface(mdns_sd::IfKind::All).ok()?;
        daemon.enable_interface(mdns_sd::IfKind::LoopbackV4).ok()?;
    }
    Some(daemon)
}

/// Announced until dropped.
pub struct Announcement(ServiceDaemon);

impl Drop for Announcement {
    fn drop(&mut self) {
        let _ = self.0.shutdown();
    }
}

pub fn announce(name: &str, address: SocketAddr) -> Option<Announcement> {
    let daemon = daemon()?;
    let host = format!("{}.local.", name.to_ascii_lowercase());
    let info = ServiceInfo::new(SERVICE, name, &host, address.ip(), address.port(), None::<std::collections::HashMap<String, String>>).ok()?;
    daemon.register(info).ok()?;
    Some(Announcement(daemon))
}

#[derive(Debug, Clone, Serialize)]
pub struct Device {
    pub name: String,
    pub address: String,
}

/// Listen for a few seconds and report who is waiting to be paired.
pub fn search() -> Vec<Device> {
    let Some(daemon) = daemon() else { return Vec::new() };
    let Ok(events) = daemon.browse(SERVICE) else { return Vec::new() };
    let until = Instant::now() + SEARCH;
    let mut found = BTreeMap::new();
    while let Ok(event) = events.recv_timeout(until.saturating_duration_since(Instant::now())) {
        let ServiceEvent::ServiceResolved(service) = event else { continue };
        let name = service.get_fullname().trim_end_matches(SERVICE).trim_end_matches('.').to_string();
        let local = service.get_addresses_v4().into_iter().map(IpAddr::V4).find(|a| core_vault::sync::is_local_address(*a));
        if let Some(ip) = local {
            found.insert(name, SocketAddr::new(ip, service.get_port()).to_string());
        }
    }
    let _ = daemon.shutdown();
    found.into_iter().map(|(name, address)| Device { name, address }).collect()
}
