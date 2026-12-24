//! Cryptographic primitives.
//!
//! * KDF: **Argon2id** – 64 MiB memory, 3 iterations, 4 lanes.
//! * AEAD: **XChaCha20-Poly1305** with a fresh random 24-byte nonce per message.
//! * Integrity: **BLAKE3** over the complete sealed blob (cheap early reject of
//!   truncated / bit-rotted files before any expensive KDF work).
//!
//! Sealed blob layout (version 1):
//!
//! ```text
//! "KZGN" | ver(1) | salt(16) | nonce(24) | ciphertext+tag | blake3(32)
//! ```
//!
//! The first 21 bytes (magic, version, salt) are authenticated as AEAD
//! associated data, so the header cannot be swapped without detection.

use crate::memory::{SecureBytes, SecureKey};
use crate::{Error, Result};
use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::{
    aead::{Aead, Payload},
    KeyInit, XChaCha20Poly1305, XNonce,
};
use zeroize::{Zeroize, Zeroizing};

/// Argon2id memory cost in KiB (64 MiB).
pub const ARGON2_M_COST_KIB: u32 = 64 * 1024;
/// Argon2id iteration count.
pub const ARGON2_T_COST: u32 = 3;
/// Argon2id parallel lanes.
pub const ARGON2_P_COST: u32 = 4;
pub const SALT_LEN: usize = 16;
pub const NONCE_LEN: usize = 24;
pub const TAG_LEN: usize = 16;
pub const HASH_LEN: usize = 32;

const MAGIC: &[u8; 4] = b"KZGN";
const VERSION: u8 = 1;
const HEADER_LEN: usize = 4 + 1 + SALT_LEN;
/// Smallest valid sealed blob: header + nonce + tag (empty plaintext) + hash.
const MIN_SEALED_LEN: usize = HEADER_LEN + NONCE_LEN + TAG_LEN + HASH_LEN;

pub type Salt = [u8; SALT_LEN];

/// Cryptographically secure random bytes from the OS.
pub fn random_bytes<const N: usize>() -> Result<[u8; N]> {
    let mut out = [0u8; N];
    getrandom::fill(&mut out).map_err(|_| Error::Random)?;
    Ok(out)
}

pub fn generate_salt() -> Result<Salt> {
    random_bytes::<SALT_LEN>()
}

/// BLAKE3 digest of `data`.
pub fn blake3_hash(data: &[u8]) -> [u8; HASH_LEN] {
    *blake3::hash(data).as_bytes()
}

/// Lower-case hex BLAKE3 digest of `data`.
pub fn blake3_hex(data: &[u8]) -> String {
    blake3::hash(data).to_hex().to_string()
}

fn argon2() -> Result<Argon2<'static>> {
    let params = Params::new(
        ARGON2_M_COST_KIB,
        ARGON2_T_COST,
        ARGON2_P_COST,
        Some(crate::memory::KEY_LEN),
    )
    .map_err(|e| Error::Kdf(e.to_string()))?;
    Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
}

/// Derive the 256-bit vault key from `password` and `salt` with Argon2id.
pub fn derive_key(password: &[u8], salt: &Salt) -> Result<SecureKey> {
    if password.is_empty() {
        return Err(Error::EmptyPassword);
    }
    let mut out = [0u8; crate::memory::KEY_LEN];
    // Own the scratch space so all blocks are wiped on success and error.
    let mut blocks = Zeroizing::new(Vec::new());
    let count = ARGON2_M_COST_KIB as usize;
    blocks.try_reserve_exact(count).map_err(|_| Error::Kdf("allocation failed".into()))?;
    blocks.resize_with(count, argon2::Block::default);
    let res = argon2()?.hash_password_into_with_memory(password, salt, &mut out, &mut blocks[..]);
    let key = match res {
        Ok(()) => SecureKey::from_slice(&out),
        Err(e) => Err(Error::Kdf(e.to_string())),
    };
    out.zeroize();
    key
}

fn cipher(key: &SecureKey) -> Result<XChaCha20Poly1305> {
    XChaCha20Poly1305::new_from_slice(key.expose()).map_err(|_| Error::Encrypt)
}

/// AEAD-encrypt `plaintext`; returns `nonce(24) || ciphertext || tag(16)`.
pub fn encrypt(key: &SecureKey, plaintext: &[u8], aad: &[u8]) -> Result<Vec<u8>> {
    let nonce_bytes = random_bytes::<NONCE_LEN>()?;
    let nonce = XNonce::try_from(&nonce_bytes[..]).map_err(|_| Error::Encrypt)?;
    let ct = cipher(key)?
        .encrypt(&nonce, Payload { msg: plaintext, aad })
        .map_err(|_| Error::Encrypt)?;
    let mut out = Vec::with_capacity(NONCE_LEN + ct.len());
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ct);
    Ok(out)
}

