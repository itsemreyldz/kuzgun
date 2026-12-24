//! Large encrypted files kept beside the vault (documents, saved pages). Each has
//! its own random key, which lives only inside the vault.

use crate::{crypto, memory::SecureKey, Error, Result};
use std::{
    fs,
    path::{Path, PathBuf},
};
use zeroize::Zeroizing;

pub const MAX_BLOB_BYTES: usize = 50 * 1024 * 1024;

/// What the vault keeps to find and open one blob.
#[derive(Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct BlobRef {
    pub id: String,
    /// 32 bytes, hex.
    pub key: String,
}

impl std::fmt::Debug for BlobRef {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("BlobRef").field("id", &self.id).finish_non_exhaustive()
    }
}

impl Drop for BlobRef {
    fn drop(&mut self) {
        zeroize::Zeroize::zeroize(&mut self.key);
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &str) -> Option<Zeroizing<Vec<u8>>> {
    if !text.len().is_multiple_of(2) || !text.is_ascii() {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok())
        .collect::<Option<Vec<u8>>>()
        .map(Zeroizing::new)
}

/// The id is part of a file name, so only what [`seal`] produces is accepted.
fn path(dir: &Path, id: &str) -> Result<PathBuf> {
    if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(Error::InvalidInput("not a stored file"));
    }
    Ok(dir.join(format!("{id}.bin")))
}

/// All of it or nothing: on a full disk no half of a file stays behind to keep it full.
fn write_whole(target: &Path, bytes: &[u8]) -> Result<()> {
    let temporary = target.with_extension("tmp");
    let written = fs::write(&temporary, bytes).and_then(|()| fs::rename(&temporary, target));
    if written.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    Ok(written?)
}

/// How much room a stored file takes; 0 when it is gone.
pub fn size(dir: &Path, id: &str) -> u64 {
    path(dir, id).ok().and_then(|target| fs::metadata(target).ok()).map_or(0, |m| m.len())
}

pub fn seal(dir: &Path, data: &[u8]) -> Result<BlobRef> {
    if data.len() > MAX_BLOB_BYTES {
        return Err(Error::InvalidInput("the file is too large"));
    }
    let id = hex(&crypto::random_bytes::<16>()?);
    let key = SecureKey::generate()?;
    let sealed = crypto::encrypt(&key, data, id.as_bytes())?;
    fs::create_dir_all(dir)?;
    let target = path(dir, &id)?;
    write_whole(&target, &sealed)?;
    Ok(BlobRef { id, key: hex(key.expose()) })
}

pub fn open(dir: &Path, blob: &BlobRef) -> Result<Zeroizing<Vec<u8>>> {
    let key = unhex(&blob.key).ok_or(Error::Corrupted("bad file key"))?;
    let key = SecureKey::from_slice(&key)?;
    let sealed = fs::read(path(dir, &blob.id)?)?;
    crypto::decrypt(&key, &sealed, blob.id.as_bytes())
}

pub fn remove(dir: &Path, id: &str) {
    if let Ok(target) = path(dir, id) {
        let _ = fs::remove_file(target);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_that_cannot_be_finished_leaves_nothing() {
        let dir = std::env::temp_dir().join(format!("kz-blobs-{}", hex(&crypto::random_bytes::<8>().unwrap())));
        // A folder in its place refuses the last step, as a full disk refuses an earlier one.
        fs::create_dir_all(dir.join("whole.bin")).unwrap();
        assert!(write_whole(&dir.join("whole.bin"), b"words").is_err());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1, "only the folder");
        let blob = seal(&dir, b"words").unwrap();
        assert!(size(&dir, &blob.id) > 5);
        assert_eq!(size(&dir, "../elsewhere"), 0);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn keeps_files_unreadable_and_detects_tampering() {
        let dir = std::env::temp_dir().join(format!("kz-blobs-{}", hex(&crypto::random_bytes::<8>().unwrap())));
        let blob = seal(&dir, b"kimlik taramasi").unwrap();
        let file = dir.join(format!("{}.bin", blob.id));
        let mut stored = fs::read(&file).unwrap();
        assert!(!stored.windows(7).any(|w| w == b"kimlik "));
        assert_eq!(open(&dir, &blob).unwrap().as_slice(), b"kimlik taramasi");

        let other = seal(&dir, b"x").unwrap();
        assert!(open(&dir, &BlobRef { id: blob.id.clone(), key: other.key.clone() }).is_err());
        *stored.last_mut().unwrap() ^= 1;
        fs::write(&file, stored).unwrap();
        assert!(open(&dir, &blob).is_err());

        assert!(path(&dir, "../../x").is_err());
        remove(&dir, &blob.id);
        assert!(!file.exists());
        fs::remove_dir_all(&dir).unwrap();
    }
}
