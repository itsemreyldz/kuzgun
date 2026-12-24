//! Serverless sync between two of the user's own devices.
//!
//! * [`snapshot`] / [`merge`] – what travels, and how two vaults agree: the
//!   newer change wins per record, deletions travel as marks.
//! * [`write_package`] / [`read_package`] – an encrypted `.kuzgun-sync` file.
//! * [`serve`] / [`request`] – a direct exchange over a socket the caller owns.
//!
//! Both are protected by a one-time code of 100 random bits. It is never a
//! password the user picks, so nothing here needs to resist guessing a weak one.
//!
//! History, open tabs, the hardware-profile seed and the switches that describe
//! one device (auto-update, network proxy, extensions) are never sent.

use crate::browser_move::{self, OpenTab};
use ml_kem::{Decapsulate, DecapsulationKey768, Encapsulate, EncapsulationKey768, KeyExport, TryKeyInit};
use x25519_dalek::{PublicKey, StaticSecret};
use crate::crypto::{self, random_bytes};
use crate::library::{self, fold, site_of};
use crate::memory::SecureKey;
use crate::migrator::{Bookmark, MarkKind, Settings, SyncMark, Theme, VaultData};
use crate::passwords::{self, Credential, CredentialInput};
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{IpAddr, SocketAddr};
use zeroize::Zeroizing;

pub const PACKAGE_EXTENSION: &str = "kuzgun-sync";
const FORMAT: u32 = 1;
const PACKAGE_MAGIC: &[u8; 8] = b"KZSYNC01";
const WIRE_MAGIC: &[u8; 4] = b"KZS2";
/// ML-KEM-768 public key and ciphertext sizes.
const KEM_KEY_BYTES: usize = 1184;
const KEM_CT_BYTES: usize = 1088;
const LINK_SCHEME: &str = "kuzgun-sync://";
/// Crockford base32: no I, L, O or U to misread.
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LEN: usize = 20;
/// Largest message after the other side proved it knows the code.
const MAX_MESSAGE: usize = 32 * 1024 * 1024;
/// Largest message before that.
const MAX_HELLO: usize = 128;
pub const MAX_PACKAGE_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Snapshot {
    format: u32,
    pub created_ms: u64,
    /// Only changes from this moment on are included; 0 means everything.
    pub since_ms: u64,
    pub bookmarks: Vec<Bookmark>,
    pub folders: Vec<String>,
    pub passwords: Vec<Credential>,
    pub marks: Vec<SyncMark>,
    pub shield_exceptions: Vec<String>,
    pub settings: Option<Settings>,
    pub settings_updated_ms: u64,
    pub theme: Option<Theme>,
    pub theme_updated_ms: u64,
    /// Pages open on the sending device.
    #[serde(default)]
    pub tabs: Vec<OpenTab>,
}

/// What a merge changed on this side.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct SyncReport {
    pub bookmarks_added: usize,
    pub bookmarks_updated: usize,
    pub bookmarks_removed: usize,
    pub passwords_added: usize,
    pub passwords_updated: usize,
    pub passwords_removed: usize,
    pub folders_changed: bool,
    pub exceptions_changed: bool,
    pub settings_changed: bool,
    pub theme_changed: bool,
    /// Pages open on the other device that are not in this session.
    pub tabs: Vec<OpenTab>,
}

impl SyncReport {
    pub fn changed(&self) -> bool {
        *self != SyncReport::default()
    }
}

/// The part of the vault that travels. `since_ms` > 0 limits it to changes.
pub fn snapshot(data: &VaultData, since_ms: u64, now_ms: u64) -> Snapshot {
    let all = since_ms == 0;
    let marks: Vec<SyncMark> = data.sync_marks.iter().filter(|m| all || m.at >= since_ms).cloned().collect();
    let bookmarks: Vec<Bookmark> = data.bookmarks.iter().filter(|b| all || b.updated_ms >= since_ms).cloned().collect();
    let marked = |kind: MarkKind, key: &str| marks.iter().any(|m| m.kind == kind && m.key == key);
    Snapshot {
        format: FORMAT,
        created_ms: now_ms,
        since_ms,
        folders: data
            .folders
            .iter()
            .filter(|f| all || marked(MarkKind::Folder, &fold(f)) || bookmarks.iter().any(|b| &b.folder == *f))
            .cloned()
            .collect(),
        passwords: data.passwords.iter().filter(|c| all || c.updated_at >= since_ms).cloned().collect(),
        shield_exceptions: data
            .shield_exceptions
            .iter()
            .filter(|s| all || marked(MarkKind::ShieldException, s))
            .cloned()
            .collect(),
        settings: (all || data.settings_updated_ms >= since_ms).then(|| library::portable_settings(&data.settings)),
        settings_updated_ms: data.settings_updated_ms,
        theme: (all || data.theme_updated_ms >= since_ms).then(|| data.theme.clone()),
        theme_updated_ms: data.theme_updated_ms,
        tabs: if all {
            data.session
                .iter()
                .filter(|t| t.container.is_empty())
                .take(browser_move::MAX_TABS)
                .map(|t| OpenTab { url: t.url.clone(), title: t.title.clone() })
                .collect()
        } else {
            Vec::new()
        },
        bookmarks,
        marks,
    }
}

