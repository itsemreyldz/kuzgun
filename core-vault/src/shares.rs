//! Emergency recovery with split keys (Shamir). A random key is split into parts; the
//! master password is kept next to the vault, encrypted with that key. Fewer parts than
//! needed tell nothing, the parts are useless without the file, and removing the file
//! voids every one of them.

use crate::{crypto, memory::SecureKey, Error, Result};
use zeroize::Zeroizing;

pub const FILE: &str = "recovery-shares.bin";
pub const MAX_SHARES: u8 = 8;

pub const MISTYPED: &str = "a part is mistyped";
pub const OTHER_SET: &str = "a part belongs to another set";
pub const TOO_FEW: &str = "not enough different parts";

const CONTEXT: &str = "kuzgun recovery shares 1";
const VERSION: u8 = 1;
const KEY_LEN: usize = 32;
/// version, set id (2), threshold, total
const HEADER_LEN: usize = 5;
/// version, set id (2), threshold, number, value, checksum (3): 320 bits, 64 characters.
const SHARE_LEN: usize = 40;
const CHECKED: usize = SHARE_LEN - 3;
/// Crockford's base 32: no I, L, O or U.
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

pub struct Split {
    /// Shown to the user once and never stored.
    pub shares: Vec<Zeroizing<String>>,
    /// What goes into [`FILE`].
    pub file: Vec<u8>,
}

/// Multiplication in GF(2^8) with the AES polynomial, without table look-ups.
fn multiply(mut a: u8, mut b: u8) -> u8 {
    let mut product = 0;
    for _ in 0..8 {
        product ^= a & 0u8.wrapping_sub(b & 1);
        a = (a << 1) ^ (0x1b & 0u8.wrapping_sub(a >> 7));
        b >>= 1;
    }
    product
}

/// `a^254`, which is `a^-1` for every `a` but zero.
fn inverse(a: u8) -> u8 {
    (0..253).fold(a, |power, _| multiply(power, a))
}

fn key(secret: &[u8]) -> Result<SecureKey> {
    let derived = Zeroizing::new(blake3::derive_key(CONTEXT, secret));
    SecureKey::from_slice(derived.as_slice())
}

fn encode(bytes: &[u8; SHARE_LEN]) -> Zeroizing<String> {
    let mut out = Zeroizing::new(String::from("KZ"));
    let (mut buffer, mut bits, mut written) = (0u32, 0, 0);
    for &byte in bytes {
        buffer = (buffer << 8) | u32::from(byte);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            if written % 4 == 0 {
                out.push('-');
            }
            out.push(ALPHABET[(buffer >> bits) as usize & 31] as char);
            written += 1;
        }
        buffer &= (1 << bits) - 1;
    }
    out
}

fn decode(text: &str) -> Result<Zeroizing<[u8; SHARE_LEN]>> {
    let typed: Zeroizing<String> = Zeroizing::new(
        text.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase()).collect(),
    );
    let body = typed.strip_prefix("KZ").ok_or(Error::InvalidInput(MISTYPED))?;
    if body.len() != SHARE_LEN * 8 / 5 {
        return Err(Error::InvalidInput(MISTYPED));
    }
    let mut out = Zeroizing::new([0u8; SHARE_LEN]);
    let (mut buffer, mut bits, mut at) = (0u32, 0, 0);
    for c in body.bytes() {
        let c = match c {
            b'O' => b'0',
            b'I' | b'L' => b'1',
            other => other,
        };
        let value = ALPHABET.iter().position(|&a| a == c).ok_or(Error::InvalidInput(MISTYPED))?;
        buffer = (buffer << 5) | value as u32;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out[at] = (buffer >> bits) as u8;
            at += 1;
        }
        buffer &= (1 << bits) - 1;
    }
    if out[0] != VERSION || blake3::hash(&out[..CHECKED]).as_bytes()[..3] != out[CHECKED..] {
        return Err(Error::InvalidInput(MISTYPED));
    }
    Ok(out)
}

pub fn split(password: &[u8], threshold: u8, total: u8) -> Result<Split> {
    if threshold < 2 || threshold > total || total > MAX_SHARES {
        return Err(Error::InvalidInput("an unusable number of parts"));
    }
    let secret = Zeroizing::new(crypto::random_bytes::<KEY_LEN>()?);
    let set = crypto::random_bytes::<2>()?;
    // One polynomial per secret byte; its constant term is that byte.
    let mut coefficients = Zeroizing::new(Vec::new());
    for _ in 1..threshold {
        coefficients.push(crypto::random_bytes::<KEY_LEN>()?);
    }
    let shares = (1..=total)
        .map(|number| {
            let mut bytes = Zeroizing::new([0u8; SHARE_LEN]);
            bytes[..5].copy_from_slice(&[VERSION, set[0], set[1], threshold, number]);
            for i in 0..KEY_LEN {
                let high = coefficients.iter().rev().fold(0, |sum, c| multiply(sum, number) ^ c[i]);
                bytes[5 + i] = multiply(high, number) ^ secret[i];
            }
            let check = blake3::hash(&bytes[..CHECKED]);
            bytes[CHECKED..].copy_from_slice(&check.as_bytes()[..3]);
            encode(&bytes)
        })
        .collect();
    let mut file = vec![VERSION, set[0], set[1], threshold, total];
    let sealed = crypto::encrypt(&key(secret.as_slice())?, password, &file)?;
    file.extend(sealed);
    Ok(Split { shares, file })
}

/// `(parts needed, parts made)`.
pub fn info(file: &[u8]) -> Result<(u8, u8)> {
    match file {
        [VERSION, _, _, threshold, total, ..] => Ok((*threshold, *total)),
        _ => Err(Error::Corrupted("not a recovery parts file")),
    }
}

/// The master password, from enough parts of the set that made `file`.
pub fn join(file: &[u8], shares: &[&str]) -> Result<Zeroizing<Vec<u8>>> {
    let (threshold, _) = info(file)?;
    let (header, sealed) = file.split_at(HEADER_LEN.min(file.len()));
    let mut parts: Vec<Zeroizing<[u8; SHARE_LEN]>> = Vec::new();
    for text in shares {
        let part = decode(text)?;
        if part[1..4] != header[1..4] {
            return Err(Error::InvalidInput(OTHER_SET));
        }
        if parts.iter().all(|p| p[4] != part[4]) {
            parts.push(part);
        }
    }
    if parts.len() < usize::from(threshold) {
        return Err(Error::InvalidInput(TOO_FEW));
    }
    parts.truncate(usize::from(threshold));
    // Lagrange interpolation at zero.
    let mut secret = Zeroizing::new([0u8; KEY_LEN]);
    for part in &parts {
        let x = part[4];
        let (top, bottom) = parts
            .iter()
            .map(|p| p[4])
            .filter(|&other| other != x)
            .fold((1, 1), |(top, bottom), other| (multiply(top, other), multiply(bottom, other ^ x)));
        let weight = multiply(top, inverse(bottom));
        for i in 0..KEY_LEN {
            secret[i] ^= multiply(part[5 + i], weight);
        }
    }
    crypto::decrypt(&key(secret.as_slice())?, sealed, header)
}

#[cfg(test)]
mod tests;
