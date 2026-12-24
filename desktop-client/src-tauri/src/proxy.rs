//! Local forward proxy behind "Ağ Bağlantı Kararlılığı & DPI Optimizasyonu".
//!
//! Only KUZGUN's own webviews are pointed at it (loopback, a random port), so
//! other programs and games are untouched. It resolves names over HTTPS and
//! splits the TLS ClientHello so the server name does not sit in one packet.
//! The TLS session itself is never opened: pages stay end-to-end encrypted.
//!
//! Started only when the user switched the feature on.

use core_vault::netguard::{self, TYPE_A, TYPE_AAAA};
use parking_lot::Mutex;
use std::{
    collections::HashMap,
    io,
    net::{IpAddr, SocketAddr, ToSocketAddrs},
    sync::{
        atomic::{AtomicU8, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
};

const DOH_SERVERS: [&str; 2] = ["https://1.1.1.1/dns-query", "https://8.8.8.8/dns-query"];
const MAX_HEAD: usize = 32 * 1024;
const MAX_HELLO: usize = 17 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(8);
const DOH_TIMEOUT: Duration = Duration::from_secs(5);
const CACHE_LIMIT: usize = 2048;

/// What came of the last question to the name servers: 0 nothing asked yet, 1 answered, 2 none could be reached.
static REACHED: AtomicU8 = AtomicU8::new(0);

/// Whether the name servers answered when they were last asked; nothing is asked for the sake of this.
pub fn names_answer() -> Option<bool> {
    match REACHED.load(Ordering::Relaxed) {
        0 => None,
        n => Some(n == 1),
    }
}

/// Name resolution used by the proxy (blocking).
pub trait Resolve: Send + Sync + 'static {
    fn resolve(&self, host: &str) -> io::Result<Vec<IpAddr>>;
}

/// Names that only the local network knows go to the system resolver.
fn is_local_name(host: &str) -> bool {
    let host = host.trim_end_matches('.');
    !host.contains('.') || [".local", ".localhost", ".lan", ".home.arpa", ".internal"].iter().any(|s| host.ends_with(s))
}

/// Addresses a public name must never point at (DNS rebinding into the LAN).
fn is_private(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => v.is_private() || v.is_loopback() || v.is_link_local() || v.is_unspecified() || v.is_broadcast(),
        IpAddr::V6(v) => {
            v.is_loopback()
                || v.is_unspecified()
                || (v.segments()[0] & 0xfe00) == 0xfc00 // unique local
                || (v.segments()[0] & 0xffc0) == 0xfe80 // link local
                || v.to_ipv4_mapped().is_some_and(|m| is_private(&IpAddr::V4(m)))
        }
    }
}

pub struct DohResolver {
    agent: ureq::Agent,
    cache: Mutex<HashMap<String, (Vec<IpAddr>, Instant)>>,
    servers: [&'static str; 2],
    reached: &'static AtomicU8,
}

impl DohResolver {
    pub fn new() -> Self {
        Self::asking(DOH_SERVERS, &REACHED)
    }