// ───────────────────────────── merging ─────────────────────────────

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// A bookmark from the other side, held to the same rules as a typed one.
fn clean_bookmark(raw: &Bookmark, now_ms: u64) -> Option<Bookmark> {
    if !valid_id(&raw.id) {
        return None;
    }
    let mut out = Bookmark::checked(&raw.title, &raw.url, raw.created_ms.min(now_ms)).ok()?;
    out.id = raw.id.clone();
    out.updated_ms = raw.updated_ms.min(now_ms);
    out.folder = library::folder_name(&raw.folder).unwrap_or_default();
    out.note = library::clean_note(&raw.note);
    out.cover = library::clean_cover(&raw.cover).unwrap_or_default().to_string();
    Some(out)
}

fn clean_login(raw: &Credential, now_ms: u64) -> Option<Credential> {
    if !valid_id(&raw.id) {
        return None;
    }
    let input = CredentialInput {
        title: raw.title.clone(),
        url: raw.url.clone(),
        username: raw.username.clone(),
        password: raw.password.clone(),
        totp_secret: raw.totp_secret.clone(),
        notes: raw.notes.clone(),
    };
    passwords::checked(input, raw.id.clone(), raw.created_at.min(now_ms), raw.updated_at.min(now_ms)).ok()
}

/// Keep the newest mark per thing; a deletion wins a tie.
fn merge_marks(data: &mut VaultData, incoming: &[SyncMark], now_ms: u64) {
    let mut known: HashMap<(MarkKind, String), (u64, bool)> =
        data.sync_marks.iter().map(|m| ((m.kind, m.key.clone()), (m.at, m.deleted))).collect();
    for mark in incoming.iter().take(library::MAX_SYNC_MARKS).filter(|m| m.key.len() <= 256) {
        let at = mark.at.min(now_ms);
        let key = (mark.kind, mark.key.clone());
        if known.get(&key).is_none_or(|&(old, deleted)| (at, mark.deleted) > (old, deleted)) {
            known.insert(key, (at, mark.deleted));
            library::mark(data, mark.kind, &mark.key, at, mark.deleted);
        }
    }
}

/// When each deleted thing of `kind` was deleted.
fn deletions(data: &VaultData, kind: MarkKind) -> HashMap<String, u64> {
    data.sync_marks.iter().filter(|m| m.kind == kind && m.deleted).map(|m| (m.key.clone(), m.at)).collect()
}

fn merge_bookmarks(data: &mut VaultData, incoming: &[Bookmark], now_ms: u64, report: &mut SyncReport) {
    let gone = deletions(data, MarkKind::Bookmark);
    let deleted = |b: &Bookmark| gone.get(&b.id).is_some_and(|&at| at >= b.updated_ms);

    let before = data.bookmarks.len();
    data.bookmarks.retain(|b| !deleted(b));
    report.bookmarks_removed = before - data.bookmarks.len();

    let mut by_id: HashMap<String, usize> = data.bookmarks.iter().enumerate().map(|(i, b)| (b.id.clone(), i)).collect();
    let mut by_url: HashMap<String, usize> = data.bookmarks.iter().enumerate().map(|(i, b)| (b.url.clone(), i)).collect();
    for theirs in incoming.iter().filter_map(|b| clean_bookmark(b, now_ms)) {
        if deleted(&theirs) {
            continue;
        }
        match by_id.get(&theirs.id).or_else(|| by_url.get(&theirs.url)).copied() {
            Some(i) => {
                // Both sides order the pair the same way, so they converge.
                if (theirs.updated_ms, &theirs.id) > (data.bookmarks[i].updated_ms, &data.bookmarks[i].id) {
                    let ours = &data.bookmarks[i];
                    if (&ours.title, &ours.url, &ours.folder) != (&theirs.title, &theirs.url, &theirs.folder) {
                        report.bookmarks_updated += 1;
                    }
                    by_id.insert(theirs.id.clone(), i);
                    by_url.insert(theirs.url.clone(), i);
                    data.bookmarks[i] = theirs;
                }
            }
            None if data.bookmarks.len() < library::MAX_BOOKMARKS => {
                by_id.insert(theirs.id.clone(), data.bookmarks.len());
                by_url.insert(theirs.url.clone(), data.bookmarks.len());
                data.bookmarks.push(theirs);
                report.bookmarks_added += 1;
            }
            None => {}
        }
    }
}

