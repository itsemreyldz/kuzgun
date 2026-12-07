//! The password manager inside the vault, plus a password generator and
//! one-time codes (RFC 6238).
//!
//! Entries live in [`VaultData`], so they are encrypted with everything else.
//! Listing and searching return [`CredentialMeta`], which has no secret in it;
//! callers ask for one entry by id when the user wants its secrets.

use crate::library::{self, fold, matches_query};
use crate::migrator::{MarkKind, VaultData};
use crate::{crypto, Error, Result};
use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use sha1::Sha1;
use sha2::{Sha256, Sha512};
use std::fmt;
use zeroize::{Zeroize, Zeroizing};

pub const MIN_LENGTH: usize = 8;
pub const MAX_LENGTH: usize = 128;
pub const MAX_CREDENTIALS: usize = 5_000;
const MAX_TITLE_CHARS: usize = 200;
const MAX_URL_LEN: usize = 2048;
const MAX_USERNAME_CHARS: usize = 500;
const MAX_PASSWORD_CHARS: usize = 1_000;
const MAX_NOTES_CHARS: usize = 10_000;
const MAX_TOTP_LEN: usize = 1_000;

/// One saved login. Secrets are wiped when the value is dropped.
#[derive(Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Credential {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub url: String,
    /// `scheme://host[:port]` of `url`; empty for entries without an address.
    #[serde(default)]
    pub origin: String,
    #[serde(default)]
    pub username: String,
    pub password: String,
    /// Base32 secret or `otpauth://totp/…` address.
    #[serde(default)]
    pub totp_secret: Option<String>,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub created_at: u64,
    #[serde(default)]
    pub updated_at: u64,
}

impl Drop for Credential {
    fn drop(&mut self) {
        self.username.zeroize();
        self.password.zeroize();
        self.totp_secret.zeroize();
        self.notes.zeroize();
    }
}

impl fmt::Debug for Credential {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Credential").field("id", &self.id).finish_non_exhaustive()
    }
}

/// What the user typed.
#[derive(Clone, Default, Deserialize)]
#[serde(default)]
pub struct CredentialInput {
    pub title: String,
    pub url: String,
    pub username: String,
    pub password: String,
    pub totp_secret: Option<String>,
    pub notes: String,
}

impl fmt::Debug for CredentialInput {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("CredentialInput").finish_non_exhaustive()
    }
}

/// An entry without its secrets: safe to list in the UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CredentialMeta {
    pub id: String,
    pub title: String,
    pub url: String,
    pub origin: String,
    pub username: String,
    pub has_totp: bool,
    pub has_notes: bool,
    pub created_at: u64,
    pub updated_at: u64,
}

impl From<&Credential> for CredentialMeta {
    fn from(c: &Credential) -> Self {
        Self {
            id: c.id.clone(),
            title: c.title.clone(),
            url: c.url.clone(),
            origin: c.origin.clone(),
            username: c.username.clone(),
            has_totp: c.totp_secret.is_some(),
            has_notes: !c.notes.is_empty(),
            created_at: c.created_at,
            updated_at: c.updated_at,
        }
    }
}

/// The web origin of an address, or `None` if it is not a web page.
pub fn origin_of(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return None;
    }
    Some(parsed.origin().ascii_serialization())
}

/// `(address, origin, host)` of what the user typed; all empty for no address.
fn address(raw: &str) -> Result<(String, String, String)> {
    let raw = raw.trim();
    if raw.is_empty() {
        return Ok(Default::default());
    }
    const BAD: Error = Error::InvalidInput("the address must be a web address");
    let full = if raw.contains("://") { raw.to_string() } else { format!("https://{raw}") };
    let mut url = url::Url::parse(&full).map_err(|_| BAD)?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err(BAD);
    }
    // Credentials do not belong in the address.
    let _ = url.set_username("");
    let _ = url.set_password(None);
    let host = url.host_str().unwrap_or_default().to_string();
    let origin = url.origin().ascii_serialization();
    let url = url.to_string();
    if url.len() > MAX_URL_LEN {
        return Err(Error::InvalidInput("the address is too long"));
    }
    Ok((url, origin, host))
}

