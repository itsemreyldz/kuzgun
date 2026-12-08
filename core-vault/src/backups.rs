//! Rotating snapshots of the vault: what is restored when neither slot can be read.
//! Taken when the vault has just been opened or saved successfully; there is no timer.

use crate::{storage, Result};
use std::{
    fs,
    path::{Path, PathBuf},
};

pub const DIR: &str = "backups";
pub const KEEP: usize = 5;
/// A new snapshot once the newest is this old.
pub const GAP_MS: u64 = 12 * 60 * 60 * 1000;
const PRE_MIGRATION: &str = "vault_pre_migration_v";

fn taken_at(path: &Path) -> Option<u64> {
    path.file_name()?.to_str()?.strip_prefix("vault-")?.strip_suffix(".bin")?.parse().ok()
}

/// `(moment, file)`, newest first.
pub fn list(vault_dir: &Path) -> Vec<(u64, PathBuf)> {
    let Ok(entries) = fs::read_dir(vault_dir.join(DIR)) else { return Vec::new() };
    let mut out: Vec<(u64, PathBuf)> = entries.flatten().filter_map(|e| taken_at(&e.path()).map(|at| (at, e.path()))).collect();
    out.sort_by_key(|(at, _)| std::cmp::Reverse(*at));
    out
}

/// Keep the sealed vault as it is now, and drop what is beyond the newest [`KEEP`].
pub fn keep(vault_dir: &Path, sealed: &[u8], now_ms: u64) -> Result<()> {
    let folder = vault_dir.join(DIR);
    fs::create_dir_all(&folder)?;
    let target = folder.join(format!("vault-{now_ms:013}.bin"));
    let temporary = target.with_extension("tmp");
    fs::write(&temporary, storage::frame(now_ms, sealed)?)?;
    fs::rename(&temporary, &target)?;
    for (_, old) in list(vault_dir).into_iter().skip(KEEP) {
        let _ = fs::remove_file(old);
    }
    Ok(())
}

/// The sealed vault in a snapshot file, if the file is whole.
pub fn read(path: &Path) -> Option<Vec<u8>> {
    storage::unframe(&fs::read(path).ok()?).map(|(_, sealed)| sealed)
}

/// Remove every older copy of the vault: snapshots, the pre-migration and rollback ones.
pub fn forget(vault_dir: &Path) {
    let _ = fs::remove_dir_all(vault_dir.join(DIR));
    let Ok(entries) = fs::read_dir(vault_dir) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_string_lossy().starts_with(PRE_MIGRATION) || name == crate::rollback::BEFORE {
            let _ = fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests;