    fn asking(servers: [&'static str; 2], reached: &'static AtomicU8) -> Self {
        let agent = ureq::Agent::config_builder()
            .https_only(true)
            .proxy(None)
            .timeout_global(Some(DOH_TIMEOUT))
            .build()
            .into();
        Self { agent, cache: Mutex::new(HashMap::new()), servers, reached }
    }

    fn query(&self, server: &str, host: &str, qtype: u16) -> Option<Vec<(IpAddr, u32)>> {
        let query = netguard::dns_query(host, qtype)?;
        let mut response = self
            .agent
            .post(server)
            .header("content-type", "application/dns-message")
            .header("accept", "application/dns-message")
            .send(&query[..])
            .ok()?;
        let body = response.body_mut().with_config().limit(64 * 1024).read_to_vec().ok()?;
        Some(netguard::dns_answers(&body))
    }
}

impl Resolve for DohResolver {
    fn resolve(&self, host: &str) -> io::Result<Vec<IpAddr>> {
        if let Ok(ip) = host.parse::<IpAddr>() {
            return Ok(vec![ip]);
        }
        if is_local_name(host) {
            return Ok((host, 0u16).to_socket_addrs()?.map(|a| a.ip()).collect());
        }
        let key = host.to_ascii_lowercase();
        if let Some((ips, until)) = self.cache.lock().get(&key) {
            if *until > Instant::now() {
                return Ok(ips.clone());
            }
        }
        // No silent fall-back to plain DNS: that would defeat what the user switched on.
        let mut reached = false;
        for server in self.servers {
            let Some(mut answers) = self.query(server, &key, TYPE_A) else { continue };
            reached = true;
            self.reached.store(1, Ordering::Relaxed);
            if answers.is_empty() {
                answers = self.query(server, &key, TYPE_AAAA).unwrap_or_default();
            }
            answers.retain(|(ip, _)| !is_private(ip));
            if answers.is_empty() {
                break;
            }
            let ttl = answers.iter().map(|(_, t)| *t).min().unwrap_or(60).clamp(30, 3600);
            let ips: Vec<IpAddr> = answers.into_iter().map(|(ip, _)| ip).collect();
            let mut cache = self.cache.lock();
            if cache.len() >= CACHE_LIMIT {
                cache.clear();
            }
            cache.insert(key, (ips.clone(), Instant::now() + Duration::from_secs(ttl.into())));
            return Ok(ips);
        }
        if !reached {
            self.reached.store(2, Ordering::Relaxed);
        }
        Err(io::Error::new(io::ErrorKind::NotFound, "name could not be resolved over DoH"))
    }
}

/// Bind a loopback port now (so it can go into the browser switches) and return it.
pub fn bind() -> io::Result<(std::net::TcpListener, u16)> {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0))?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    Ok((listener, port))
}

/// Accept connections until the app exits.
pub async fn serve(listener: std::net::TcpListener, resolver: Arc<dyn Resolve>) {
    let Ok(listener) = TcpListener::from_std(listener) else { return };
    loop {
        let Ok((client, peer)) = listener.accept().await else {
            tokio::time::sleep(Duration::from_millis(100)).await;
            continue;
        };
        if !peer.ip().is_loopback() {
            continue;
        }
        let resolver = resolver.clone();
        tokio::spawn(async move {
            let _ = handle(client, resolver).await;
        });
    }
}

struct Head {
    method: String,
    target: String,
    version: String,
    headers: Vec<String>,
}

fn parse_head(head: &str) -> Option<Head> {
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split(' ');
    let (method, target, version) = (first.next()?, first.next()?, first.next()?);
    if first.next().is_some() || !version.starts_with("HTTP/1.") {
        return None;
    }
    Some(Head {
        method: method.into(),
        target: target.into(),
        version: version.into(),
        headers: lines.filter(|l| !l.is_empty()).map(String::from).collect(),
    })
}

/// `host:port` or `[v6]:port`.
fn split_authority(authority: &str, default_port: u16) -> Option<(String, u16)> {
    let (host, port) = match authority.strip_prefix('[') {
        Some(rest) => {
            let (host, tail) = rest.split_once(']')?;
            (host, tail.strip_prefix(':'))
        }
        None => match authority.rsplit_once(':') {
            Some((h, p)) => (h, Some(p)),
            None => (authority, None),
        },
    };
    let port = match port {
        Some(p) => p.parse().ok()?,
        None => default_port,
    };
    (!host.is_empty()).then(|| (host.to_string(), port))
}

async fn connect(resolver: Arc<dyn Resolve>, host: String, port: u16) -> io::Result<TcpStream> {
    let ips = tokio::task::spawn_blocking(move || resolver.resolve(&host)).await.map_err(io::Error::other)??;
    let mut last = io::Error::new(io::ErrorKind::NotFound, "no address");
    for ip in ips.into_iter().take(4) {
        match tokio::time::timeout(CONNECT_TIMEOUT, TcpStream::connect(SocketAddr::new(ip, port))).await {
            Ok(Ok(stream)) => return Ok(stream),
            Ok(Err(e)) => last = e,
            Err(_) => last = io::ErrorKind::TimedOut.into(),
        }
    }
    Err(last)
}

async fn refuse(client: &mut TcpStream, status: &str) -> io::Result<()> {
    client
        .write_all(format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes())
        .await
}