fn merge_logins(data: &mut VaultData, incoming: &[Credential], now_ms: u64, report: &mut SyncReport) {
    let gone = deletions(data, MarkKind::Password);
    let deleted = |c: &Credential| gone.get(&c.id).is_some_and(|&at| at >= c.updated_at);

    let before = data.passwords.len();
    data.passwords.retain(|c| !deleted(c));
    report.passwords_removed = before - data.passwords.len();

    let mut by_id: HashMap<String, usize> = data.passwords.iter().enumerate().map(|(i, c)| (c.id.clone(), i)).collect();
    for theirs in incoming.iter().filter_map(|c| clean_login(c, now_ms)) {
        if deleted(&theirs) {
            continue;
        }
        // Entries made separately are only the same one if nothing would be lost.
        let at = by_id.get(&theirs.id).copied().or_else(|| {
            data.passwords.iter().position(|c| {
                (&c.origin, &c.username, &c.password) == (&theirs.origin, &theirs.username, &theirs.password)
                    && (c.totp_secret == theirs.totp_secret && c.notes == theirs.notes)
            })
        });
        match at {
            Some(i) => {
                if (theirs.updated_at, &theirs.id) > (data.passwords[i].updated_at, &data.passwords[i].id) {
                    let ours = &data.passwords[i];
                    if ours.id == theirs.id && *ours != theirs {
                        report.passwords_updated += 1;
                    }
                    by_id.insert(theirs.id.clone(), i);
                    data.passwords[i] = theirs;
                }
            }
            None if data.passwords.len() < passwords::MAX_CREDENTIALS => {
                by_id.insert(theirs.id.clone(), data.passwords.len());
                data.passwords.push(theirs);
                report.passwords_added += 1;
            }
            None => {}
        }
    }
}

fn merge_folders(data: &mut VaultData, incoming: &[String], report: &mut SyncReport) {
    let gone = deletions(data, MarkKind::Folder);
    let before = data.folders.clone();
    let wanted: Vec<String> = incoming
        .iter()
        .filter_map(|f| library::folder_name(f).ok())
        .chain(data.bookmarks.iter().map(|b| b.folder.clone()).filter(|f| !f.is_empty()))
        .collect();
    for name in wanted {
        if data.folders.len() < library::MAX_FOLDERS && !data.folders.iter().any(|f| fold(f) == fold(&name)) {
            data.folders.push(name);
        }
    }
    data.folders.retain(|f| !gone.contains_key(&fold(f)));
    // A bookmark never points at a folder that is not there.
    let folders = data.folders.clone();
    for b in data.bookmarks.iter_mut().filter(|b| !b.folder.is_empty()) {
        b.folder = folders.iter().find(|f| fold(f) == fold(&b.folder)).cloned().unwrap_or_default();
    }
    report.folders_changed = data.folders != before;
}