/// Validate `input` and build the entry it describes.
pub(crate) fn checked(input: CredentialInput, id: String, created_at: u64, updated_at: u64) -> Result<Credential> {
    let (url, origin, host) = address(&input.url)?;
    let title = input.title.trim();
    let title = if title.is_empty() { host } else { title.to_string() };
    if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
        return Err(Error::InvalidInput("give the entry a name or an address"));
    }
    if input.username.chars().count() > MAX_USERNAME_CHARS {
        return Err(Error::InvalidInput("the user name is too long"));
    }
    if input.password.is_empty() || input.password.chars().count() > MAX_PASSWORD_CHARS {
        return Err(Error::InvalidInput("the password must be 1-1000 characters"));
    }
    if input.notes.chars().count() > MAX_NOTES_CHARS {
        return Err(Error::InvalidInput("the note is too long"));
    }
    let totp_secret = match input.totp_secret {
        Some(s) if !s.trim().is_empty() => {
            totp_code(&s, 0)?; // refuse what could never produce a code
            Some(s.trim().to_string())
        }
        _ => None,
    };
    Ok(Credential {
        id,
        title,
        url,
        origin,
        username: input.username,
        password: input.password,
        totp_secret,
        notes: input.notes,
        created_at,
        updated_at,
    })
}

fn random_id() -> Result<String> {
    Ok(crypto::random_bytes::<16>()?.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn add(data: &mut VaultData, input: CredentialInput, now_ms: u64) -> Result<String> {
    if data.passwords.len() >= MAX_CREDENTIALS {
        return Err(Error::InvalidInput("too many passwords"));
    }
    let entry = checked(input, random_id()?, now_ms, now_ms)?;
    let id = entry.id.clone();
    data.passwords.push(entry);
    Ok(id)
}

pub fn update(data: &mut VaultData, id: &str, input: CredentialInput, now_ms: u64) -> Result<()> {
    let slot = data.passwords.iter_mut().find(|c| c.id == id).ok_or(Error::InvalidInput("entry not found"))?;
    *slot = checked(input, slot.id.clone(), slot.created_at, now_ms)?;
    Ok(())
}

/// Delete an entry and remember the deletion so sync does not bring it back.
pub fn remove(data: &mut VaultData, id: &str, now_ms: u64) -> bool {
    let before = data.passwords.len();
    data.passwords.retain(|c| c.id != id);
    let removed = data.passwords.len() != before;
    if removed {
        library::mark(data, MarkKind::Password, id, now_ms, true);
    }
    removed
}

pub fn find<'a>(data: &'a VaultData, id: &str) -> Result<&'a Credential> {
    data.passwords.iter().find(|c| c.id == id).ok_or(Error::InvalidInput("entry not found"))
}

fn sorted(mut list: Vec<CredentialMeta>) -> Vec<CredentialMeta> {
    list.sort_by_cached_key(|m| (fold(&m.title), fold(&m.username)));
    list
}

/// Entries whose name, address or user name matches `query`.
pub fn list(data: &VaultData, query: &str) -> Vec<CredentialMeta> {
    sorted(
        data.passwords
            .iter()
            .filter(|c| matches_query(query, &[&c.title, &c.url, &c.username]))
            .map(CredentialMeta::from)
            .collect(),
    )
}

/// Entries saved for exactly the origin of `url`.
pub fn for_url(data: &VaultData, url: &str) -> Vec<CredentialMeta> {
    let Some(origin) = origin_of(url) else { return Vec::new() };
    sorted(data.passwords.iter().filter(|c| c.origin == origin).map(CredentialMeta::from).collect())
}

// ───────────────────────────── health check ─────────────────────────────

/// What is wrong with a saved password. Judged on the device; nothing is looked up.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HealthIssue {
    pub id: String,
    pub title: String,
    pub username: String,
    pub weak: bool,
    /// Number of other entries with the same password.
    pub reused_with: usize,
}

/// The passwords attackers try first (compared case-insensitively).
const COMMON: [&str; 24] = [
    "123456", "123456789", "12345678", "1234567890", "password", "password1", "qwerty", "qwerty123", "111111",
    "123123", "abc123", "iloveyou", "admin123", "welcome1", "letmein", "000000", "sifre123", "parola123", "123456a",
    "galatasaray", "fenerbahce", "besiktas", "1q2w3e4r", "asdfghjkl",
];

