//! Auto vault lock. Two ways, chosen in Settings (`Settings::auto_lock`):
//!
//! * a time (5 min … 1 h) of no keyboard or mouse use in the whole of Windows: a
//!   single sleeping thread wakes once at the deadline, asks Windows how long the
//!   user has been idle, and either locks or sleeps again for what is left. Nothing
//!   polls and nothing runs while the vault is locked;
//! * "session": the vault opens by itself at the next start, without the password.
//!   The master password is kept next to the vault, sealed by Windows (DPAPI) for the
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
    let Some(limit) = state.with_vault(|v| Ok(limit_ms(v.data().settings.auto_lock))).ok().flatten() else {
        return;
    };
    let app = app.clone();
    std::thread::spawn(move || {
        let mut wait = limit;
        loop {
            std::thread::sleep(Duration::from_millis(wait));
            if GENERATION.load(Ordering::SeqCst) != generation || app.state::<AppState>().vault.lock().is_none() {
                return;
            }
            match verdict(limit, crate::research::idle_ms()) {
                // Through the tray's path: the interface saves its session and locks.
                Verdict::Lock => {
                    let _ = app.emit_to(crate::panes::MAIN_LABEL, "kuzgun://tray", "lock");
                    return;
                }
                Verdict::Wait(ms) => wait = ms,
            }
        }
    });
}

/// After any way of opening or changing the setting: (re)seal the password of a "session"
/// vault when it is known and the vault is the real one; drop the seal for any other choice.
pub fn after_unlock(state: &AppState, password: Option<&[u8]>) {
    if state.decoy_session.load(Ordering::SeqCst) {
        return;
    }
    let (session, dir) = match state.with_vault(|v| Ok((v.data().settings.auto_lock == AutoLock::Session, v.dir().to_path_buf()))) {
        Ok(found) => found,
        Err(_) => return,
    };
    match (session, password) {
        (true, Some(password)) if !dir.join(FILE).exists() => {
            let _ = seal(&dir, password);
        }
        (false, _) => forget(&dir),
        _ => {}
    }
}

/// Seal `password` for this Windows account next to the vault.
pub fn seal(dir: &Path, password: &[u8]) -> Result<(), CmdError> {
    let sealed = dpapi::protect(password).ok_or_else(|| CmdError::new("unsupported", "this computer cannot seal the password"))?;
    fs::write(dir.join(FILE), sealed).map_err(CmdError::internal)
}

/// The sealed password, if this account can open it.
fn unseal(dir: &Path) -> Option<Zeroizing<Vec<u8>>> {
    dpapi::unprotect(&fs::read(dir.join(FILE)).ok()?)
}

/// A manual lock, a password change or leaving "session" ends the sealed copy.
pub fn forget(dir: &Path) {
    let _ = fs::remove_file(dir.join(FILE));
}

/// Turning "session" on asks for the master password again, so that nobody at an
/// unlocked computer can add their own way in.
#[tauri::command]
pub async fn session_enable(state: State<'_, AppState>, password: String) -> CmdResult<()> {
    let password = SecureBytes::from_string(password);
    if state.decoy_session.load(Ordering::SeqCst) {
        // The second vault never opens by itself: it must not give itself away.
        return Err(CoreError::Decrypt.into());
    }
    if !state.with_vault(|v| Ok(v.matches(password.expose())?))? {
        return Err(CoreError::Decrypt.into());
    }
    let dir = state.with_vault(|v| Ok(v.dir().to_path_buf()))?;
    seal(&dir, password.expose())
}

/// At start: open the vault without the password when it was left as a "session".
#[tauri::command]
pub async fn session_unlock(app: AppHandle, state: State<'_, AppState>) -> CmdResult<VaultView> {
    let dir = state.vault_dir();
    if state.vault.lock().is_some() {
        return Err(CmdError::new("not_found", "already open"));
    }
    let Some(password) = tauri::async_runtime::spawn_blocking({
        let dir = dir.clone();
        move || unseal(&dir)
    })
    .await
    .map_err(CmdError::internal)?
    else {
        return Err(CmdError::new("not_found", "no session"));
    };
    crate::hello::superseded();
    state.decoy_session.store(false, Ordering::SeqCst);
    let opened = {
        let password = password.clone();
        open_vault(&app, &state, move |dir| Vault::unlock(dir, &password)).await
    };
    match opened {
        Ok(view) => {
            crate::shred::wipe_all(&app, &state).await;
            after_unlock(&state, None);
            Ok(view)
        }
        Err(e) => {
            // Another account, another computer or a changed password: it can never open again.
            forget(&dir);
            Err(e)
        }
    }
}

#[cfg(windows)]
mod dpapi {
    use windows::Win32::{
        Foundation::{HLOCAL, LocalFree},
        Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB},
    };
    use zeroize::Zeroizing;

    /// Mixed in, so that another program's sealed blobs are not ours.
    const ENTROPY: &[u8] = b"KUZGUN session 1";

    fn blob(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB { cbData: bytes.len() as u32, pbData: bytes.as_ptr().cast_mut() }
    }

    /// Copy out of a blob Windows allocated, and free it.
    ///
    /// SAFETY: `out` was filled by a successful Crypt call (a LocalAlloc'd buffer of `cbData` bytes).
    unsafe fn take(out: CRYPT_INTEGER_BLOB) -> Zeroizing<Vec<u8>> {
        let copy = Zeroizing::new(std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec());
        std::ptr::write_bytes(out.pbData, 0, out.cbData as usize);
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
