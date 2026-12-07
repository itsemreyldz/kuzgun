//! Opening the vault with the computer's own sign-in (Windows Hello). The master
//! password is stored encrypted with a key that only exists after the device's
//! security chip has signed a stored challenge, which it does only for its user.

use crate::{crypto, memory::SecureKey, Error, Result};
use zeroize::Zeroizing;

pub const FILE: &str = "hello.bin";
pub const CHALLENGE_LEN: usize = 32;
const CONTEXT: &str = "kuzgun quick unlock 1";

fn key(signature: &[u8]) -> Result<SecureKey> {
    if signature.len() < CHALLENGE_LEN {
        return Err(Error::InvalidInput("the signature is too short"));
    }
    let derived = Zeroizing::new(blake3::derive_key(CONTEXT, signature));
    SecureKey::from_slice(derived.as_slice())
}

pub fn new_challenge() -> Result<[u8; CHALLENGE_LEN]> {
    crypto::random_bytes::<CHALLENGE_LEN>()
}

/// What goes into [`FILE`]: the challenge, then the encrypted password.
pub fn wrap(signature: &[u8], challenge: &[u8; CHALLENGE_LEN], password: &[u8]) -> Result<Vec<u8>> {
    let mut out = challenge.to_vec();
    out.extend(crypto::encrypt(&key(signature)?, password, CONTEXT.as_bytes())?);
    Ok(out)
}

pub fn challenge_of(stored: &[u8]) -> Result<[u8; CHALLENGE_LEN]> {
    stored.get(..CHALLENGE_LEN).and_then(|c| c.try_into().ok()).ok_or(Error::Corrupted("quick unlock file too short"))
}

pub fn unwrap(signature: &[u8], stored: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    let sealed = stored.get(CHALLENGE_LEN..).ok_or(Error::Corrupted("quick unlock file too short"))?;
    crypto::decrypt(&key(signature)?, sealed, CONTEXT.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_same_signature_gives_the_password_back() {
        let challenge = new_challenge().unwrap();
        let signature = [7u8; 256];
        let stored = wrap(&signature, &challenge, b"Zq7!mTr-4Vx").unwrap();
        assert_eq!(challenge_of(&stored).unwrap(), challenge);
        assert!(!stored.windows(5).any(|w| w == b"Zq7!m"));
        assert_eq!(unwrap(&signature, &stored).unwrap().as_slice(), b"Zq7!mTr-4Vx");
        assert!(unwrap(&[8u8; 256], &stored).is_err());
        assert!(unwrap(&signature, &stored[..10]).is_err());
        assert!(wrap(b"short", &challenge, b"x").is_err());
    }
}
