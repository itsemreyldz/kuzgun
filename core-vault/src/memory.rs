//! Secure memory primitives.
//!
//! * [`SecureKey`] – a fixed 32-byte key that lives on the heap at a stable
//!   address, is pinned in physical RAM (`mlock` on Unix, `VirtualLock` on
//!   Windows) so it can never be written to swap / pagefile, and is zeroized
//!   with `zeroize` before the memory is unlocked and released.
//! * [`SecureBytes`] – the same guarantees for variable-length secrets such as
//!   master passwords.
//!
//! Locking is best-effort: the OS may refuse (e.g. `RLIMIT_MEMLOCK` or the
//! process working-set quota). The refusal is reported through
//! [`SecureKey::is_locked`] instead of aborting, but zeroization on drop is
//! unconditional.

use crate::{Error, Result};
use std::fmt;
use zeroize::Zeroize;

/// Length of every [`SecureKey`] in bytes (XChaCha20-Poly1305 key size).
pub const KEY_LEN: usize = 32;

/// Pin `len` bytes at `ptr` into physical memory. Returns `true` on success.
fn lock_region(ptr: *const u8, len: usize) -> bool {
    if len == 0 {
        return true;
    }
    #[cfg(unix)]
    {
        // SAFETY: `ptr..ptr+len` is a live allocation owned by the caller.
        unsafe { libc::mlock(ptr as *const libc::c_void, len) == 0 }
    }
    #[cfg(windows)]
    {
        // SAFETY: `ptr..ptr+len` is a live allocation owned by the caller.
        unsafe { windows_sys::Win32::System::Memory::VirtualLock(ptr as *const _, len) != 0 }
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = (ptr, len);
        false
    }
}

/// Undo [`lock_region`].
fn unlock_region(ptr: *const u8, len: usize) {
    if len == 0 {
        return;
    }
    #[cfg(unix)]
    {
        // SAFETY: same region that was previously passed to `lock_region`.
        unsafe {
            libc::munlock(ptr as *const libc::c_void, len);
        }
    }
    #[cfg(windows)]
    {
        // SAFETY: same region that was previously passed to `lock_region`.
        unsafe {
            windows_sys::Win32::System::Memory::VirtualUnlock(ptr as *const _, len);
        }
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = (ptr, len);
    }
}

/// Constant-time equality for equal-length slices (false if lengths differ).
fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    // `black_box` keeps the optimizer from short-circuiting the fold.
    std::hint::black_box(diff) == 0
}

/// A 256-bit secret key locked in RAM and wiped on drop.
pub struct SecureKey {
    // Boxed so the bytes keep a stable address for the lifetime of the lock,
    // no matter how often the `SecureKey` handle itself is moved.
    bytes: Box<[u8; KEY_LEN]>,
    locked: bool,
}

impl SecureKey {
    fn from_boxed(bytes: Box<[u8; KEY_LEN]>) -> Self {
        let locked = lock_region(bytes.as_ptr(), KEY_LEN);
        Self { bytes, locked }
    }

    /// Fresh random key from the OS CSPRNG.
    pub fn generate() -> Result<Self> {
        let mut bytes = Box::new([0u8; KEY_LEN]);
        getrandom::fill(&mut bytes[..]).map_err(|_| Error::Random)?;
        Ok(Self::from_boxed(bytes))
    }

    /// Copy `src` into a locked key. The caller keeps ownership of `src`
    /// and is responsible for wiping it.
    pub fn from_slice(src: &[u8]) -> Result<Self> {
        if src.len() != KEY_LEN {
            return Err(Error::InvalidInput("secure key must be exactly 32 bytes"));
        }
        let mut bytes = Box::new([0u8; KEY_LEN]);
        bytes.copy_from_slice(src);
        Ok(Self::from_boxed(bytes))
    }

    /// Borrow the raw key material.
    pub fn expose(&self) -> &[u8; KEY_LEN] {
        &self.bytes
    }

    /// Whether the OS accepted the `mlock` / `VirtualLock` request.
    pub fn is_locked(&self) -> bool {
        self.locked
    }

    /// Constant-time comparison with another key.
    pub fn ct_eq(&self, other: &SecureKey) -> bool {
        ct_eq(&self.bytes[..], &other.bytes[..])
    }

    /// Overwrite the key with zeros immediately (also done on drop).
    pub fn wipe(&mut self) {
        self.bytes.zeroize();
    }
}