/// Bring `incoming` into the vault. The caller saves it.
pub fn merge(data: &mut VaultData, incoming: Snapshot, now_ms: u64) -> SyncReport {
    let mut report = SyncReport::default();
    merge_marks(data, &incoming.marks, now_ms);
    merge_bookmarks(data, &incoming.bookmarks, now_ms, &mut report);
    merge_logins(data, &incoming.passwords, now_ms, &mut report);
    merge_folders(data, &incoming.folders, &mut report);

    let removed = deletions(data, MarkKind::ShieldException);
    let before = data.shield_exceptions.clone();
    for site in &incoming.shield_exceptions {
        let valid = site_of(&format!("https://{site}/")).as_deref() == Some(site.as_str());
        if valid && !data.shield_exceptions.contains(site) {
            data.shield_exceptions.push(site.clone());
        }
    }
    data.shield_exceptions.retain(|s| !removed.contains_key(s));
    report.exceptions_changed = data.shield_exceptions != before;

    let settings_at = incoming.settings_updated_ms.min(now_ms);
    if let Some(theirs) = incoming.settings.filter(|_| settings_at > data.settings_updated_ms) {
        let merged = Settings {
            auto_update: data.settings.auto_update,
            update_download: data.settings.update_download,
            update_metered: data.settings.update_metered,
            dpi_optimize: data.settings.dpi_optimize,
            extensions_enabled: data.settings.extensions_enabled,
            sleep_after_minutes: theirs.sleep_after_minutes.clamp(1, 1440),
            ..theirs
        };
        report.settings_changed = merged != data.settings;
        data.settings = merged;
        data.settings_updated_ms = settings_at;
    }
    report.tabs = incoming
        .tabs
        .into_iter()
        .filter(|t| t.url.starts_with("https://") || t.url.starts_with("http://"))
        .filter(|t| !data.session.iter().any(|s| s.url == t.url))
        .take(browser_move::MAX_TABS)
        .collect();
    let theme_at = incoming.theme_updated_ms.min(now_ms);
    if let Some(Ok(theme)) = incoming.theme.filter(|_| theme_at > data.theme_updated_ms).map(Theme::validated) {
        report.theme_changed = theme != data.theme;
        data.theme = theme;
        data.theme_updated_ms = theme_at;
    }
    report
}

fn encode(snapshot: &Snapshot) -> Result<Zeroizing<Vec<u8>>> {
    Ok(Zeroizing::new(serde_json::to_vec(snapshot)?))
}

fn decode(bytes: &[u8]) -> Result<Snapshot> {
    let snapshot: Snapshot = serde_json::from_slice(bytes).map_err(|_| Error::Corrupted("unreadable sync data"))?;
    if snapshot.format != FORMAT {
        return Err(Error::UnsupportedVersion(snapshot.format));
    }
    Ok(snapshot)
}

// ───────────────────────────── one-time codes ─────────────────────────────

/// A fresh 100-bit code, grouped for reading aloud: `XXXXX-XXXXX-XXXXX-XXXXX`.
pub fn new_code() -> Result<Zeroizing<String>> {
    let bytes = Zeroizing::new(random_bytes::<CODE_LEN>()?);
    let mut out = Zeroizing::new(String::with_capacity(CODE_LEN + 3));
    for (i, b) in bytes.iter().enumerate() {
        if i > 0 && i % 5 == 0 {
            out.push('-');
        }
        out.push(ALPHABET[(b & 31) as usize] as char);
    }
    Ok(out)
}

/// The code as typed (any case, spacing; `O`→`0`, `I`/`L`→`1`) in canonical form.
pub fn normalize_code(typed: &str) -> Result<Zeroizing<String>> {
    const BAD: Error = Error::InvalidInput("the sync code has 20 letters and digits");
    let mut out = Zeroizing::new(String::with_capacity(CODE_LEN));
    for c in typed.chars().filter(|c| !c.is_whitespace() && *c != '-') {
        let c = match c.to_ascii_uppercase() {
            'O' => '0',
            'I' | 'L' => '1',
            c => c,
        };
        if !c.is_ascii() || !ALPHABET.contains(&(c as u8)) || out.len() == CODE_LEN {
            return Err(BAD);
        }
        out.push(c);
    }
    if out.len() != CODE_LEN {
        return Err(BAD);
    }
    Ok(out)
}

// ───────────────────────────── file packages ─────────────────────────────

/// `"KZSYNC01" || sealed(JSON)` with the key derived from `code`.
pub fn write_package(snapshot: &Snapshot, code: &str) -> Result<Vec<u8>> {
    let code = normalize_code(code)?;
    let mut out = PACKAGE_MAGIC.to_vec();
    out.extend(crypto::seal(code.as_bytes(), &encode(snapshot)?)?);
    Ok(out)
}

pub fn read_package(bytes: &[u8], code: &str) -> Result<Snapshot> {
    let sealed = bytes.strip_prefix(PACKAGE_MAGIC.as_slice()).ok_or(Error::Corrupted("not a KUZGUN sync package"))?;
    let code = normalize_code(code)?;
    decode(&crypto::open(code.as_bytes(), sealed)?)
}

// ───────────────────────────── direct connection ─────────────────────────────