/// Inverse of [`encrypt`]. Fails with [`Error::Decrypt`] on a wrong key or any
/// tampering with ciphertext, nonce or `aad`.
pub fn decrypt(key: &SecureKey, blob: &[u8], aad: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    if blob.len() < NONCE_LEN + TAG_LEN {
        return Err(Error::Corrupted("ciphertext too short"));
    }
    let (nonce_bytes, ct) = blob.split_at(NONCE_LEN);
    let nonce = XNonce::try_from(nonce_bytes).map_err(|_| Error::Decrypt)?;
    let pt = cipher(key)?
        .decrypt(&nonce, Payload { msg: ct, aad })
        .map_err(|_| Error::Decrypt)?;
    Ok(Zeroizing::new(pt))
}

fn header(salt: &Salt) -> [u8; HEADER_LEN] {
    let mut h = [0u8; HEADER_LEN];
    h[..4].copy_from_slice(MAGIC);
    h[4] = VERSION;
    h[5..].copy_from_slice(salt);
    h
}

/// Seal `plaintext` with an already derived `key` (whose `salt` is stored in
/// the header so [`open`] can re-derive it). Fresh nonce on every call.
pub fn seal_with_key(key: &SecureKey, salt: &Salt, plaintext: &[u8]) -> Result<Vec<u8>> {
    let hdr = header(salt);
    let body = encrypt(key, plaintext, &hdr)?;
    let mut out = Vec::with_capacity(HEADER_LEN + body.len() + HASH_LEN);
    out.extend_from_slice(&hdr);
    out.extend_from_slice(&body);
    let digest = blake3_hash(&out);
    out.extend_from_slice(&digest);
    Ok(out)
}

/// Derive a key from `password` with a new random salt and seal `plaintext`.
pub fn seal(password: &[u8], plaintext: &[u8]) -> Result<Vec<u8>> {
    let salt = generate_salt()?;
    let key = derive_key(password, &salt)?;
    seal_with_key(&key, &salt, plaintext)
}

/// Validate framing + BLAKE3 and return `(salt, aead_blob)` without any KDF.
fn parse_sealed(sealed: &[u8]) -> Result<(Salt, &[u8], &[u8])> {
    if sealed.len() < MIN_SEALED_LEN {
        return Err(Error::Corrupted("sealed blob too short"));
    }
    if &sealed[..4] != MAGIC {
        return Err(Error::Corrupted("bad magic"));
    }
    if sealed[4] != VERSION {
        return Err(Error::UnsupportedVersion(sealed[4] as u32));
    }
    let (covered, tag) = sealed.split_at(sealed.len() - HASH_LEN);
    if blake3_hash(covered) != tag {
        return Err(Error::Corrupted("integrity hash mismatch"));
    }
    let mut salt = [0u8; SALT_LEN];
    salt.copy_from_slice(&covered[5..HEADER_LEN]);
    Ok((salt, &covered[..HEADER_LEN], &covered[HEADER_LEN..]))
}

/// Read the salt from a sealed blob (after verifying its integrity hash).
pub fn peek_salt(sealed: &[u8]) -> Result<Salt> {
    parse_sealed(sealed).map(|(salt, _, _)| salt)
}

/// Open a blob with an already derived key (must match the blob's salt).
pub fn open_with_key(key: &SecureKey, sealed: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    let (_, hdr, body) = parse_sealed(sealed)?;
    decrypt(key, body, hdr)
}

/// Verify, derive the key from `password` + stored salt and decrypt.
pub fn open(password: &[u8], sealed: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    let (salt, hdr, body) = parse_sealed(sealed)?;
    let key = derive_key(password, &salt)?;
    decrypt(&key, body, hdr)
}

