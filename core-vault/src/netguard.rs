//! Byte-level pieces of the optional "connection stability & DPI optimisation"
//! mode: DNS messages for DNS-over-HTTPS and TLS ClientHello fragmentation.
//! Pure functions; the shell's local proxy does the networking.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::ops::Range;

pub const TYPE_A: u16 = 1;
pub const TYPE_AAAA: u16 = 28;
const CLASS_IN: u16 = 1;
const TLS_HANDSHAKE: u8 = 22;
const CLIENT_HELLO: u8 = 1;
const EXT_SERVER_NAME: u16 = 0;

// ───────────────────────────── DNS ─────────────────────────────

/// A recursive query for `name` (RFC 1035 wire format, as RFC 8484 sends it).
pub fn dns_query(name: &str, qtype: u16) -> Option<Vec<u8>> {
    let name = name.trim_end_matches('.');
    if name.is_empty() || name.len() > 253 || !name.is_ascii() {
        return None;
    }
    // ID 0 (cache friendly), RD set, one question.
    let mut out = vec![0, 0, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0];
    for label in name.split('.') {
        if label.is_empty() || label.len() > 63 {
            return None;
        }
        out.push(label.len() as u8);
        out.extend_from_slice(label.as_bytes());
    }
    out.push(0);
    out.extend_from_slice(&qtype.to_be_bytes());
    out.extend_from_slice(&CLASS_IN.to_be_bytes());
    Some(out)
}

fn be16(b: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*b.get(at)?, *b.get(at + 1)?]))
}

/// Position just after the (possibly compressed) name starting at `at`.
fn skip_name(b: &[u8], mut at: usize) -> Option<usize> {
    loop {
        let len = *b.get(at)? as usize;
        if len & 0xC0 == 0xC0 {
            return Some(at + 2);
        }
        at += 1;
        if len == 0 {
            return Some(at);
        }
        at += len;
    }
}

/// Addresses (with their TTL in seconds) in a response; empty on any error.
pub fn dns_answers(b: &[u8]) -> Vec<(IpAddr, u32)> {
    parse_answers(b).unwrap_or_default()
}

fn parse_answers(b: &[u8]) -> Option<Vec<(IpAddr, u32)>> {
    let flags = be16(b, 2)?;
    // Must be a response with RCODE 0.
    if flags & 0x8000 == 0 || flags & 0x000F != 0 {
        return None;
    }
    let (questions, answers) = (be16(b, 4)?, be16(b, 6)?);
    let mut at = 12;
    for _ in 0..questions {
        at = skip_name(b, at)? + 4;
    }
    let mut out = Vec::new();
    for _ in 0..answers {
        at = skip_name(b, at)?;
        let kind = be16(b, at)?;
        let ttl = (u32::from(be16(b, at + 4)?) << 16) | u32::from(be16(b, at + 6)?);
        let len = be16(b, at + 8)? as usize;
        let data = b.get(at + 10..at + 10 + len)?;
        match (kind, len) {
            (TYPE_A, 4) => out.push((IpAddr::V4(Ipv4Addr::from(<[u8; 4]>::try_from(data).ok()?)), ttl)),
            (TYPE_AAAA, 16) => out.push((IpAddr::V6(Ipv6Addr::from(<[u8; 16]>::try_from(data).ok()?)), ttl)),
            _ => {} // CNAME and friends
        }
        at += 10 + len;
    }
    Some(out)
}

// ───────────────────────────── TLS ─────────────────────────────

/// Total length of the TLS record at the start of `b`, once the 5-byte header is there.
pub fn record_len(b: &[u8]) -> Option<usize> {
    Some(5 + be16(b, 3)? as usize)
}

/// `true` if `b` begins like a TLS handshake record.
pub fn is_handshake(b: &[u8]) -> bool {
    b.first() == Some(&TLS_HANDSHAKE) && b.get(1).is_none_or(|v| *v == 3)
}

/// Where the server name sits inside a ClientHello record.
pub fn sni_range(b: &[u8]) -> Option<Range<usize>> {
    if !is_handshake(b) || *b.get(5)? != CLIENT_HELLO {
        return None;
    }
    let mut at = 5 + 4 + 2 + 32; // record header, handshake header, version, random
    at += 1 + *b.get(at)? as usize; // session id
    at += 2 + be16(b, at)? as usize; // cipher suites
    at += 1 + *b.get(at)? as usize; // compression methods
    let end = at + 2 + be16(b, at)? as usize;
    at += 2;
    while at + 4 <= end {
        let (kind, len) = (be16(b, at)?, be16(b, at + 2)? as usize);
        if kind == EXT_SERVER_NAME {
            // list length (2), name type (1), name length (2), name
            let name = be16(b, at + 7)? as usize;
            let start = at + 9;
            return (name > 0 && start + name <= b.len()).then_some(start..start + name);
        }
        at += 4 + len;
    }
    None
}