impl Drop for SecureKey {
    fn drop(&mut self) {
        // Order matters: wipe first, then release the lock.
        self.bytes.zeroize();
        if self.locked {
            unlock_region(self.bytes.as_ptr(), KEY_LEN);
        }
    }
}

impl fmt::Debug for SecureKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SecureKey")
            .field("bytes", &"<redacted>")
            .field("locked", &self.locked)
            .finish()
    }
}

/// Variable-length secret (e.g. a password) locked in RAM and wiped on drop.
pub struct SecureBytes {
    bytes: Box<[u8]>,
    locked: bool,
}

impl SecureBytes {
    /// Copy `src` into locked memory. The caller keeps ownership of `src`.
    pub fn from_slice(src: &[u8]) -> Self {
        let bytes: Box<[u8]> = src.to_vec().into_boxed_slice();
        let locked = lock_region(bytes.as_ptr(), bytes.len());
        Self { bytes, locked }
    }

    /// Take ownership of a `String`, wiping the original allocation.
    pub fn from_string(mut s: String) -> Self {
        let out = Self::from_slice(s.as_bytes());
        s.zeroize();
        out
    }

    /// Borrow the secret.
    pub fn expose(&self) -> &[u8] {
        &self.bytes
    }

    pub fn len(&self) -> usize {
        self.bytes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.bytes.is_empty()
    }

    pub fn is_locked(&self) -> bool {
        self.locked
    }

    /// Constant-time comparison.
    pub fn ct_eq(&self, other: &SecureBytes) -> bool {
        ct_eq(&self.bytes, &other.bytes)
    }

    /// Overwrite the secret with zeros immediately (also done on drop).
    pub fn wipe(&mut self) {
        self.bytes.zeroize();
    }
}

impl Drop for SecureBytes {
    fn drop(&mut self) {
        self.bytes.zeroize();
        if self.locked {
            unlock_region(self.bytes.as_ptr(), self.bytes.len());
        }
    }
}

impl fmt::Debug for SecureBytes {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SecureBytes")
            .field("len", &self.bytes.len())
            .field("locked", &self.locked)
            .finish()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_keys_are_random_and_nonzero() {
        let a = SecureKey::generate().unwrap();
        let b = SecureKey::generate().unwrap();
        assert!(a.expose().iter().any(|&x| x != 0));
        assert!(!a.ct_eq(&b));
    }

    #[test]
    fn from_slice_round_trips_and_rejects_bad_length() {
        let raw = [7u8; KEY_LEN];
        let k = SecureKey::from_slice(&raw).unwrap();
        assert_eq!(k.expose(), &raw);
        assert!(matches!(
            SecureKey::from_slice(&raw[..31]),
            Err(Error::InvalidInput(_))
        ));
        assert!(SecureKey::from_slice(&[]).is_err());
    }

    #[test]
    fn wipe_zeroes_the_key_material() {
        let mut k = SecureKey::from_slice(&[0xAB; KEY_LEN]).unwrap();
        k.wipe();
        assert_eq!(k.expose(), &[0u8; KEY_LEN]);
    }

    #[test]
    fn secure_bytes_wipe_and_from_string() {
        let mut s = SecureBytes::from_string("hunter2".to_string());
        assert_eq!(s.expose(), b"hunter2");
        assert_eq!(s.len(), 7);
        s.wipe();
        assert!(s.expose().iter().all(|&b| b == 0));
    }

    #[test]
    fn empty_secure_bytes_is_valid() {
        let s = SecureBytes::from_slice(&[]);
        assert!(s.is_empty());
        assert!(s.is_locked());
    }

    #[test]
    fn ct_eq_detects_differences_and_length_mismatch() {
        assert!(ct_eq(b"abc", b"abc"));
        assert!(!ct_eq(b"abc", b"abd"));
        assert!(!ct_eq(b"abc", b"ab"));
    }

    #[test]
    fn debug_never_leaks_key_bytes() {
        let k = SecureKey::from_slice(&[0x41; KEY_LEN]).unwrap();
        let shown = format!("{k:?}");
        assert!(shown.contains("redacted"));
        assert!(!shown.contains("65"));
    }

    #[test]
    fn locking_is_reported_without_panicking() {
        // Small locks succeed on Windows and on Unix within default limits;
        // either way the call must not panic and the flag must be coherent.
        let k = SecureKey::generate().unwrap();
        let _ = k.is_locked();
        #[cfg(windows)]
        assert!(k.is_locked(), "VirtualLock should succeed for 32 bytes");
    }
}
