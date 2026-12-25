//! Crash-safe A/B vault storage.
//!
//! Every commit is written to `vault.tmp`, `fsync`ed, and then atomically
//! `rename`d over `vault_slot_a.bin`; the same sequence is then repeated for
//! `vault_slot_b.bin`. A crash at any instant leaves at least one intact slot,
//! and [`VaultStore::load`] returns the newest slot whose BLAKE3 checksum
//! verifies.
//!
//! Slot file layout:
//!
//! ```text
//! "KZSL" | ver(1) | generation(u64 LE) | len(u32 LE) | payload | blake3(32)
//! ```

use crate::{Error, Result};
#[cfg(unix)]
use std::fs::File;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

const MAGIC: &[u8; 4] = b"KZSL";
const VERSION: u8 = 1;
const HEADER_LEN: usize = 4 + 1 + 8 + 4;
const HASH_LEN: usize = 32;
/// Upper bound for a single payload (guards against hostile length fields).
pub const MAX_PAYLOAD: usize = 256 * 1024 * 1024;

pub const SLOT_A_FILE: &str = "vault_slot_a.bin";
pub const SLOT_B_FILE: &str = "vault_slot_b.bin";
pub const TMP_FILE: &str = "vault.tmp";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Slot {
    A,
    B,
}

impl Slot {
    fn file_name(self) -> &'static str {
        match self {
            Slot::A => SLOT_A_FILE,
            Slot::B => SLOT_B_FILE,
        }
    }
}

/// State of one slot on disk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SlotStatus {
    Missing,
    Corrupt,
    Valid { generation: u64 },
}

/// Result of [`VaultStore::load`].
#[derive(Debug)]
pub struct Loaded {
    pub generation: u64,
    pub payload: Vec<u8>,
    pub slot: Slot,
    /// `true` when the other slot was missing, corrupt or older – the next
    /// [`VaultStore::commit`] heals it.
    pub recovered: bool,
}

#[derive(Debug, Clone)]
pub struct VaultStore {
    dir: PathBuf,
}

/// The checksummed framing of a slot, also used by the snapshots (`crate::backups`).
pub(crate) fn frame(generation: u64, payload: &[u8]) -> Result<Vec<u8>> {
    encode_slot(generation, payload)
}

pub(crate) fn unframe(bytes: &[u8]) -> Option<(u64, Vec<u8>)> {
    decode_slot(bytes)
}

fn encode_slot(generation: u64, payload: &[u8]) -> Result<Vec<u8>> {
    if payload.len() > MAX_PAYLOAD {
        return Err(Error::InvalidInput("vault payload too large"));
    }
    let mut out = Vec::with_capacity(HEADER_LEN + payload.len() + HASH_LEN);
    out.extend_from_slice(MAGIC);
    out.push(VERSION);
    out.extend_from_slice(&generation.to_le_bytes());
    out.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    out.extend_from_slice(payload);
    let digest = blake3::hash(&out);
    out.extend_from_slice(digest.as_bytes());
    Ok(out)
}

fn decode_slot(bytes: &[u8]) -> Option<(u64, Vec<u8>)> {
    if bytes.len() < HEADER_LEN + HASH_LEN || &bytes[..4] != MAGIC || bytes[4] != VERSION {
        return None;
    }
    let generation = u64::from_le_bytes(bytes[5..13].try_into().ok()?);
    let len = u32::from_le_bytes(bytes[13..17].try_into().ok()?) as usize;
    if len > MAX_PAYLOAD || bytes.len() != HEADER_LEN + len + HASH_LEN {
        return None;
    }
    let (covered, tag) = bytes.split_at(HEADER_LEN + len);
    if blake3::hash(covered).as_bytes() != tag {
        return None;
    }
    Some((generation, covered[HEADER_LEN..].to_vec()))
}

/// Flush a directory entry change to disk (no-op where unsupported).
fn sync_dir(dir: &Path) {
    #[cfg(unix)]
    if let Ok(d) = File::open(dir) {
        let _ = d.sync_all();
    }
    #[cfg(not(unix))]
    let _ = dir;
}

impl VaultStore {
    /// Open (creating if needed) the vault directory and discard any
    /// half-written `vault.tmp` left behind by a crash.
    pub fn open(dir: impl Into<PathBuf>) -> Result<Self> {
        let dir = dir.into();
        fs::create_dir_all(&dir)?;
        let tmp = dir.join(TMP_FILE);
        if tmp.exists() {
            let _ = fs::remove_file(&tmp);
        }
        Ok(Self { dir })
    }

