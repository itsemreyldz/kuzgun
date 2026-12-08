//! Page integrity proofs: what was saved of a page, hashed, listed in a manifest
//! and signed with a key kept in the vault. It shows that the files have not
//! changed since they were sealed. The time in it is this computer's clock.

use crate::crypto::random_bytes;
use crate::{Error, Result};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

pub const FORMAT: &str = "kuzgun-proof-1";
pub const MANIFEST: &str = "manifest.json";
pub const SIGNATURE: &str = "signature.txt";
/// The saved page and its picture; a proof holds exactly these.
pub const PARTS: [&str; 2] = ["page.mhtml", "page.png"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Part {
    pub name: String,
    pub sha256: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Manifest {
    pub format: String,
    pub url: String,
    pub title: String,
    pub taken_ms: u64,
    pub taken_utc: String,
    pub files: Vec<Part>,
    /// Ed25519, hex.
    pub public_key: String,
}

pub struct Sealed {
    /// The bytes of `manifest.json`; the signature is over exactly these.
    pub manifest: Vec<u8>,
    pub signature: String,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex<const N: usize>(text: &str) -> Result<[u8; N]> {
    let text = text.trim().as_bytes();
    let mut out = [0u8; N];
    let bad = Error::Corrupted("not a key or signature");
    if text.len() != N * 2 || !text.iter().all(u8::is_ascii_hexdigit) {
        return Err(bad);
    }
    for (i, pair) in text.chunks(2).enumerate() {
        let digit = |c: u8| (c as char).to_digit(16).unwrap_or(0) as u8;
        out[i] = digit(pair[0]) * 16 + digit(pair[1]);
    }
    Ok(out)
}

/// A new signing key, as kept in the vault.
pub fn new_key() -> Result<String> {
    Ok(hex(&Zeroizing::new(random_bytes::<32>()?)[..]))
}

fn signing(key: &str) -> Result<SigningKey> {
    Ok(SigningKey::from_bytes(&Zeroizing::new(unhex::<32>(key)?)))
}

pub fn public_of(key: &str) -> Result<String> {
    Ok(hex(&signing(key)?.verifying_key().to_bytes()))
}

/// A short form of a public key that a person can compare.
pub fn fingerprint(public_key: &str) -> String {
    let digest = hex(&Sha256::digest(public_key.as_bytes())[..8]);
    digest.as_bytes().chunks(4).map(|c| String::from_utf8_lossy(c).into_owned()).collect::<Vec<_>>().join(" ")
}

/// `2026-12-08T09:30:00Z`.
fn utc(ms: u64) -> String {
    let seconds = ms / 1000;
    // Days since 1970 to a calendar date (Howard Hinnant's civil_from_days).
    let z = (seconds / 86_400) as i64 + 719_468;
    let era = z / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z", seconds / 3600 % 24, seconds / 60 % 60, seconds % 60)
}

fn part(name: &str, bytes: &[u8]) -> Part {
    Part { name: name.into(), sha256: hex(&Sha256::digest(bytes)), bytes: bytes.len() as u64 }
}

/// Seal the saved page (`archive`) and its picture.
pub fn seal(key: &str, url: &str, title: &str, taken_ms: u64, archive: &[u8], picture: &[u8]) -> Result<Sealed> {
    let key = signing(key)?;
    let manifest = serde_json::to_vec_pretty(&Manifest {
        format: FORMAT.into(),
        url: url.into(),
        title: title.chars().take(300).collect(),
        taken_ms,
        taken_utc: utc(taken_ms),
        files: vec![part(PARTS[0], archive), part(PARTS[1], picture)],
        public_key: hex(&key.verifying_key().to_bytes()),
    })?;
    let signature = hex(&key.sign(&manifest).to_bytes());
    Ok(Sealed { manifest, signature })
}

/// Check a proof: the signature over the manifest, then every file against it.
pub fn check(manifest: &[u8], signature: &str, archive: &[u8], picture: &[u8]) -> Result<Manifest> {
    let read: Manifest = serde_json::from_slice(manifest)?;
    if read.format != FORMAT {
        return Err(Error::Corrupted("not a KUZGUN proof"));
    }
    let public = VerifyingKey::from_bytes(&unhex::<32>(&read.public_key)?).map_err(|_| Error::Corrupted("not a key"))?;
    let signature = Signature::from_bytes(&unhex::<64>(signature)?);
    public.verify_strict(manifest, &signature).map_err(|_| Error::Corrupted("the signature does not match"))?;
    // The taken time is also written readably: both must say the same.
    if read.taken_utc != utc(read.taken_ms) || read.files != [part(PARTS[0], archive), part(PARTS[1], picture)] {
        return Err(Error::Corrupted("a file does not match the manifest"));
    }
    Ok(read)
}

#[cfg(test)]
mod tests;