/// Forward the first client bytes, re-framing a TLS ClientHello into two records.
async fn send_first_flight(client: &mut TcpStream, server: &mut TcpStream, mut buffered: Vec<u8>) -> io::Result<()> {
    let mut chunk = [0u8; 4096];
    loop {
        if !buffered.is_empty() && !netguard::is_handshake(&buffered) {
            break;
        }
        if buffered.len() >= 5 && netguard::record_len(&buffered).is_some_and(|n| buffered.len() >= n || n > MAX_HELLO) {
            break;
        }
        let n = client.read(&mut chunk).await?;
        if n == 0 {
            break;
        }
        buffered.extend_from_slice(&chunk[..n]);
    }
    match netguard::fragment_client_hello(&buffered) {
        Some(parts) => {
            for part in parts {
                server.write_all(&part).await?;
                server.flush().await?;
                // Give the first segment a head start so the two are not merged.
                tokio::time::sleep(Duration::from_millis(2)).await;
            }
        }
        None => server.write_all(&buffered).await?,
    }
    Ok(())
}

async fn handle(mut client: TcpStream, resolver: Arc<dyn Resolve>) -> io::Result<()> {
    let mut buffer = Vec::with_capacity(2048);
    let mut chunk = [0u8; 4096];
    let head_end = loop {
        if let Some(at) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
            break at + 4;
        }
        let n = client.read(&mut chunk).await?;
        if n == 0 || buffer.len() + n > MAX_HEAD {
            return Ok(());
        }
        buffer.extend_from_slice(&chunk[..n]);
    };
    let rest = buffer.split_off(head_end);
    let Some(head) = std::str::from_utf8(&buffer).ok().and_then(parse_head) else {
        return refuse(&mut client, "400 Bad Request").await;
    };

    if head.method == "CONNECT" {
        let Some((host, port)) = split_authority(&head.target, 443) else {
            return refuse(&mut client, "400 Bad Request").await;
        };
        let Ok(mut server) = connect(resolver, host, port).await else {
            return refuse(&mut client, "502 Bad Gateway").await;
        };
        server.set_nodelay(true)?;
        client.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n").await?;
        send_first_flight(&mut client, &mut server, rest).await?;
        tokio::io::copy_bidirectional(&mut client, &mut server).await?;
        return Ok(());
    }

    // Plain http: `GET http://host/path` becomes `GET /path` at that host.
    let url = tauri::Url::parse(&head.target).ok().filter(|u| u.scheme() == "http");
    let Some((url, host)) = url.and_then(|u| u.host_str().map(|h| (u.clone(), h.trim_matches(['[', ']']).to_string()))) else {
        return refuse(&mut client, "400 Bad Request").await;
    };
    let Ok(mut server) = connect(resolver, host, url.port_or_known_default().unwrap_or(80)).await else {
        return refuse(&mut client, "502 Bad Gateway").await;
    };
    let path = match url.query() {
        Some(q) => format!("{}?{q}", url.path()),
        None => url.path().to_string(),
    };
    let mut request = format!("{} {path} {}\r\n", head.method, head.version);
    for line in &head.headers {
        let name = line.split(':').next().unwrap_or_default().to_ascii_lowercase();
        if name != "proxy-connection" && name != "connection" {
            request.push_str(line);
            request.push_str("\r\n");
        }
    }
    // One request per connection: the next one may be for another host.
    request.push_str("Connection: close\r\n\r\n");
    server.write_all(request.as_bytes()).await?;
    server.write_all(&rest).await?;
    tokio::io::copy_bidirectional(&mut client, &mut server).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixed;
    impl Resolve for Fixed {
        fn resolve(&self, host: &str) -> io::Result<Vec<IpAddr>> {
            match host {
                "site.test" => Ok(vec!["127.0.0.1".parse().unwrap()]),
                _ => Err(io::ErrorKind::NotFound.into()),
            }
        }
    }

    async fn proxy() -> u16 {
        let (listener, port) = bind().unwrap();
        tokio::spawn(serve(listener, Arc::new(Fixed)));
        port
    }

    #[tokio::test]
    async fn connect_tunnels_and_splits_the_client_hello() {
        let upstream = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let up_port = upstream.local_addr().unwrap().port();
        let hello = netguard::sample_client_hello("site.test");
        let expected = netguard::fragment_client_hello(&hello).unwrap().concat();
        let want = expected.len();
        let server = tokio::spawn(async move {
            let (mut s, _) = upstream.accept().await.unwrap();
            let mut got = vec![0; want];
            s.read_exact(&mut got).await.unwrap();
            s.write_all(b"pong").await.unwrap();
            got
        });

        let mut c = TcpStream::connect(("127.0.0.1", proxy().await)).await.unwrap();
        c.write_all(format!("CONNECT site.test:{up_port} HTTP/1.1\r\nHost: site.test\r\n\r\n").as_bytes()).await.unwrap();
        let mut ok = vec![0; b"HTTP/1.1 200 Connection Established\r\n\r\n".len()];
        c.read_exact(&mut ok).await.unwrap();
        // The browser may deliver the hello in pieces.
        c.write_all(&hello[..9]).await.unwrap();
        c.write_all(&hello[9..]).await.unwrap();
        let mut pong = [0; 4];
        c.read_exact(&mut pong).await.unwrap();

        let got = server.await.unwrap();
        assert_eq!(&pong, b"pong");
        assert_eq!(got, expected);
        assert_ne!(got, hello, "two records, not one");
    }

    #[tokio::test]
    async fn plain_http_is_forwarded_in_origin_form() {
        let upstream = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let up_port = upstream.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            let (mut s, _) = upstream.accept().await.unwrap();
            let mut got = Vec::new();
            let mut chunk = [0; 1024];
            while !got.windows(4).any(|w| w == b"\r\n\r\n") {
                let n = s.read(&mut chunk).await.unwrap();
                got.extend_from_slice(&chunk[..n]);
            }
            s.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok").await.unwrap();
            String::from_utf8(got).unwrap()
        });

        let mut c = TcpStream::connect(("127.0.0.1", proxy().await)).await.unwrap();
        let request = format!("GET http://site.test:{up_port}/a/b?c=1 HTTP/1.1\r\nHost: site.test\r\nProxy-Connection: keep-alive\r\n\r\n");
        c.write_all(request.as_bytes()).await.unwrap();
        let mut reply = String::new();
        c.read_to_string(&mut reply).await.unwrap();
        let sent = server.await.unwrap();
        assert!(sent.starts_with("GET /a/b?c=1 HTTP/1.1\r\n"), "{sent}");
        assert!(sent.contains("Connection: close") && !sent.contains("Proxy-Connection"));
        assert!(reply.ends_with("ok"));
    }

    #[tokio::test]
    async fn unknown_names_and_junk_are_refused() {
        let port = proxy().await;
        for (request, status) in [
            ("CONNECT nowhere.test:443 HTTP/1.1\r\n\r\n", "502"),
            ("GET /relative HTTP/1.1\r\n\r\n", "400"),
            ("nonsense\r\n\r\n", "400"),
        ] {
            let mut c = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            c.write_all(request.as_bytes()).await.unwrap();
            let mut reply = String::new();
            c.read_to_string(&mut reply).await.unwrap();
            assert!(reply.contains(status), "{request:?} -> {reply:?}");
        }
    }

    #[test]
    fn authorities_and_name_classes() {
        assert_eq!(split_authority("a.com:8443", 443), Some(("a.com".into(), 8443)));
        assert_eq!(split_authority("a.com", 80), Some(("a.com".into(), 80)));
        assert_eq!(split_authority("[::1]:443", 80), Some(("::1".into(), 443)));
        assert_eq!(split_authority(":443", 80), None);
        assert_eq!(split_authority("a.com:x", 80), None);
        assert!(is_local_name("printer") && is_local_name("nas.local") && !is_local_name("example.org"));
        for ip in ["127.0.0.1", "10.0.0.1", "192.168.1.1", "169.254.1.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"] {
            assert!(is_private(&ip.parse().unwrap()), "{ip}");
        }
        assert!(!is_private(&"93.184.216.34".parse().unwrap()));
    }

    /// Nothing listens on port 1: the name is refused, not asked for in the open, and the settings can say why.
    #[test]
    fn a_name_server_out_of_reach_is_said_and_not_gone_around() {
        static HERE: AtomicU8 = AtomicU8::new(0);
        let away = DohResolver::asking(["https://127.0.0.1:1/dns-query", "https://127.0.0.1:1/dns-query"], &HERE);
        assert_eq!(away.resolve("127.0.0.1").unwrap().len(), 1);
        assert_eq!(HERE.load(Ordering::Relaxed), 0, "an address needs no name server");
        assert!(away.resolve("example.com").is_err());
        assert_eq!(HERE.load(Ordering::Relaxed), 2);
    }

    #[test]
    #[ignore = "needs internet access"]
    fn doh_resolves_a_real_name() {
        assert!(!DohResolver::new().resolve("example.com").unwrap().is_empty());
    }
}