    /// Look at a store without touching it: another handle may be in the middle of a commit.
    pub fn peek(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn slot_path(&self, slot: Slot) -> PathBuf {
        self.dir.join(slot.file_name())
    }

    /// `true` if either slot file exists (valid or not).
    pub fn exists(&self) -> bool {
        self.slot_path(Slot::A).exists() || self.slot_path(Slot::B).exists()
    }

    fn read_slot(&self, slot: Slot) -> Result<(SlotStatus, Option<Vec<u8>>)> {
        use std::io::Read;
        let file = match fs::File::open(self.slot_path(slot)) {
            Ok(file) => file,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((SlotStatus::Missing, None)),
            Err(e) => return Err(e.into()),
        };
        let max = (HEADER_LEN + MAX_PAYLOAD + HASH_LEN) as u64;
        let meta = file.metadata()?;
        if !meta.is_file() {
            return Err(Error::InvalidInput("slot is not a regular file"));
        }
        if meta.len() > max { return Ok((SlotStatus::Corrupt, None)); }
        let mut bytes = Vec::new();
        file.take(max + 1).read_to_end(&mut bytes)?;
        Ok(match decode_slot(&bytes) {
            Some((generation, payload)) => (SlotStatus::Valid { generation }, Some(payload)),
            None => (SlotStatus::Corrupt, None),
        })
    }

    /// Diagnostic view of both slots.
    pub fn status(&self) -> [(Slot, SlotStatus); 2] {
        [
            (Slot::A, self.read_slot(Slot::A).map_or(SlotStatus::Corrupt, |s| s.0)),
            (Slot::B, self.read_slot(Slot::B).map_or(SlotStatus::Corrupt, |s| s.0)),
        ]
    }

    /// Load the newest intact slot. `Ok(None)` if no slot file exists at all;
    /// `Err(Corrupted)` if slot files exist but none verifies.
    pub fn load(&self) -> Result<Option<Loaded>> {
        let (sa, pa) = self.read_slot(Slot::A)?;
        let (sb, pb) = self.read_slot(Slot::B)?;
        let ga = match sa {
            SlotStatus::Valid { generation } => Some(generation),
            _ => None,
        };
        let gb = match sb {
            SlotStatus::Valid { generation } => Some(generation),
            _ => None,
        };
        match (ga, gb) {
            (None, None) => {
                if sa == SlotStatus::Missing && sb == SlotStatus::Missing {
                    Ok(None)
                } else {
                    Err(Error::Corrupted("no intact vault slot"))
                }
            }
            (Some(a), None) => Ok(Some(Loaded {
                generation: a,
                payload: pa.unwrap_or_default(),
                slot: Slot::A,
                recovered: true,
            })),
            (None, Some(b)) => Ok(Some(Loaded {
                generation: b,
                payload: pb.unwrap_or_default(),
                slot: Slot::B,
                recovered: true,
            })),
            (Some(a), Some(b)) => {
                // Ties (equal generations) prefer A, which is written first.
                if a >= b {
                    Ok(Some(Loaded {
                        generation: a,
                        payload: pa.unwrap_or_default(),
                        slot: Slot::A,
                        recovered: a != b,
                    }))
                } else {
                    Ok(Some(Loaded {
                        generation: b,
                        payload: pb.unwrap_or_default(),
                        slot: Slot::B,
                        recovered: true,
                    }))
                }
            }
        }
    }

    /// Atomically persist `payload` as a new generation; returns it.
    pub fn commit(&self, payload: &[u8]) -> Result<u64> {
        let current = match self.load() {
            Ok(Some(l)) => l.generation,
            Ok(None) | Err(Error::Corrupted(_)) => {
                // Highest generation still readable from any slot, else 0.
                self.status()
                    .iter()
                    .filter_map(|(_, s)| match s {
                        SlotStatus::Valid { generation } => Some(*generation),
                        _ => None,
                    })
                    .max()
                    .unwrap_or(0)
            }
            Err(e) => return Err(e),
        };
        let generation = current
            .checked_add(1)
            .ok_or(Error::InvalidInput("generation overflow"))?;
        let bytes = encode_slot(generation, payload)?;
        self.write_atomic(Slot::A, &bytes)?;
        self.write_atomic(Slot::B, &bytes)?;
        Ok(generation)
    }

    fn write_atomic(&self, slot: Slot, bytes: &[u8]) -> Result<()> {
        let tmp = self.dir.join(TMP_FILE);
        {
            let mut f = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&tmp)?;
            if let Err(error) = f.write_all(bytes).and_then(|_| f.sync_all()) {
                drop(f);
                let _ = fs::remove_file(&tmp);
                return Err(error.into());
            }
        }
        fs::rename(&tmp, self.slot_path(slot)).inspect_err(|_| { let _ = fs::remove_file(&tmp); })?;
        sync_dir(&self.dir);
        Ok(())
    }

    /// A failed second rename must not silently change the password on disk.
    pub(crate) fn rekey(&self, payload: &[u8]) -> Result<u64> {
        let previous = self.load()?.ok_or(Error::NoVault)?;
        let generation = previous.generation.checked_add(1).ok_or(Error::InvalidInput("generation overflow"))?;
        let bytes = encode_slot(generation, payload)?;
        self.write_atomic(Slot::A, &bytes)?;
        if let Err(error) = self.write_atomic(Slot::B, &bytes) {
            let old = encode_slot(previous.generation, &previous.payload)?;
            self.write_atomic(Slot::A, &old)?;
            return Err(error);
        }
        Ok(generation)
    }