/// Short, guessable or made of too few kinds of character.
pub fn is_weak(password: &str) -> bool {
    let chars: Vec<char> = password.chars().collect();
    let kinds = [
        chars.iter().any(|c| c.is_lowercase()),
        chars.iter().any(|c| c.is_uppercase()),
        chars.iter().any(|c| c.is_ascii_digit()),
        chars.iter().any(|c| !c.is_alphanumeric()),
    ]
    .iter()
    .filter(|&&k| k)
    .count();
    let distinct = chars.iter().collect::<std::collections::HashSet<_>>().len();
    chars.len() < 10
        || distinct < 5
        || COMMON.contains(&password.to_lowercase().as_str())
        // A long passphrase is strong with one kind of character; a short one is not.
        || (chars.len() < 16 && kinds < 2)
}

/// Entries that are weak or share their password, worst first.
pub fn health(data: &VaultData) -> Vec<HealthIssue> {
    let mut count: std::collections::HashMap<&str, usize> = std::collections::HashMap::new();
    for c in &data.passwords {
        *count.entry(c.password.as_str()).or_default() += 1;
    }
    let mut issues: Vec<HealthIssue> = data
        .passwords
        .iter()
        .filter_map(|c| {
            let weak = is_weak(&c.password);
            let reused_with = count[c.password.as_str()] - 1;
            (weak || reused_with > 0).then(|| HealthIssue {
                id: c.id.clone(),
                title: c.title.clone(),
                username: c.username.clone(),
                weak,
                reused_with,
            })
        })
        .collect();
    issues.sort_by_cached_key(|i| (std::cmp::Reverse((i.reused_with > 0, i.weak, i.reused_with)), fold(&i.title)));
    issues
}

// ───────────────────────────── generator ─────────────────────────────

const LOWER: &str = "abcdefghijklmnopqrstuvwxyz";
const UPPER: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DIGITS: &str = "0123456789";
const SYMBOLS: &str = "!#$%&()*+,-./:;<=>?@[]^_{|}~";
const AMBIGUOUS: &str = "Il1|O0o";

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct GeneratorOptions {
    pub length: usize,
    pub lowercase: bool,
    pub uppercase: bool,
    pub digits: bool,
    pub symbols: bool,
    /// Leave out characters that are easy to confuse when retyping.
    pub exclude_ambiguous: bool,
}

/// Uniform index below `n` (1..=256) from the OS random generator.
fn random_below(n: usize) -> Result<usize> {
    let limit = 256 - 256 % n;
    loop {
        let [byte] = crypto::random_bytes::<1>()?;
        if (byte as usize) < limit {
            return Ok(byte as usize % n);
        }
    }
}

/// A uniformly random password containing at least one character of every
/// chosen set.
pub fn generate(options: &GeneratorOptions) -> Result<Zeroizing<String>> {
    if !(MIN_LENGTH..=MAX_LENGTH).contains(&options.length) {
        return Err(Error::InvalidInput("length must be 8-128"));
    }
    let sets: Vec<Vec<char>> = [
        (options.lowercase, LOWER),
        (options.uppercase, UPPER),
        (options.digits, DIGITS),
        (options.symbols, SYMBOLS),
    ]
    .into_iter()
    .filter(|(wanted, _)| *wanted)
    .map(|(_, set)| set.chars().filter(|c| !options.exclude_ambiguous || !AMBIGUOUS.contains(*c)).collect())
    .collect();
    if sets.is_empty() {
        return Err(Error::InvalidInput("choose at least one kind of character"));
    }
    let alphabet: Vec<char> = sets.concat();
    // Reject whole candidates (rather than patching them) to stay uniform.
    loop {
        let mut out = Zeroizing::new(String::with_capacity(options.length));
        for _ in 0..options.length {
            out.push(alphabet[random_below(alphabet.len())?]);
        }
        if sets.iter().all(|set| out.chars().any(|c| set.contains(&c))) {
            return Ok(out);
        }
    }
}

// ───────────────────────────── one-time codes ─────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TotpCode {
    pub code: String,
    pub seconds_left: u32,
}

const BAD_TOTP: Error = Error::InvalidInput("not a usable one-time code secret");