/// The address other devices on this network can reach this one at. Connecting a UDP socket only
/// picks a route; nothing is sent. Loopback when there is no network.
pub fn lan_address() -> IpAddr {
    let route = || -> std::io::Result<IpAddr> {
        let socket = std::net::UdpSocket::bind("0.0.0.0:0")?;
        socket.connect("192.0.2.1:9")?;
        Ok(socket.local_addr()?.ip())
    };
    route().ok().filter(|ip| is_local_address(*ip)).unwrap_or(IpAddr::V4(std::net::Ipv4Addr::LOCALHOST))
}

/// Only addresses of this device or this network may be paired with.
pub fn is_local_address(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, ..] = v4.octets();
            v4.is_loopback() || v4.is_private() || v4.is_link_local() || (a == 100 && (64..128).contains(&b))
        }
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => is_local_address(IpAddr::V4(v4)),
            None => v6.is_loopback() || (v6.segments()[0] & 0xfe00) == 0xfc00 || (v6.segments()[0] & 0xffc0) == 0xfe80,
        },
    }
}

/// What the QR code and "copy link" carry.
pub fn pairing_link(address: SocketAddr, code: &str) -> String {
    link(LINK_SCHEME, address, code)
}

pub(crate) fn link(scheme: &str, address: SocketAddr, code: &str) -> String {
    format!("{scheme}{address}#{code}")
}

/// A pairing link, or an `ip:port` plus a separately typed code.
pub fn parse_target(target: &str, code: &str) -> Result<(SocketAddr, Zeroizing<String>)> {
    parse_link(LINK_SCHEME, target, code)
}

pub(crate) fn parse_link(scheme: &str, target: &str, code: &str) -> Result<(SocketAddr, Zeroizing<String>)> {
    let target = target.trim();
    let (address, code) = match target.strip_prefix(scheme) {
        Some(rest) => rest.split_once('#').ok_or(Error::InvalidInput("incomplete pairing link"))?,
        None => (target, code),
    };
    let address: SocketAddr = address.parse().map_err(|_| Error::InvalidInput("expected an address like 192.168.1.5:5000"))?;
    if !is_local_address(address.ip()) {
        return Err(Error::InvalidInput("only devices on your own network can be paired"));
    }
    Ok((address, normalize_code(code)?))
}

/// Keys for one connection. They need the one-time code and both halves of the
/// hybrid exchange: X25519 (classical) and ML-KEM-768 (quantum resistant), so
/// recorded traffic stays closed unless both are broken. The hash of everything
/// said in the open binds the keys to this very conversation.
fn session_keys(context: &str, code: &str, x25519: &[u8; 32], kem: &[u8], hello: &[u8], reply: &[u8]) -> Result<(SecureKey, SecureKey)> {
    let code = normalize_code(code)?;
    let mut input = Zeroizing::new(Vec::with_capacity(CODE_LEN + 96));
    input.extend_from_slice(code.as_bytes());
    input.extend_from_slice(x25519);
    input.extend_from_slice(kem);
    let mut transcript = blake3::Hasher::new();
    transcript.update(hello).update(reply);
    input.extend_from_slice(transcript.finalize().as_bytes());
    let key = |direction: &str| {
        let bytes = Zeroizing::new(blake3::derive_key(&format!("{context} {direction}"), &input));
        SecureKey::from_slice(bytes.as_slice())
    };
    Ok((key("client to host")?, key("host to client")?))
}

pub(crate) fn send(stream: &mut impl Write, key: &SecureKey, label: &[u8], plain: &[u8]) -> Result<()> {
    let sealed = crypto::encrypt(key, plain, label)?;
    stream.write_all(&(sealed.len() as u32).to_be_bytes())?;
    stream.write_all(&sealed)?;
    Ok(stream.flush()?)
}

pub(crate) fn receive(stream: &mut impl Read, key: &SecureKey, label: &[u8], limit: usize) -> Result<Zeroizing<Vec<u8>>> {
    let mut length = [0u8; 4];
    stream.read_exact(&mut length)?;
    let length = u32::from_be_bytes(length) as usize;
    if length > limit {
        return Err(Error::Corrupted("sync message too large"));
    }
    let mut sealed = vec![0u8; length];
    stream.read_exact(&mut sealed)?;
    crypto::decrypt(key, &sealed, label)
}

const BAD_EXCHANGE: Error = Error::Corrupted("the key exchange did not match");

/// What tells one protocol's connections from another's: the first bytes on the
/// wire and the context its keys are derived in.
pub(crate) struct Wire {
    pub magic: &'static [u8; 4],
    pub context: &'static str,
}