    /// Write only one slot (used by tests to simulate a crash between the
    /// A and B renames).
    #[cfg(test)]
    fn write_single(&self, slot: Slot, generation: u64, payload: &[u8]) {
        let bytes = encode_slot(generation, payload).unwrap();
        self.write_atomic(slot, &bytes).unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn empty_directory_has_no_vault() {
        let d = tempdir().unwrap();
        let s = VaultStore::open(d.path()).unwrap();
        assert!(!s.exists());
        assert!(s.load().unwrap().is_none());
    }

    #[test]
    fn commit_and_load_round_trip_increments_generation() {
        let d = tempdir().unwrap();
        let s = VaultStore::open(d.path()).unwrap();
        assert_eq!(s.commit(b"one").unwrap(), 1);
        assert_eq!(s.commit(b"two").unwrap(), 2);
        let l = s.load().unwrap().unwrap();
        assert_eq!(l.generation, 2);
        assert_eq!(l.payload, b"two");
        assert!(!l.recovered);
        assert!(!d.path().join(TMP_FILE).exists());
    }

    #[test]
    fn both_slot_files_are_written() {
        let d = tempdir().unwrap();
        let s = VaultStore::open(d.path()).unwrap();
        s.commit(b"x").unwrap();
        assert!(d.path().join(SLOT_A_FILE).exists());
        assert!(d.path().join(SLOT_B_FILE).exists());
    }

    #[test]
    fn empty_payload_is_valid() {
        let d = tempdir().unwrap();
        let s = VaultStore::open(d.path()).unwrap();
        s.commit(b"").unwrap();
        assert_eq!(s.load().unwrap().unwrap().payload, b"");
    }

    #[test]
    fn corrupt_slot_a_recovers_from_b_and_heals_on_next_commit() {
        let d = tempdir().unwrap();
        let s = VaultStore::open(d.path()).unwrap();
        s.commit(b"good").unwrap();
        let mut bytes = fs::read(s.slot_path(Slot::A)).unwrap();
        bytes[HEADER_LEN] ^= 0xFF;
        fs::write(s.slot_path(Slot::A), bytes).unwrap();

        let l = s.load().unwrap().unwrap();
        assert_eq!(l.payload, b"good");
        assert_eq!(l.slot, Slot::B);
        assert!(l.recovered);

        assert_eq!(s.commit(b"better").unwrap(), 2);
        let healed = s.load().unwrap().unwrap();
        assert!(!healed.recovered);
        assert_eq!(healed.payload, b"better");
    }

    #[test]
    fn crash_between_slot_a_and_b_loads_the_newer_slot() {
        let d = tempdir().unwrap();
        let s = VaultStore::open(d.path()).unwrap();
        s.commit(b"old").unwrap(); // gen 1 in both
        s.write_single(Slot::A, 2, b"new"); // crash before B rename
        let l = s.load().unwrap().unwrap();
        assert_eq!(l.generation, 2);
        assert_eq!(l.payload, b"new");
        assert!(l.recovered);
        // Next commit continues after the highest generation seen.
        assert_eq!(s.commit(b"newer").unwrap(), 3);
    }

    #[test]
    fn stale_tmp_file_is_discarded_on_open() {
        let d = tempdir().unwrap();
        fs::write(d.path().join(TMP_FILE), b"half written garbage").unwrap();
        let s = VaultStore::open(d.path()).unwrap();
        assert!(!d.path().join(TMP_FILE).exists());
        assert!(s.load().unwrap().is_none());
    }

    #[test]
    fn both_slots_corrupt_is_an_error_not_a_panic() {
        let d = tempdir().unwrap();
        let s = VaultStore::open(d.path()).unwrap();
        s.commit(b"data").unwrap();
        fs::write(s.slot_path(Slot::A), b"").unwrap();
        fs::write(s.slot_path(Slot::B), vec![0xAB; 3]).unwrap();
        assert!(matches!(s.load(), Err(Error::Corrupted(_))));
        // A new commit can still overwrite the wreckage.
        assert_eq!(s.commit(b"fresh").unwrap(), 1);
        assert_eq!(s.load().unwrap().unwrap().payload, b"fresh");
    }

    #[test]
    fn hostile_length_field_is_rejected() {
        let mut bytes = encode_slot(1, b"abc").unwrap();
        bytes[13..17].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(decode_slot(&bytes).is_none());
        let truncated = &encode_slot(1, b"abc").unwrap()[..20];
        assert!(decode_slot(truncated).is_none());
    }

    #[test]
    fn oversized_payload_is_refused() {
        // `vec![0; n]` is a lazily-committed calloc, so this stays cheap.
        let too_big = vec![0u8; MAX_PAYLOAD + 1];
        assert!(matches!(
            encode_slot(1, &too_big),
            Err(Error::InvalidInput(_))
        ));
        assert!(MAX_PAYLOAD <= u32::MAX as usize);
    }
}