fn base32(text: &str) -> Result<Zeroizing<Vec<u8>>> {
    let mut out = Zeroizing::new(Vec::new());
    let (mut buffer, mut bits) = (0u32, 0u32);
    for c in text.chars().filter(|c| !matches!(c, ' ' | '-' | '=')) {
        let value = match c.to_ascii_uppercase() {
            c @ 'A'..='Z' => c as u32 - 'A' as u32,
            c @ '2'..='7' => c as u32 - '2' as u32 + 26,
            _ => return Err(BAD_TOTP),
        };
        buffer = (buffer << 5 | value) & 0xfff;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push((buffer >> bits) as u8);
        }
    }
    if out.len() < 5 {
        return Err(BAD_TOTP);
    }
    Ok(out)
}

fn mac<M: Mac + KeyInit>(key: &[u8], message: &[u8]) -> Result<Vec<u8>> {
    let mut mac = <M as KeyInit>::new_from_slice(key).map_err(|_| BAD_TOTP)?;
    mac.update(message);
    Ok(mac.finalize().into_bytes().to_vec())
}

/// The code for `secret` (base32 or `otpauth://totp/…`) at `unix_seconds`.
pub fn totp_code(secret: &str, unix_seconds: u64) -> Result<TotpCode> {
    let secret = secret.trim();
    if secret.len() > MAX_TOTP_LEN {
        return Err(BAD_TOTP);
    }
    let (mut key_text, mut digits, mut period, mut algorithm) =
        (Zeroizing::new(secret.to_string()), 6u32, 30u64, String::from("SHA1"));
    if secret.starts_with("otpauth:") {
        let url = url::Url::parse(secret).map_err(|_| BAD_TOTP)?;
        if url.host_str() != Some("totp") {
            return Err(BAD_TOTP);
        }
        key_text = Zeroizing::new(String::new());
        for (name, value) in url.query_pairs() {
            match name.as_ref() {
                "secret" => key_text = Zeroizing::new(value.into_owned()),
                "digits" => digits = value.parse().map_err(|_| BAD_TOTP)?,
                "period" => period = value.parse().map_err(|_| BAD_TOTP)?,
                "algorithm" => algorithm = value.to_ascii_uppercase(),
                _ => {}
            }
        }
    }
    if !(6..=8).contains(&digits) || !(1..=300).contains(&period) {
        return Err(BAD_TOTP);
    }
    let key = base32(&key_text)?;
    let counter = (unix_seconds / period).to_be_bytes();
    let hash = match algorithm.as_str() {
        "SHA1" => mac::<Hmac<Sha1>>(&key, &counter)?,
        "SHA256" => mac::<Hmac<Sha256>>(&key, &counter)?,
        "SHA512" => mac::<Hmac<Sha512>>(&key, &counter)?,
        _ => return Err(BAD_TOTP),
    };
    let offset = (hash[hash.len() - 1] & 0x0f) as usize;
    let word = u32::from_be_bytes([hash[offset], hash[offset + 1], hash[offset + 2], hash[offset + 3]]) & 0x7fff_ffff;
    Ok(TotpCode {
        code: format!("{:0width$}", word % 10u32.pow(digits), width = digits as usize),
        seconds_left: (period - unix_seconds % period) as u32,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_flags_weak_and_reused_passwords_without_exposing_them() {
        let mut d = VaultData::default();
        let mut push = |title: &str, password: &str| {
            let input = CredentialInput { title: title.into(), password: password.into(), ..Default::default() };
            add(&mut d, input, 1).unwrap();
        };
        push("Strong", "Kf7!mq2#Lp9$zr");
        push("Short", "Ab1!");
        push("Twin A", "ayni-Parola-2024!");
        push("Twin B", "ayni-Parola-2024!");
        push("Phrase", "kirmizi balik gole dustu");
        push("Common", "Password1");
        let issues = health(&d);
        let titles: Vec<&str> = issues.iter().map(|i| i.title.as_str()).collect();
        assert_eq!(titles, ["Twin A", "Twin B", "Common", "Short"]);
        assert_eq!(issues[0].reused_with, 1);
        assert!(!issues[0].weak && issues[2].weak);
        assert!(!serde_json::to_string(&issues).unwrap().contains("ayni"));
    }
    use crate::migrator::{MarkKind, VaultData};

    fn input(title: &str, url: &str, user: &str, pass: &str) -> CredentialInput {
        CredentialInput { title: title.into(), url: url.into(), username: user.into(), password: pass.into(), ..Default::default() }
    }

    #[test]
    fn adding_normalises_the_address_and_names_untitled_entries() {
        let mut d = VaultData::default();
        let id = add(&mut d, input("", "  Example.COM/login ", "ada", "s3cret!"), 10).unwrap();
        let c = find(&d, &id).unwrap();
        assert_eq!(c.url, "https://example.com/login");
        assert_eq!(c.origin, "https://example.com");
        assert_eq!(c.title, "example.com");
        assert_eq!((c.created_at, c.updated_at), (10, 10));
        assert_eq!(id.len(), 32);
        let other = add(&mut d, input("Modem", "", "admin", "x"), 11).unwrap();
        assert_ne!(other, id);
        assert_eq!(find(&d, &other).unwrap().origin, "");
    }

    #[test]
    fn invalid_entries_are_refused() {
        let mut d = VaultData::default();
        for bad in [
            input("a", "https://a.example/", "u", ""),
            input("", "", "u", "p"),
            input("a", "javascript:alert(1)", "u", "p"),
            input("a", "file:///c:/x", "u", "p"),
            input(&"t".repeat(201), "", "u", "p"),
            input("a", "", &"u".repeat(501), "p"),
            input("a", "", "u", &"p".repeat(1001)),
            CredentialInput { totp_secret: Some("not base32 !!".into()), ..input("a", "", "u", "p") },
            CredentialInput { notes: "n".repeat(10_001), ..input("a", "", "u", "p") },
        ] {
            assert!(add(&mut d, bad, 1).is_err());
        }
        assert!(d.passwords.is_empty());
    }

    #[test]
    fn listing_never_carries_secrets_and_searches_turkish_text() {
        let mut d = VaultData::default();
        let mut first = input("İş Bankası", "https://banka.example/", "ada@example.org", "HUNTER-PASS");
        first.notes = "HUNTER-NOTE".into();
        first.totp_secret = Some("GEZDGNBVGY3TQOJQ".into());
        add(&mut d, first, 1).unwrap();
        add(&mut d, input("Alışveriş", "https://shop.example/", "b", "p"), 2).unwrap();
        let all = list(&d, "");
        assert_eq!(all.iter().map(|m| m.title.as_str()).collect::<Vec<_>>(), ["Alışveriş", "İş Bankası"]);
        let json = serde_json::to_string(&all).unwrap();
        assert!(!json.contains("HUNTER") && !json.contains("GEZDGNBV"), "{json}");
        let hit = &list(&d, "is bankasi ada")[0];
        assert!(hit.has_totp && hit.has_notes);
        assert!(list(&d, "HUNTER").is_empty(), "passwords and notes are not searched");
    }

    #[test]
    fn editing_keeps_identity_and_bumps_the_timestamp() {
        let mut d = VaultData::default();
        let id = add(&mut d, input("A", "https://a.example/", "u", "old"), 5).unwrap();
        update(&mut d, &id, input("B", "https://b.example/", "u2", "new"), 9).unwrap();
        let c = find(&d, &id).unwrap();
        assert_eq!((c.title.as_str(), c.origin.as_str(), c.password.as_str()), ("B", "https://b.example", "new"));
        assert_eq!((c.created_at, c.updated_at), (5, 9));
        assert!(update(&mut d, "missing", input("B", "", "u", "p"), 9).is_err());
        assert!(update(&mut d, &id, input("B", "", "u", ""), 12).is_err());
        assert_eq!(find(&d, &id).unwrap().password, "new", "a refused edit changes nothing");
    }

    #[test]
    fn removing_leaves_a_deletion_mark_for_sync() {
        let mut d = VaultData::default();
        let id = add(&mut d, input("A", "", "u", "p"), 5).unwrap();
        assert!(remove(&mut d, &id, 8));
        assert!(d.passwords.is_empty());
        let mark = &d.sync_marks[0];
        assert_eq!((mark.kind, mark.key.as_str(), mark.at, mark.deleted), (MarkKind::Password, id.as_str(), 8, true));
        assert!(!remove(&mut d, &id, 9));
        assert!(find(&d, &id).is_err());
    }

    #[test]
    fn site_matching_is_by_exact_origin() {
        let mut d = VaultData::default();
        add(&mut d, input("A", "https://example.com/login", "u", "p"), 1).unwrap();
        assert_eq!(for_url(&d, "https://example.com/account?x=1").len(), 1);
        assert_eq!(for_url(&d, "https://EXAMPLE.com:443/").len(), 1);
        for other in [
            "http://example.com/",
            "https://sub.example.com/",
            "https://example.com.evil.test/",
            "https://example.com:8443/",
            "https://example.com@evil.test/",
            "about:blank",
            "",
        ] {
            assert!(for_url(&d, other).is_empty(), "{other}");
        }
    }

    #[test]
    fn debug_output_hides_secrets() {
        let mut d = VaultData::default();
        let mut entry = input("A", "", "HUNTER-USER", "HUNTER-PASS");
        entry.notes = "HUNTER-NOTE".into();
        assert!(!format!("{entry:?}").contains("HUNTER"));
        add(&mut d, entry, 1).unwrap();
        assert!(!format!("{d:?}").contains("HUNTER"));
    }

    fn options(length: usize) -> GeneratorOptions {
        GeneratorOptions { length, lowercase: true, uppercase: true, digits: true, symbols: true, exclude_ambiguous: false }
    }

    #[test]
    fn generated_passwords_use_every_chosen_set_and_only_those() {
        for _ in 0..200 {
            let p = generate(&options(8)).unwrap();
            assert_eq!(p.chars().count(), 8);
            assert!(p.chars().any(|c| c.is_ascii_lowercase()));
            assert!(p.chars().any(|c| c.is_ascii_uppercase()));
            assert!(p.chars().any(|c| c.is_ascii_digit()));
            assert!(p.chars().any(|c| c.is_ascii_punctuation()));
        }
        let digits = GeneratorOptions { lowercase: false, uppercase: false, symbols: false, ..options(64) };
        assert!(generate(&digits).unwrap().chars().all(|c| c.is_ascii_digit()));
        let clear = GeneratorOptions { exclude_ambiguous: true, symbols: false, ..options(128) };
        for _ in 0..50 {
            assert!(!generate(&clear).unwrap().contains(['I', 'l', '1', 'O', '0', 'o']));
        }
        assert_ne!(*generate(&options(20)).unwrap(), *generate(&options(20)).unwrap());
    }

    #[test]
    fn generator_refuses_weak_or_empty_requests() {
        assert!(generate(&options(MIN_LENGTH - 1)).is_err());
        assert!(generate(&options(MAX_LENGTH + 1)).is_err());
        let none = GeneratorOptions { lowercase: false, uppercase: false, digits: false, symbols: false, ..options(20) };
        assert!(generate(&none).is_err());
    }

    // RFC 6238 appendix B: the ASCII seeds "1234567890…" in base32.
    const SEED_SHA1: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const SEED_SHA256: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA";

    #[test]
    fn one_time_codes_match_the_rfc_vectors() {
        let code = |secret: &str, at: u64| totp_code(secret, at).unwrap().code;
        let eight = format!("otpauth://totp/Example:ada?secret={SEED_SHA1}&digits=8&issuer=Example");
        assert_eq!(code(&eight, 59), "94287082");
        assert_eq!(code(&eight, 1_111_111_109), "07081804");
        assert_eq!(code(&eight, 20_000_000_000), "65353130");
        let sha256 = format!("otpauth://totp/x?secret={SEED_SHA256}&digits=8&algorithm=SHA256");
        assert_eq!(code(&sha256, 59), "46119246");
        assert_eq!(code(SEED_SHA1, 59), "287082", "a bare secret means six digits, SHA-1, 30 s");
        assert_eq!(code("gezd gnbv gy3t qojq gezd gnbv gy3t qojq", 59), "287082");
        assert_eq!(totp_code(SEED_SHA1, 59).unwrap().seconds_left, 1);
        assert_eq!(totp_code(SEED_SHA1, 60).unwrap().seconds_left, 30);
        for bad in ["", "1!!!", "A", "otpauth://totp/x", "otpauth://hotp/x?secret=GEZDGNBV", "otpauth://totp/x?secret=GEZDGNBV&digits=12", "otpauth://totp/x?secret=GEZDGNBV&period=0"] {
            assert!(totp_code(bad, 59).is_err(), "{bad}");
        }
    }
}
