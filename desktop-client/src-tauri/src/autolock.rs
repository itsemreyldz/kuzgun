//! Auto vault lock. Two ways, chosen in Settings (`Settings::auto_lock`):
//!
//! * a time (5 min … 1 h) of no keyboard or mouse use in the whole of Windows: a
//!   single sleeping thread wakes once at the deadline, asks Windows how long the
//!   user has been idle, and either locks or sleeps again for what is left. Nothing
//!   polls and nothing runs while the vault is locked;
//! * "session": the vault opens by itself at the next start, without the password.
//!   A vault-specific key is kept next to the vault, sealed by Windows (DPAPI) for the
//!   signed-in account: whoever is signed in as this user can open the vault, which is
//!   what the user asked for. A manual lock deletes it, so the password is asked once.

use crate::{open_vault, AppState, CmdError, CmdResult, VaultView};
use core_vault::{memory::SecureBytes, migrator::AutoLock, Error as CoreError, Vault};
use std::{
    fs,
    path::Path,
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use zeroize::Zeroizing;

/// The sealed master password of a "session" vault.
pub const FILE: &str = "session.bin";
const REVOKED: &str = "session.revoked";

/// Which sleeping thread is the current one; a newer arming retires the older.
static GENERATION: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, PartialEq, Eq)]
enum Verdict {
    Lock,
    /// Idle for less than the limit: look again in this many milliseconds.
    Wait(u64),
}

fn verdict(limit_ms: u64, idle_ms: u64) -> Verdict {
    if idle_ms >= limit_ms {
        Verdict::Lock
    } else {
        Verdict::Wait(limit_ms - idle_ms)
    }
}

/// How long the user has been away; test builds can shorten the limits.
fn limit_ms(mode: AutoLock) -> Option<u64> {
    #[cfg(feature = "e2e")]
    if let Some(ms) = std::env::var("KUZGUN_E2E_IDLE_LOCK_MS").ok().and_then(|v| v.parse::<u64>().ok()) {
        return mode.idle_ms().map(|_| ms);
    }
    mode.idle_ms()
}

/// Stop waiting (the vault is locked, or the setting changed).
pub fn stop() {
    GENERATION.fetch_add(1, Ordering::SeqCst);
}

/// Wait for the open vault's time, if it has one.
pub fn rearm(app: &AppHandle) {
    stop();
    let generation = GENERATION.load(Ordering::SeqCst);
    let state = app.state::<AppState>();
    // A vault that opens by itself gains nothing from closing by itself.
    let Some(limit) = state.with_vault(|v| Ok((!crate::usage::is_standard(v.dir())).then(|| limit_ms(v.data().settings.auto_lock)).flatten())).ok().flatten() else {
        return;
    };
    let app = app.clone();
    std::thread::spawn(move || {
        let mut wait = limit;
        loop {
            std::thread::sleep(Duration::from_millis(wait));
            if GENERATION.load(Ordering::SeqCst) != generation {
                return;
            }
            match verdict(limit, crate::research::idle_ms()) {
                // Through the tray's path: the interface saves its session and locks.
                Verdict::Lock => {
                    let _ = app.emit_to(crate::panes::MAIN_LABEL, "kuzgun://tray", "lock");
                    // The renderer may be frozen. Give it time to flush, then enforce the lock natively.
                    std::thread::sleep(Duration::from_secs(2));
                    if GENERATION.load(Ordering::SeqCst) == generation {
                        crate::vault_commands::vault_lock(app.clone(), app.state::<AppState>());
                    }
                    return;
                }
                Verdict::Wait(ms) => wait = ms,
            }
        }
    });
}

/// Write ciphertext only. A failed replacement leaves the previous file intact.
pub(crate) fn write_credential(path: &Path, bytes: &[u8]) -> CmdResult<()> {
    use std::io::Write;
    let suffix = u128::from_le_bytes(core_vault::crypto::random_bytes::<16>()?);
    let tmp = path.with_extension(format!("{suffix:032x}.tmp"));
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)
        .map_err(|_| CmdError::new("io", "cannot create credential"))?;
    let result = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    result.and_then(|_| fs::rename(&tmp, path)).map_err(|_| {
        let _ = fs::remove_file(tmp);
        CmdError::new("io", "cannot commit credential")
    })
}

fn seal(vault: &Vault) -> CmdResult<()> {
    let sealed = vault.wrap_device_key(dpapi::protect)
        .ok_or_else(|| CmdError::new("unsupported", "device protection unavailable"))?;
    write_credential(&vault.dir().join(FILE), &sealed)?;
    match fs::remove_file(vault.dir().join(REVOKED)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(CmdError::new("io", "cannot activate session")),
    }
}

