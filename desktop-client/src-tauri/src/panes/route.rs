//! The engine switches of a tunnelled page. Everything the page sends goes to the
//! proxy or nowhere: no direct fallback, no local name lookups, no UDP around it.

/// Replaced for a tunnelled profile, whatever the everyday pages use.
const REPLACED: [&str; 5] = ["--proxy-server=", "--proxy-bypass-list=", "--webrtc-ip-handling-policy=", "--disable-quic", "--host-resolver-rules="];

/// `base` is what every page gets; `address` is a checked `scheme://host:port`.
pub fn engine_args(base: &str, address: &str) -> String {
    let mut args: Vec<&str> = base.split(' ').filter(|a| !a.is_empty() && !REPLACED.iter().any(|r| a.starts_with(r))).collect();
    let host = address.split_once("://").and_then(|(_, rest)| rest.rsplit_once(':')).map_or("", |(host, _)| host);
    let host = host.trim_start_matches('[').trim_end_matches(']');
    let proxy = format!("--proxy-server={address}");
    // Nothing but the proxy's own name is looked up on this computer.
    let names = format!("--host-resolver-rules=\"MAP * ~NOTFOUND , EXCLUDE {host}\"");
    args.extend([
        proxy.as_str(),
        // Loopback addresses go through the tunnel too.
        "--proxy-bypass-list=<-loopback>",
        "--disable-quic",
        "--webrtc-ip-handling-policy=disable_non_proxied_udp",
        names.as_str(),
    ]);
    args.join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_no_way_around_the_proxy() {
        let base = "--disable-features=x --proxy-server=http://127.0.0.1:5151 --disable-quic --proxy-bypass-list=localhost --webrtc-ip-handling-policy=default_public_interface_only --keep";
        let args = engine_args(base, "socks5://tor.local:9050");
        assert!(args.starts_with("--disable-features=x --keep "), "{args}");
        assert_eq!(args.matches("--proxy-server=").count(), 1);
        assert!(args.contains("--proxy-server=socks5://tor.local:9050"));
        assert!(args.contains("--proxy-bypass-list=<-loopback>") && !args.contains("localhost"));
        assert!(args.contains("disable_non_proxied_udp") && !args.contains("default_public"));
        assert!(args.contains("--host-resolver-rules=\"MAP * ~NOTFOUND , EXCLUDE tor.local\""));
        assert!(engine_args("", "http://[::1]:8080").contains("EXCLUDE ::1\""));
    }
}