/// Convenience for callers holding the password in a [`SecureBytes`].
pub fn open_secure(password: &SecureBytes, sealed: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    open(password.expose(), sealed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kdf_is_deterministic_and_salt_sensitive() {
        let s1 = [1u8; SALT_LEN];
        let s2 = [2u8; SALT_LEN];
        let a = derive_key(b"correct horse", &s1).unwrap();
        let b = derive_key(b"correct horse", &s1).unwrap();
        let c = derive_key(b"correct horse", &s2).unwrap();
        let d = derive_key(b"correct horsf", &s1).unwrap();
        assert!(a.ct_eq(&b));
        assert!(!a.ct_eq(&c));
        assert!(!a.ct_eq(&d));
    }

    #[test]
    fn kdf_matches_documented_parameters() {
        assert_eq!(ARGON2_M_COST_KIB, 65_536);
        assert_eq!(ARGON2_T_COST, 3);
        assert_eq!(ARGON2_P_COST, 4);
        let p = argon2().unwrap();
        assert_eq!(p.params().m_cost(), 65_536);
        assert_eq!(p.params().t_cost(), 3);
        assert_eq!(p.params().p_cost(), 4);
    }

    #[test]
    fn empty_password_is_rejected() {
        assert!(matches!(
            derive_key(b"", &[0u8; SALT_LEN]),
            Err(Error::EmptyPassword)
        ));
        assert!(matches!(seal(b"", b"x"), Err(Error::EmptyPassword)));
    }

    #[test]
    fn encrypt_decrypt_round_trip_with_aad() {
        let key = SecureKey::generate().unwrap();
        let blob = encrypt(&key, b"gizli veri", b"ctx").unwrap();
        assert_eq!(blob.len(), NONCE_LEN + 10 + TAG_LEN);
        assert_eq!(&decrypt(&key, &blob, b"ctx").unwrap()[..], b"gizli veri");
        assert!(matches!(decrypt(&key, &blob, b"other"), Err(Error::Decrypt)));
    }

    #[test]
    fn nonces_are_unique_per_message() {
        let key = SecureKey::generate().unwrap();
        let a = encrypt(&key, b"same", b"").unwrap();
        let b = encrypt(&key, b"same", b"").unwrap();
        assert_ne!(&a[..NONCE_LEN], &b[..NONCE_LEN]);
        assert_ne!(a, b);
    }

    #[test]
    fn wrong_key_fails_to_decrypt() {
        let k1 = SecureKey::generate().unwrap();
        let k2 = SecureKey::generate().unwrap();
        let blob = encrypt(&k1, b"data", b"").unwrap();
        assert!(matches!(decrypt(&k2, &blob, b""), Err(Error::Decrypt)));
    }

    #[test]
    fn seal_open_round_trip() {
        let sealed = seal(b"parola-123", b"{\"hello\":\"world\"}").unwrap();
        assert_eq!(&sealed[..4], b"KZGN");
        let pt = open(b"parola-123", &sealed).unwrap();
        assert_eq!(&pt[..], b"{\"hello\":\"world\"}");
    }

    #[test]
    fn seal_open_empty_plaintext() {
        let sealed = seal(b"pw", b"").unwrap();
        assert_eq!(sealed.len(), MIN_SEALED_LEN);
        assert!(open(b"pw", &sealed).unwrap().is_empty());
    }

    #[test]
    fn wrong_password_is_a_typed_error() {
        let sealed = seal(b"right", b"secret").unwrap();
        assert!(matches!(open(b"wrong", &sealed), Err(Error::Decrypt)));
    }

    #[test]
    fn every_bit_flip_region_is_detected() {
        let sealed = seal(b"pw", b"some vault payload").unwrap();
        // header, salt, nonce, ciphertext, tag and hash regions
        for idx in [0, 4, 5, 20, HEADER_LEN + 3, sealed.len() / 2, sealed.len() - 1] {
            let mut bad = sealed.clone();
            bad[idx] ^= 0x01;
            assert!(open(b"pw", &bad).is_err(), "flip at {idx} must fail");
        }
    }

    #[test]
    fn truncated_and_garbage_inputs_never_panic() {
        let sealed = seal(b"pw", b"payload").unwrap();
        assert!(matches!(open(b"pw", &[]), Err(Error::Corrupted(_))));
        assert!(matches!(open(b"pw", &sealed[..10]), Err(Error::Corrupted(_))));
        assert!(open(b"pw", &sealed[..sealed.len() - 1]).is_err());
        assert!(open(b"pw", &vec![0xFFu8; 4096]).is_err());
    }

    #[test]
    fn resealed_header_with_valid_hash_still_fails_aead() {
        // An attacker who recomputes the (unkeyed) BLAKE3 after editing the
        // salt must still be stopped by the AEAD associated data.
        let sealed = seal(b"pw", b"payload").unwrap();
        let mut forged = sealed[..sealed.len() - HASH_LEN].to_vec();
        forged[6] ^= 0xFF;
        let digest = blake3_hash(&forged);
        forged.extend_from_slice(&digest);
        assert!(matches!(open(b"pw", &forged), Err(Error::Decrypt)));
    }

    #[test]
    fn future_version_is_reported() {
        let sealed = seal(b"pw", b"p").unwrap();
        let mut v2 = sealed[..sealed.len() - HASH_LEN].to_vec();
        v2[4] = 2;
        let digest = blake3_hash(&v2);
        v2.extend_from_slice(&digest);
        assert!(matches!(open(b"pw", &v2), Err(Error::UnsupportedVersion(2))));
    }

    #[test]
    fn seal_with_key_reuses_salt_and_opens_with_password() {
        let salt = generate_salt().unwrap();
        let key = derive_key(b"pw", &salt).unwrap();
        let a = seal_with_key(&key, &salt, b"one").unwrap();
        let b = seal_with_key(&key, &salt, b"two").unwrap();
        assert_eq!(peek_salt(&a).unwrap(), salt);
        assert_eq!(&open(b"pw", &b).unwrap()[..], b"two");
        assert_eq!(&open_with_key(&key, &a).unwrap()[..], b"one");
    }

    #[test]
    fn blake3_known_vector() {
        assert_eq!(
            blake3_hex(b""),
            "af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262"
        );
    }
}