fn unseal(dir: &Path) -> Option<Zeroizing<Vec<u8>>> {
    use std::io::Read;
    if dir.join(REVOKED).try_exists().ok()? { return None; }
    let file = fs::File::open(dir.join(FILE)).ok()?;
    let mut data = Vec::new();
    file.take(65537).read_to_end(&mut data).ok()?;
    if data.is_empty() || data.len() > 65536 { return None; }
    dpapi::unprotect(&data)
}

pub fn forget(dir: &Path) {
    // A sharing violation must not silently restore a manually locked session.
    if let Err(e) = fs::remove_file(dir.join(FILE)) {
        if e.kind() != std::io::ErrorKind::NotFound {
            let marker = dir.join(REVOKED);
            if let Ok(file) = fs::OpenOptions::new().create_new(true).write(true).open(marker) {
                let _ = file.sync_all();
            }
        }
    }
}

/// Refresh on authenticated entry, never on an ordinary settings change.
pub fn after_unlock(state: &AppState, refresh: bool) {
    let _ = state.with_vault(|v| {
        if v.dir() != state.vault_dir() { return Ok(()); }
        if v.data().settings.auto_lock != AutoLock::Session || crate::usage::is_standard(v.dir()) || (refresh && seal(v).is_err()) {
            forget(v.dir());
        }
        Ok(())
    });
}

#[tauri::command]
pub async fn session_enable(state: State<'_, AppState>, password: String) -> CmdResult<()> {
    let password = SecureBytes::from_string(password);
    state.with_vault(|v| {
        if v.dir() != state.vault_dir() || !v.matches(password.expose())? {
            return Err(CoreError::Decrypt.into());
        }
        seal(v)
    })
}

#[tauri::command]
pub async fn session_unlock(app: AppHandle, state: State<'_, AppState>) -> CmdResult<VaultView> {
    if state.vault_epoch.load(Ordering::SeqCst) != 0 { return Err(CmdError::locked()); }
    let out = open_vault(&app, &state, move |dir| {
        let record = unseal(&dir).ok_or(CoreError::NoVault)?;
        Vault::unlock_device(dir, &record, true)
    }).await?;
    crate::hello::superseded();
    after_unlock(&state, true);
    crate::shred::wipe_all(&app, &state).await;
    Ok(out)
}

pub(crate) use dpapi::{protect, unprotect};

#[cfg(windows)]
mod dpapi {
    use windows::Win32::{
        Foundation::{HLOCAL, LocalFree},
        Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB},
    };
    use zeroize::{Zeroize, Zeroizing};

    /// Mixed in, so that another program's sealed blobs are not ours.
    const ENTROPY: &[u8] = b"KUZGUN session 1";

    fn blob(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB { cbData: bytes.len() as u32, pbData: bytes.as_ptr().cast_mut() }
    }

    /// Copy out of a blob Windows allocated, and free it.
    ///
    /// SAFETY: `out` was filled by a successful Crypt call (a LocalAlloc'd buffer of `cbData` bytes).
    unsafe fn take(out: CRYPT_INTEGER_BLOB) -> Zeroizing<Vec<u8>> {
        if out.pbData.is_null() { return Zeroizing::new(Vec::new()); }
        let copy = Zeroizing::new(std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec());
        std::slice::from_raw_parts_mut(out.pbData, out.cbData as usize).zeroize();
        let _ = LocalFree(Some(HLOCAL(out.pbData.cast())));
        copy
    }

    pub fn protect(plain: &[u8]) -> Option<Vec<u8>> {
        let (input, entropy) = (blob(plain), blob(ENTROPY));
        let mut out = CRYPT_INTEGER_BLOB::default();
        // SAFETY: both input blobs point at live slices; `out` is filled on success.
        unsafe { CryptProtectData(&input, None, Some(&entropy), None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out).ok()? };
        // SAFETY: the call succeeded.
        Some(unsafe { take(out) }.to_vec())
    }

    pub fn unprotect(sealed: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
        let (input, entropy) = (blob(sealed), blob(ENTROPY));
        let mut out = CRYPT_INTEGER_BLOB::default();
        // SAFETY: as above.
        unsafe { CryptUnprotectData(&input, None, Some(&entropy), None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out).ok()? };
        // SAFETY: the call succeeded.
        Some(unsafe { take(out) })
    }
}

#[cfg(not(windows))]
mod dpapi {
    use zeroize::Zeroizing;

    pub fn protect(_: &[u8]) -> Option<Vec<u8>> {
        None
    }

    pub fn unprotect(_: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
        None
    }
}

#[cfg(test)]
mod tests;