/// Re-frame a complete ClientHello as two TLS records split in the middle of the
/// server name, so no single packet carries the whole host name. Servers reassemble
/// handshake records (RFC 8446 §5.1). Returns `None` if `b` is not a whole record.
pub fn fragment_client_hello(b: &[u8]) -> Option<Vec<Vec<u8>>> {
    let total = record_len(b)?;
    if !is_handshake(b) || b.len() < total || total < 7 {
        return None;
    }
    let cut = match sni_range(&b[..total]) {
        Some(name) => name.start + name.len() / 2,
        None => 6,
    }
    .clamp(6, total - 1);
    let frame = |payload: &[u8]| {
        let mut out = vec![b[0], b[1], b[2]];
        out.extend_from_slice(&(payload.len() as u16).to_be_bytes());
        out.extend_from_slice(payload);
        out
    };
    let mut out = vec![frame(&b[5..cut]), frame(&b[cut..total])];
    if b.len() > total {
        out.push(b[total..].to_vec());
    }
    Some(out)
}

/// A minimal but well-formed ClientHello, shared with the proxy's tests.
pub fn sample_client_hello(host: &str) -> Vec<u8> {
    let name = host.as_bytes();
    let mut ext = Vec::new();
    ext.extend_from_slice(&EXT_SERVER_NAME.to_be_bytes());
    ext.extend_from_slice(&((name.len() + 5) as u16).to_be_bytes());
    ext.extend_from_slice(&((name.len() + 3) as u16).to_be_bytes());
    ext.push(0);
    ext.extend_from_slice(&(name.len() as u16).to_be_bytes());
    ext.extend_from_slice(name);

    let mut body = vec![3, 3];
    body.extend_from_slice(&[7; 32]);
    body.push(0); // session id
    body.extend_from_slice(&[0, 2, 0x13, 0x01]);
    body.extend_from_slice(&[1, 0]);
    body.extend_from_slice(&(ext.len() as u16).to_be_bytes());
    body.extend_from_slice(&ext);

    let mut hs = vec![CLIENT_HELLO, 0];
    hs.extend_from_slice(&(body.len() as u16).to_be_bytes());
    hs.extend_from_slice(&body);

    let mut record = vec![TLS_HANDSHAKE, 3, 1];
    record.extend_from_slice(&(hs.len() as u16).to_be_bytes());
    record.extend_from_slice(&hs);
    record
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn query_is_encoded_label_by_label() {
        let q = dns_query("www.example.org.", TYPE_A).unwrap();
        assert_eq!(&q[..6], &[0, 0, 1, 0, 0, 1]);
        assert_eq!(&q[12..], b"\x03www\x07example\x03org\x00\x00\x01\x00\x01");
        for bad in ["", "a..b", "ünlü.com", &"a".repeat(64), &"a.".repeat(200)] {
            assert!(dns_query(bad, TYPE_A).is_none(), "{bad}");
        }
    }

    #[test]
    fn answers_are_read_through_cnames_and_compression() {
        let mut r = dns_query("a.example", TYPE_A).unwrap();
        r[2] = 0x81;
        r[3] = 0x80;
        r[7] = 3; // three answers
        r.extend_from_slice(&[0xC0, 12, 0, 5, 0, 1, 0, 0, 0, 60, 0, 2, 0xC0, 12]); // CNAME
        r.extend_from_slice(&[0xC0, 12, 0, 1, 0, 1, 0, 0, 1, 0, 0, 4, 93, 184, 216, 34]);
        r.extend_from_slice(&[0xC0, 12, 0, 28, 0, 1, 0, 0, 0, 30, 0, 16, 0x26, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
        let got = dns_answers(&r);
        assert_eq!(got.len(), 2);
        assert_eq!(got[0], ("93.184.216.34".parse().unwrap(), 256));
        assert_eq!(got[1], ("2606::1".parse().unwrap(), 30));
        // errors, queries and truncation yield nothing
        let mut nx = r.clone();
        nx[3] = 0x83;
        assert!(dns_answers(&nx).is_empty());
        assert!(dns_answers(&r[..r.len() - 3]).is_empty());
        assert!(dns_answers(&dns_query("a.example", TYPE_A).unwrap()).is_empty());
    }

    #[test]
    fn client_hello_is_split_inside_the_server_name() {
        let hello = sample_client_hello("blocked.example.org");
        let name = sni_range(&hello).unwrap();
        assert_eq!(&hello[name.clone()], b"blocked.example.org");

        let parts = fragment_client_hello(&hello).unwrap();
        assert_eq!(parts.len(), 2);
        for part in &parts {
            assert_eq!(part[0], TLS_HANDSHAKE);
            assert_eq!(record_len(part).unwrap(), part.len(), "each part is a complete record");
            assert!(!part.windows(name.len()).any(|w| w == b"blocked.example.org"));
        }
        // The handshake bytes are unchanged once reassembled.
        let joined: Vec<u8> = parts.iter().flat_map(|p| p[5..].to_vec()).collect();
        assert_eq!(joined, &hello[5..]);
    }

    #[test]
    fn partial_or_foreign_data_is_left_alone() {
        let hello = sample_client_hello("a.example");
        assert!(fragment_client_hello(&hello[..hello.len() - 1]).is_none());
        assert!(fragment_client_hello(b"GET / HTTP/1.1\r\n\r\n").is_none());
        assert!(fragment_client_hello(&[]).is_none());
        let mut with_extra = hello.clone();
        with_extra.extend_from_slice(b"rest");
        assert_eq!(fragment_client_hello(&with_extra).unwrap().last().unwrap(), b"rest");
        // truncated structures never panic
        for n in 0..hello.len() {
            let _ = sni_range(&hello[..n]);
        }
    }
}
