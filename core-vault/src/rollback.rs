//! Going back to the version that ran before an update, without losing the vault. An
//! older program cannot read a newer vault format, so the copy made just before the
//! migration takes the vault's place; the newer vault is kept beside it.

use crate::{storage::VaultStore, Error, Result};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};

/// The vault as it was before going back.
pub const BEFORE: &str = "vault_before_rollback.bin";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ran {
    pub version: String,
    /// Vault format of that version.
    pub schema: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct History {
    pub current: Ran,
    pub previous: Option<Ran>,
}

/// Write down that `version` is running and say what ran before it. `unrecorded` is
/// what ran if there is no record at all (releases before this one kept none).
pub fn note_run(file: &Path, version: &str, schema: u32, unrecorded: Option<Ran>) -> History {
    let now = Ran { version: version.into(), schema };
    let known: Option<History> = fs::read(file).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok());
    let history = match known {
        Some(h) if h.current == now => return h,
        Some(h) => History { current: now, previous: Some(h.current) },
        None => History { current: now, previous: unrecorded },
    };
    if let Ok(bytes) = serde_json::to_vec(&history) {
        // Failing to note it only means rollback is not offered.
        let _ = fs::write(file, bytes);
    }
    history
}

/// `previous`, if it really is older than `current`.
pub fn is_older<'a>(previous: &'a Option<Ran>, current: &str) -> Option<&'a Ran> {
    let current = semver::Version::parse(current).ok()?;
    previous.as_ref().filter(|ran| semver::Version::parse(&ran.version).is_ok_and(|v| v.cmp_precedence(&current).is_lt()))
}

/// Make the vault in `dir` readable by a program of format `target`. Says whether
/// anything had to change. Call with the vault closed.
pub fn prepare(dir: &Path, target: u32, current: u32) -> Result<bool> {
    if target >= current {
        return Ok(false);
    }
    let old = fs::read(dir.join(format!("vault_pre_migration_v{target}.bin")))
        .map_err(|_| Error::InvalidInput("there is no copy of the vault in the older format"))?;
    let store = VaultStore::open(dir)?;
    let newer = store.load()?.ok_or(Error::NoVault)?;
    fs::write(dir.join(BEFORE), &newer.payload)?;
    store.commit(&old)?;
    Ok(true)
}

/// Undo [`prepare`] when the older version could not be installed after all.
pub fn undo(dir: &Path) -> Result<()> {
    let newer = fs::read(dir.join(BEFORE))?;
    VaultStore::open(dir)?.commit(&newer)?;
    let _ = fs::remove_file(dir.join(BEFORE));
    Ok(())
}

#[cfg(test)]
mod tests;
