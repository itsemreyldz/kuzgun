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
    format!("{LINK_SCHEME}{address}#{code}")
}

/// A pairing link, or an `ip:port` plus a separately typed code.
pub fn parse_target(target: &str, code: &str) -> Result<(SocketAddr, Zeroizing<String>)> {
    let target = target.trim();
    let (address, code) = match target.strip_prefix(LINK_SCHEME) {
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
fn session_keys(code: &str, x25519: &[u8; 32], kem: &[u8], hello: &[u8], reply: &[u8]) -> Result<(SecureKey, SecureKey)> {
    let code = normalize_code(code)?;
    let mut input = Zeroizing::new(Vec::with_capacity(CODE_LEN + 96));
    input.extend_from_slice(code.as_bytes());
    input.extend_from_slice(x25519);
    input.extend_from_slice(kem);
    let mut transcript = blake3::Hasher::new();
    transcript.update(hello).update(reply);
    input.extend_from_slice(transcript.finalize().as_bytes());
    let key = |context: &str| {
        let bytes = Zeroizing::new(blake3::derive_key(context, &input));
        SecureKey::from_slice(bytes.as_slice())
    };
    Ok((key("KUZGUN sync v2 client to host")?, key("KUZGUN sync v2 host to client")?))
}

fn send(stream: &mut impl Write, key: &SecureKey, label: &[u8], plain: &[u8]) -> Result<()> {
    let sealed = crypto::encrypt(key, plain, label)?;
    stream.write_all(&(sealed.len() as u32).to_be_bytes())?;
    stream.write_all(&sealed)?;
    Ok(stream.flush()?)
}

fn receive(stream: &mut impl Read, key: &SecureKey, label: &[u8], limit: usize) -> Result<Zeroizing<Vec<u8>>> {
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

/// Client side: prove the code, send `mine`, receive the host's vault.
pub fn request<S: Read + Write>(stream: &mut S, code: &str, mine: &Snapshot) -> Result<Snapshot> {
    let secret = StaticSecret::from(random_bytes::<32>()?);
    let kem = DecapsulationKey768::from_seed(random_bytes::<64>()?.into());
    // nonce || X25519 public key || ML-KEM public key
    let mut hello = random_bytes::<32>()?.to_vec();
    hello.extend_from_slice(PublicKey::from(&secret).as_bytes());
    hello.extend_from_slice(&kem.encapsulation_key().to_bytes());
    stream.write_all(WIRE_MAGIC)?;
    stream.write_all(&hello)?;
    stream.flush()?;
    // nonce || X25519 public key || ML-KEM ciphertext
    let mut reply = vec![0u8; 64 + KEM_CT_BYTES];
    stream.read_exact(&mut reply)?;
    let theirs: [u8; 32] = reply[32..64].try_into().map_err(|_| BAD_EXCHANGE)?;
    let shared = secret.diffie_hellman(&PublicKey::from(theirs));
    let sealed = Zeroizing::new(kem.decapsulate_slice(&reply[64..]).map_err(|_| BAD_EXCHANGE)?);
    let (up, down) = session_keys(code, shared.as_bytes(), sealed.as_slice(), &hello, &reply)?;
    send(stream, &up, b"hello", b"KUZGUN")?;
    receive(stream, &down, b"ready", MAX_HELLO)?;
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
    let mut magic = [0u8; 4];
    stream.read_exact(&mut magic)?;
    if &magic != WIRE_MAGIC {
        return Err(Error::Corrupted("not a KUZGUN sync client"));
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
    let (up, down) = session_keys(code, shared.as_bytes(), kem.as_slice(), &hello, &reply)?;
    receive(stream, &up, b"hello", MAX_HELLO)?;
    send(stream, &down, b"ready", b"KUZGUN")?;
    let incoming = decode(&receive(stream, &up, b"snapshot", MAX_MESSAGE)?)?;
    let (reply, report) = apply(incoming)?;
    send(stream, &down, b"snapshot", &encode(&reply)?)?;
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::{add_bookmark, apply_settings, create_folder, remove_bookmark, remove_folder, set_site_shield, update_bookmark};
    use crate::migrator::{Theme, VaultData};
    use crate::passwords::{self, CredentialInput};
    use std::net::{TcpListener, TcpStream};

    fn login(title: &str, url: &str, user: &str, pass: &str) -> CredentialInput {
        CredentialInput { title: title.into(), url: url.into(), username: user.into(), password: pass.into(), ..Default::default() }
    }

    #[test]
    fn open_pages_travel_and_only_the_new_ones_are_offered() {
        let page = |url: &str| crate::migrator::SessionTab { url: url.into(), title: "t".into(), pinned: false, tag: None, space: String::new(), container: String::new() };
        let mut here = VaultData { session: vec![page("https://ortak.example/")], ..Default::default() };
        let there = VaultData { session: vec![page("https://ortak.example/"), page("https://yeni.example/"), page("chrome://x")], ..Default::default() };
        let report = push(&there, &mut here);
        assert_eq!(report.tabs.iter().map(|t| t.url.as_str()).collect::<Vec<_>>(), ["https://yeni.example/"]);
        assert_eq!(here.session.len(), 1, "the interface opens them; the merge does not");
        assert!(snapshot(&there, 5, 1_000).tabs.is_empty(), "a changes-only package carries no pages");
    }

    #[test]
    fn the_hybrid_sizes_are_the_ones_on_the_wire() {
        let kem = DecapsulationKey768::from_seed([7u8; 64].into());
        let public = kem.encapsulation_key().to_bytes();
        assert_eq!(public.len(), KEM_KEY_BYTES);
        let (ciphertext, secret) = kem.encapsulation_key().encapsulate();
        assert_eq!(ciphertext.len(), KEM_CT_BYTES);
        assert_eq!(kem.decapsulate_slice(&ciphertext).unwrap(), secret);
    }

    /// Send everything `from` has into `to`.
    fn push(from: &VaultData, to: &mut VaultData) -> SyncReport {
        merge(to, snapshot(from, 0, 1_000), 1_000)
    }

    fn titles(d: &VaultData) -> Vec<String> {
        let mut t: Vec<String> = d.bookmarks.iter().map(|b| b.title.clone()).collect();
        t.sort();
        t
    }

    #[test]
    fn two_vaults_exchange_what_the_other_is_missing() {
        let (mut a, mut b) = (VaultData::default(), VaultData::default());
        add_bookmark(&mut a, "A", "https://a.example/", "İş", 10).unwrap();
        passwords::add(&mut a, login("Posta", "https://mail.example/", "ada", "p1"), 11).unwrap();
        add_bookmark(&mut b, "B", "https://b.example/", "", 12).unwrap();
        set_site_shield(&mut b, "https://b.example/", false, 13).unwrap();

        let report = push(&a, &mut b);
        assert_eq!((report.bookmarks_added, report.passwords_added), (1, 1));
        push(&b, &mut a);
        for d in [&a, &b] {
            assert_eq!(titles(d), ["A", "B"]);
            assert_eq!(d.folders, ["İş"]);
            assert_eq!(d.passwords[0].password, "p1");
            assert_eq!(d.shield_exceptions, ["b.example"]);
        }
        assert!(!push(&a, &mut b).changed(), "a second round changes nothing");
    }

    #[test]
    fn the_newer_edit_wins_on_both_sides() {
        let (mut a, mut b) = (VaultData::default(), VaultData::default());
        let id = add_bookmark(&mut a, "Eski", "https://a.example/", "", 10).unwrap();
        let pw = passwords::add(&mut a, login("P", "https://a.example/", "ada", "old"), 10).unwrap();
        push(&a, &mut b);
        update_bookmark(&mut a, &id, "A tarafı", "https://a.example/", "", 20).unwrap();
        update_bookmark(&mut b, &id, "B tarafı", "https://a.example/", "", 30).unwrap();
        passwords::update(&mut a, &pw, login("P", "https://a.example/", "ada", "newest"), 40).unwrap();
        passwords::update(&mut b, &pw, login("P", "https://a.example/", "ada", "middle"), 25).unwrap();
        push(&a, &mut b);
        push(&b, &mut a);
        for d in [&a, &b] {
            assert_eq!(titles(d), ["B tarafı"]);
            assert_eq!(d.passwords.len(), 1);
            assert_eq!(d.passwords[0].password, "newest");
        }
    }

    #[test]
    fn the_same_page_saved_on_both_devices_stays_one_bookmark() {
        let (mut a, mut b) = (VaultData::default(), VaultData::default());
        add_bookmark(&mut a, "Haber", "https://news.example/", "", 10).unwrap();
        add_bookmark(&mut b, "Haberler", "https://news.example/", "", 20).unwrap();
        push(&a, &mut b);
        push(&b, &mut a);
        assert_eq!(a.bookmarks, b.bookmarks);
        assert_eq!(titles(&a), ["Haberler"]);
    }

    #[test]
    fn identical_logins_are_not_duplicated_but_different_ones_are_kept() {
        let (mut a, mut b) = (VaultData::default(), VaultData::default());
        passwords::add(&mut a, login("X", "https://x.example/", "ada", "same"), 10).unwrap();
        passwords::add(&mut b, login("X", "https://x.example/", "ada", "same"), 20).unwrap();
        passwords::add(&mut b, login("X", "https://x.example/", "ada", "other"), 20).unwrap();
        push(&a, &mut b);
        push(&b, &mut a);
        assert_eq!((a.passwords.len(), b.passwords.len()), (2, 2), "no password is ever thrown away silently");
    }

    #[test]
    fn deletions_travel_and_later_changes_survive_them() {
        let (mut a, mut b) = (VaultData::default(), VaultData::default());
        let gone = add_bookmark(&mut a, "Gone", "https://gone.example/", "Eski", 10).unwrap();
        let kept = add_bookmark(&mut a, "Kept", "https://kept.example/", "", 10).unwrap();
        let pw = passwords::add(&mut a, login("P", "", "u", "p"), 10).unwrap();
        set_site_shield(&mut a, "https://a.example/", false, 10).unwrap();
        push(&a, &mut b);

        remove_bookmark(&mut a, &gone, 20);
        remove_bookmark(&mut a, &kept, 20);
        remove_folder(&mut a, "Eski", 20);
        passwords::remove(&mut a, &pw, 20);
        set_site_shield(&mut a, "https://a.example/", true, 20).unwrap();
        update_bookmark(&mut b, &kept, "Kept again", "https://kept.example/", "", 30).unwrap();

        let report = push(&a, &mut b);
        assert_eq!((report.bookmarks_removed, report.passwords_removed), (1, 1));
        push(&b, &mut a);
        for d in [&a, &b] {
            assert_eq!(titles(d), ["Kept again"]);
            assert!(d.passwords.is_empty() && d.folders.is_empty() && d.shield_exceptions.is_empty());
        }
        // A folder made again after the deletion is a new folder, not a ghost.
        create_folder(&mut b, "Eski", 40).unwrap();
        push(&b, &mut a);
        assert_eq!(a.folders, ["Eski"]);
    }

    #[test]
    fn settings_and_theme_follow_the_newer_change_but_device_switches_stay() {
        let (mut a, mut b) = (VaultData::default(), VaultData::default());
        let mut s = a.settings.clone();
        (s.cookie_banners, s.auto_update, s.dpi_optimize, s.extensions_enabled) = (false, false, true, true);
        apply_settings(&mut a, s, 50);
        crate::library::apply_theme(&mut a, Theme { accent: "#38BDF8".into(), ..Theme::default() }, 50);
        let report = push(&a, &mut b);
        assert!(report.settings_changed && report.theme_changed);
        assert!(!b.settings.cookie_banners);
        assert!(b.settings.auto_update && !b.settings.dpi_optimize && !b.settings.extensions_enabled);
        assert_eq!(b.theme.accent, "#38BDF8");
        assert!(!push(&VaultData::default(), &mut b).settings_changed, "factory settings never win");
        assert!(!b.settings.cookie_banners);
    }

    #[test]
    fn history_session_and_identity_are_not_sent() {
        let mut a = VaultData::default();
        crate::library::record_visit(&mut a, "https://secret-history.example/", "HIST", 5);
        a.hardware_seed = 424242;
        let json = serde_json::to_string(&snapshot(&a, 0, 10)).unwrap();
        assert!(!json.contains("secret-history") && !json.contains("424242"), "{json}");
    }

    #[test]
    fn a_changes_only_snapshot_carries_just_the_recent_part() {
        let mut a = VaultData::default();
        add_bookmark(&mut a, "Old", "https://old.example/", "", 10).unwrap();
        let gone = add_bookmark(&mut a, "Del", "https://del.example/", "", 10).unwrap();
        let mut b = VaultData::default();
        push(&a, &mut b);
        add_bookmark(&mut a, "New", "https://new.example/", "Yeni", 30).unwrap();
        remove_bookmark(&mut a, &gone, 35);
        let delta = snapshot(&a, 20, 40);
        assert_eq!(delta.bookmarks.len(), 1);
        assert!(delta.settings.is_none() && delta.theme.is_none());
        merge(&mut b, delta, 40);
        assert_eq!(titles(&b), ["New", "Old"]);
        assert_eq!(b.folders, ["Yeni"]);
    }

    #[test]
    fn hostile_input_is_filtered_and_future_times_are_clamped() {
        let mut bad = snapshot(&VaultData::default(), 0, 1);
        bad.bookmarks.push(crate::migrator::Bookmark {
            id: "x".into(),
            title: "js".into(),
            url: "javascript:alert(1)".into(),
            created_ms: 1,
            folder: String::new(),
            updated_ms: u64::MAX,
            note: String::new(),
            cover: String::new(),
        });
        bad.bookmarks.push(crate::migrator::Bookmark {
            id: "y".into(),
            title: "ok".into(),
            url: "https://ok.example/".into(),
            created_ms: 1,
            folder: "a\nb".into(),
            updated_ms: u64::MAX,
            note: String::new(),
            cover: String::new(),
        });
        bad.shield_exceptions = vec!["not a domain".into(), "https://x/".into(), "fine.example".into()];
        bad.theme = Some(Theme { accent: "red;}".into(), ..Theme::default() });
        bad.theme_updated_ms = 5;
        let mut d = VaultData::default();
        merge(&mut d, bad, 1_000);
        assert_eq!(titles(&d), ["ok"]);
        assert_eq!((d.bookmarks[0].updated_ms, d.bookmarks[0].folder.as_str()), (1_000, ""));
        assert_eq!(d.shield_exceptions, ["fine.example"]);
        assert_eq!(d.theme, Theme::default());
    }

    #[test]
    fn codes_are_long_random_and_forgiving_to_type() {
        let a = new_code().unwrap();
        assert_eq!(a.len(), 23);
        assert_ne!(*a, *new_code().unwrap());
        assert_eq!(*normalize_code(&a.to_lowercase().replace('-', " ")).unwrap(), *normalize_code(&a).unwrap());
        assert_eq!(*normalize_code("oooo0-iiii1-llll1-00000").unwrap(), "00000111111111100000");
        for bad in ["", "ABCDE", "UUUUU-UUUUU-UUUUU-UUUUU", &"A".repeat(21)] {
            assert!(normalize_code(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn packages_open_only_with_their_code() {
        let mut a = VaultData::default();
        passwords::add(&mut a, login("T", "", "u", "HUNTER-PASS"), 1).unwrap();
        let code = new_code().unwrap();
        let bytes = write_package(&snapshot(&a, 0, 2), &code).unwrap();
        assert!(!String::from_utf8_lossy(&bytes).contains("HUNTER"));
        assert_eq!(read_package(&bytes, &code.to_lowercase()).unwrap().passwords.len(), 1);
        assert!(matches!(read_package(&bytes, &new_code().unwrap()), Err(Error::Decrypt)));
        assert!(matches!(read_package(b"PK\x03\x04 not ours", &code), Err(Error::Corrupted(_))));
        let mut flipped = bytes.clone();
        let middle = flipped.len() / 2;
        flipped[middle] ^= 1;
        assert!(read_package(&flipped, &code).is_err());
    }

    #[test]
    fn pairing_links_only_point_at_the_local_network() {
        let code = new_code().unwrap();
        let link = pairing_link("192.168.1.20:5123".parse().unwrap(), &code);
        let (addr, parsed) = parse_target(&link, "").unwrap();
        assert_eq!((addr.to_string().as_str(), parsed.len()), ("192.168.1.20:5123", 20));
        assert!(parse_target(" 10.0.0.2:80 ", &code).is_ok());
        for ok in ["127.0.0.1:1", "172.31.0.9:2", "169.254.3.3:3", "100.101.1.1:4", "[::1]:5", "[fe80::1]:6", "[fd00::2]:7"] {
            assert!(parse_target(ok, &code).is_ok(), "{ok}");
        }
        for bad in ["8.8.8.8:53", "172.32.0.1:2", "100.128.0.1:4", "[2001:db8::1]:5", "example.org:80", "192.168.1.1", ""] {
            assert!(parse_target(bad, &code).is_err(), "{bad}");
        }
        assert!(parse_target("192.168.1.2:9", "").is_err(), "an address alone is not enough");
    }

    /// Run a real exchange over loopback; returns both vaults and both results.
    fn exchange(
        mut host: VaultData,
        client: &mut VaultData,
        host_code: &str,
        client_code: &str,
    ) -> (VaultData, Result<SyncReport>, Result<SyncReport>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let code = host_code.to_string();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let result = serve(&mut stream, &code, |incoming| {
                let report = merge(&mut host, incoming, 1_000);
                Ok((snapshot(&host, 0, 1_000), report))
            });
            (host, result)
        });
        let mut stream = TcpStream::connect(addr).unwrap();
        let mine = request(&mut stream, client_code, &snapshot(client, 0, 1_000)).map(|theirs| merge(client, theirs, 1_000));
        drop(stream);
        let (host, theirs) = server.join().unwrap();
        (host, theirs, mine)
    }

    #[test]
    fn a_network_session_leaves_both_sides_equal() {
        let (mut host, mut client) = (VaultData::default(), VaultData::default());
        add_bookmark(&mut host, "H", "https://h.example/", "", 10).unwrap();
        add_bookmark(&mut client, "C", "https://c.example/", "", 10).unwrap();
        let code = new_code().unwrap();
        let (host, theirs, mine) = exchange(host, &mut client, &code, &code);
        assert_eq!(theirs.unwrap().bookmarks_added, 1);
        assert_eq!(mine.unwrap().bookmarks_added, 1);
        assert_eq!(titles(&host), titles(&client));
    }

    #[test]
    fn a_wrong_code_gets_nothing_from_either_side() {
        let mut host = VaultData::default();
        passwords::add(&mut host, login("T", "", "u", "p"), 1).unwrap();
        let mut client = VaultData::default();
        add_bookmark(&mut client, "C", "https://c.example/", "", 10).unwrap();
        let (host, theirs, mine) = exchange(host, &mut client, &new_code().unwrap(), &new_code().unwrap());
        assert!(matches!(theirs, Err(Error::Decrypt)));
        assert!(mine.is_err());
        assert!(host.bookmarks.is_empty() && client.passwords.is_empty());
    }

    #[test]
    fn strangers_cannot_make_the_host_allocate_or_answer_with_data() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            serve(&mut stream, &new_code().unwrap(), |_| panic!("never reached"))
        });
        let mut stream = TcpStream::connect(addr).unwrap();
        use std::io::{Read, Write};
        // A well-formed hello from someone without the code, then a huge message.
        let kem = DecapsulationKey768::from_seed([9u8; 64].into());
        stream.write_all(WIRE_MAGIC).unwrap();
        stream.write_all(&[7u8; 64]).unwrap();
        stream.write_all(&kem.encapsulation_key().to_bytes()).unwrap();
        let mut reply = [0u8; 64 + KEM_CT_BYTES];
        stream.read_exact(&mut reply).unwrap();
        stream.write_all(&u32::MAX.to_be_bytes()).unwrap();
        assert!(matches!(server.join().unwrap(), Err(Error::Corrupted(_))));
    }
}