const SYNC: Wire = Wire { magic: WIRE_MAGIC, context: "KUZGUN sync v2" };

/// Client side of the exchange: `(to the host, from the host)`, once the host has
/// shown it knows the code.
pub(crate) fn greet<S: Read + Write>(stream: &mut S, wire: &Wire, code: &str) -> Result<(SecureKey, SecureKey)> {
    let secret = StaticSecret::from(random_bytes::<32>()?);
    let kem = DecapsulationKey768::from_seed(random_bytes::<64>()?.into());
    // nonce || X25519 public key || ML-KEM public key
    let mut hello = random_bytes::<32>()?.to_vec();
    hello.extend_from_slice(PublicKey::from(&secret).as_bytes());
    hello.extend_from_slice(&kem.encapsulation_key().to_bytes());
    stream.write_all(wire.magic)?;
    stream.write_all(&hello)?;
    stream.flush()?;
    // nonce || X25519 public key || ML-KEM ciphertext
    let mut reply = vec![0u8; 64 + KEM_CT_BYTES];
    stream.read_exact(&mut reply)?;
    let theirs: [u8; 32] = reply[32..64].try_into().map_err(|_| BAD_EXCHANGE)?;
    let shared = secret.diffie_hellman(&PublicKey::from(theirs));
    let sealed = Zeroizing::new(kem.decapsulate_slice(&reply[64..]).map_err(|_| BAD_EXCHANGE)?);
    let (up, down) = session_keys(wire.context, code, shared.as_bytes(), sealed.as_slice(), &hello, &reply)?;
    send(stream, &up, b"hello", b"KUZGUN")?;
    receive(stream, &down, b"ready", MAX_HELLO)?;
    Ok((up, down))
}

/// Host side. [`Error::Decrypt`] means a wrong code.
pub(crate) fn welcome<S: Read + Write>(stream: &mut S, wire: &Wire, code: &str) -> Result<(SecureKey, SecureKey)> {
    let mut magic = [0u8; 4];
    stream.read_exact(&mut magic)?;
    if &magic != wire.magic {
        return Err(Error::Corrupted("not the expected KUZGUN client"));
    }
    let mut hello = vec![0u8; 64 + KEM_KEY_BYTES];
    stream.read_exact(&mut hello)?;
    let theirs: [u8; 32] = hello[32..64].try_into().map_err(|_| BAD_EXCHANGE)?;
    let key = EncapsulationKey768::new_from_slice(&hello[64..]).map_err(|_| BAD_EXCHANGE)?;
    let (ciphertext, kem) = key.encapsulate();
    let kem = Zeroizing::new(kem);
    let secret = StaticSecret::from(random_bytes::<32>()?);
    let mut reply = random_bytes::<32>()?.to_vec();
    reply.extend_from_slice(PublicKey::from(&secret).as_bytes());
    reply.extend_from_slice(&ciphertext);
    stream.write_all(&reply)?;
    stream.flush()?;
    let shared = secret.diffie_hellman(&PublicKey::from(theirs));
    let (up, down) = session_keys(wire.context, code, shared.as_bytes(), kem.as_slice(), &hello, &reply)?;
    receive(stream, &up, b"hello", MAX_HELLO)?;
    send(stream, &down, b"ready", b"KUZGUN")?;
    Ok((up, down))
}

/// Client side: prove the code, send `mine`, receive the host's vault.
pub fn request<S: Read + Write>(stream: &mut S, code: &str, mine: &Snapshot) -> Result<Snapshot> {
    let (up, down) = greet(stream, &SYNC, code)?;
    send(stream, &up, b"snapshot", &encode(mine)?)?;
    decode(&receive(stream, &down, b"snapshot", MAX_MESSAGE)?)
}

/// Host side. `apply` runs only for a peer that proved the code; it merges and
/// returns the vault to send back. [`Error::Decrypt`] means a wrong code.
pub fn serve<S: Read + Write>(
    stream: &mut S,
    code: &str,
    apply: impl FnOnce(Snapshot) -> Result<(Snapshot, SyncReport)>,
) -> Result<SyncReport> {
    let (up, down) = welcome(stream, &SYNC, code)?;
    let incoming = decode(&receive(stream, &up, b"snapshot", MAX_MESSAGE)?)?;
    let (reply, report) = apply(incoming)?;
    send(stream, &down, b"snapshot", &encode(&reply)?)?;
    Ok(report)
}

#[cfg(test)]
mod tests;
