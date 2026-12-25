//! A vault that opens by itself on this computer ("Standart kullanım").
//!
//! The vault stays encrypted. Its key is kept in [`FILE`], sealed by the operating system for
//! the signed-in account (the shell does the sealing). The file names the vault key it belongs
//! to by the vault's salt, so a vault that was given a new key since then no longer has a
//! device key, whatever a crash left on the disk.
//!
//! A vault made without a password has a random key and [`NO_PASSWORD`] in place of the salt.
//! For it a recovery code ([`CODE_FILE`]) is the way back when the account or the computer changes.

use crate::{backups, crypto, memory::SecureKey, storage::VaultStore, Error, Result, Vault};
use crypto::{Salt, SALT_LEN};
use std::path::{Path, PathBuf};
use zeroize::Zeroizing;

/// Stands where the salt would be. No password is ever derived with it.
pub const NO_PASSWORD: Salt = [0; SALT_LEN];
pub const FILE: &str = "device.bin";
pub const CODE_FILE: &str = "device-code.bin";

const MAGIC: &[u8; 4] = b"KZD1";
const HEADER_LEN: usize = 4 + SALT_LEN;
const MAX_FILE: u64 = 64 * 1024;
const CODE_CONTEXT: &str = "kuzgun device recovery code 1";
/// 17 random bytes and 3 of checksum: 32 characters.
const CODE_LEN: usize = 20;
const CODE_RANDOM: usize = 17;
/// Crockford's base 32: no I, L, O or U.
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

pub const MISTYPED: &str = "the recovery code is mistyped";

impl Vault {
    /// Create a new, empty vault that only a device key opens. `keep` must put that key away
    /// ([`FILE`]); it runs first, so that no crash can leave a vault nobody can open.
    pub fn create_without_password(dir: impl Into<PathBuf>, keep: impl FnOnce(&Vault) -> Result<()>) -> Result<Vault> {
        let key = || {
            let random = Zeroizing::new(crypto::random_bytes::<{ crate::memory::KEY_LEN }>()?);
            SecureKey::from_slice(&random[..])
        };
        Self::create_keyed(dir.into(), NO_PASSWORD, key, keep)
    }

    /// Open with this computer's own key. Unlike the other device records it may restore a
    /// snapshot: the vault may have no password to do that with.
    pub fn unlock_owner(dir: impl Into<PathBuf>, record: &[u8]) -> Result<Vault> {
        let key = record.strip_prefix(b"\xffKZ2").ok_or(Error::Decrypt)?;
        Self::open_using(dir, None, |_| SecureKey::from_slice(key))
    }

    pub fn has_password(&self) -> bool {
        self.salt != NO_PASSWORD
    }

    /// What goes into [`FILE`] or [`CODE_FILE`].
    pub fn frame(&self, sealed: &[u8]) -> Vec<u8> {
        [MAGIC.as_slice(), &self.salt, sealed].concat()
    }

    /// The new contents of [`CODE_FILE`] and the code that opens it, shown once and never stored.
    pub fn recovery_code(&self) -> Result<(Vec<u8>, Zeroizing<String>)> {
        let mut bytes = Zeroizing::new([0u8; CODE_LEN]);
        let random = Zeroizing::new(crypto::random_bytes::<CODE_RANDOM>()?);
        bytes[..CODE_RANDOM].copy_from_slice(&random[..]);
        let sum = blake3::hash(&random[..]);
        bytes[CODE_RANDOM..].copy_from_slice(&sum.as_bytes()[..CODE_LEN - CODE_RANDOM]);
        let sealed = self.wrap_device_key(|record| crypto::encrypt(&code_key(&bytes)?, record, CODE_CONTEXT.as_bytes()))?;
        Ok((self.frame(&sealed), encode(&bytes)))
    }
}

fn code_key(code: &[u8; CODE_LEN]) -> Result<SecureKey> {
    // The code is random, not chosen: it needs no slow derivation.
    let derived = Zeroizing::new(blake3::derive_key(CODE_CONTEXT, code));
    SecureKey::from_slice(&derived[..])
}

fn encode(bytes: &[u8; CODE_LEN]) -> Zeroizing<String> {
    let mut out = Zeroizing::new(String::with_capacity(39));
    let (mut buffer, mut bits, mut written) = (0u32, 0, 0);
    for &byte in bytes {
        buffer = (buffer << 8) | u32::from(byte);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            if written > 0 && written % 4 == 0 {
                out.push('-');
            }
            out.push(ALPHABET[(buffer >> bits) as usize & 31] as char);
            written += 1;
        }
        buffer &= (1 << bits) - 1;
    }
    out
}

fn decode(text: &str) -> Result<Zeroizing<[u8; CODE_LEN]>> {
    let mut out = Zeroizing::new([0u8; CODE_LEN]);
    let (mut buffer, mut bits, mut at) = (0u32, 0, 0);
    for c in text.chars().filter(|c| c.is_alphanumeric()) {
        let c = match c.to_ascii_uppercase() {
            'O' => b'0',
            'I' | 'L' => b'1',
            other => u8::try_from(other).map_err(|_| Error::InvalidInput(MISTYPED))?,
        };
        let value = ALPHABET.iter().position(|&a| a == c).ok_or(Error::InvalidInput(MISTYPED))?;
        buffer = (buffer << 5) | value as u32;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            *out.get_mut(at).ok_or(Error::InvalidInput(MISTYPED))? = (buffer >> bits) as u8;
            at += 1;
        }
        buffer &= (1 << bits) - 1;
    }
    let whole = at == CODE_LEN && bits == 0;
    if !whole || blake3::hash(&out[..CODE_RANDOM]).as_bytes()[..CODE_LEN - CODE_RANDOM] != out[CODE_RANDOM..] {
        return Err(Error::InvalidInput(MISTYPED));
    }
    Ok(out)
}

/// The salt of the vault in `dir`, without opening or changing anything.
fn salt_of(dir: &Path) -> Option<Salt> {
    let payload = match VaultStore::peek(dir).load() {
        Ok(Some(loaded)) => loaded.payload,
        _ => backups::list(dir).into_iter().find_map(|(_, file)| backups::read(&file))?,
    };
    crypto::peek_salt(&payload).ok()
}

/// Whether the vault in `dir` can be opened with a password at all.
pub fn has_password(dir: &Path) -> Option<bool> {
    salt_of(dir).map(|salt| salt != NO_PASSWORD)
}

/// The sealed part of `name`, if that file belongs to the key the vault has now.
pub fn current(dir: &Path, name: &str) -> Option<Vec<u8>> {
    let path = dir.join(name);
    let size = std::fs::metadata(&path).ok()?.len();
    if size <= HEADER_LEN as u64 || size > MAX_FILE {
        return None;
    }
    let file = std::fs::read(path).ok()?;
    let salt = file.strip_prefix(MAGIC)?.get(..SALT_LEN)?;
    (salt_of(dir)? == salt).then(|| file[HEADER_LEN..].to_vec())
}

/// Open the vault with the recovery code.
pub fn unlock_with_code(dir: &Path, code: &str) -> Result<Vault> {
    let code = decode(code)?;
    let sealed = current(dir, CODE_FILE).ok_or(Error::InvalidInput("no recovery code was made"))?;
    let record = crypto::decrypt(&code_key(&code)?, &sealed, CODE_CONTEXT.as_bytes())?;
    Vault::unlock_owner(dir, &record)
}

#[cfg(test)]
mod tests;
