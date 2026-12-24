//! "Parmak iziyle aç": after a finger on the sensor (`biometric.rs`), the Windows
//! Hello key unlocks the vault; a PIN alone never does. Off until the user turns it
//! on, and it only ever opens the vault that stored it.

use crate::{open_vault, AppState, CmdError, CmdResult, VaultView};
use core_vault::{memory::SecureBytes, quick_unlock, Error as CoreError, Vault};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};
use tauri::{AppHandle, State};
use zeroize::Zeroizing;

/// Counts the other ways of opening, so a late finger cannot undo their choice.
static OTHER_WAY: AtomicU64 = AtomicU64::new(0);

/// The password (or the recovery parts) is being used: drop a waiting request.
pub fn superseded() {
    OTHER_WAY.fetch_add(1, Ordering::SeqCst);
    #[cfg(windows)]
    crate::biometric::cancel();
}

/// A copy of the master password that only a PIN could open is removed: such a
/// copy may be left from 1.0, which accepted the PIN.
pub fn forget_unusable(dir: &Path) {
    let file = dir.join(quick_unlock::FILE);
    if file.exists() && device::no_sensor() {
        let _ = fs::remove_file(file);
    }
}

#[derive(Serialize)]
pub struct HelloStatus {
    /// This computer has a fingerprint reader and Windows Hello.
    supported: bool,
    enabled: bool,
}

/// The file of the open vault; while locked, of the main one.
fn file(state: &AppState) -> PathBuf {
    let open = state.vault.lock().as_ref().map(|v| v.dir().to_path_buf());
    open.unwrap_or_else(|| state.vault_dir()).join(quick_unlock::FILE)
}

#[cfg(all(windows, not(feature = "e2e")))]
mod device {
    use windows::{
        Security::{
            Credentials::{KeyCredentialCreationOption, KeyCredentialManager, KeyCredentialStatus},
            Cryptography::CryptographicBuffer,
        },
    };
    use windows_core::{Array, HSTRING};
    use zeroize::Zeroizing;

    const NAME: &str = "KUZGUN";

    /// Only a definite "none": a failed query removes nothing.
    pub fn no_sensor() -> bool {
        crate::biometric::sensors() == Some(0)
    }

    pub fn supported() -> bool {
        crate::biometric::sensor_present() && KeyCredentialManager::IsSupportedAsync().and_then(|op| op.join()).unwrap_or(false)
    }

    /// Ask for a finger, then have the Hello key sign `challenge`. `create` sets up
    /// the key on first use.
    pub fn sign(challenge: &[u8], create: bool) -> Option<Zeroizing<Vec<u8>>> {
        // Hello alone would accept the PIN.
        if !crate::biometric::confirm() {
            return None;
        }
        let name = HSTRING::from(NAME);
        let mut found = KeyCredentialManager::OpenAsync(&name).ok()?.join().ok()?;
        if found.Status().ok()? == KeyCredentialStatus::NotFound && create {
            found = KeyCredentialManager::RequestCreateAsync(&name, KeyCredentialCreationOption::FailIfExists)
                .ok()?
                .join()
                .ok()?;
        }
        if found.Status().ok()? != KeyCredentialStatus::Success {
            return None;
        }
        let buffer = CryptographicBuffer::CreateFromByteArray(challenge).ok()?;
        let signed = found.Credential().ok()?.RequestSignAsync(&buffer).ok()?.join().ok()?;
        if signed.Status().ok()? != KeyCredentialStatus::Success {
            return None;
        }
        let mut out = Array::<u8>::new();
        CryptographicBuffer::CopyToByteArray(&signed.Result().ok()?, &mut out).ok()?;
        Some(Zeroizing::new(out.to_vec()))
    }
}

/// Test builds cannot answer a system prompt: a stand-in signs in its place.
#[cfg(feature = "e2e")]
mod device {
    use zeroize::Zeroizing;

    pub fn supported() -> bool {
        true
    }

    pub fn no_sensor() -> bool {
        false
    }

    pub fn sign(challenge: &[u8], _create: bool) -> Option<Zeroizing<Vec<u8>>> {
        Some(Zeroizing::new(challenge.iter().cycle().take(64).copied().collect()))
    }
}

#[cfg(all(not(windows), not(feature = "e2e")))]
mod device {
    use zeroize::Zeroizing;

    pub fn supported() -> bool {
        false
    }

    pub fn no_sensor() -> bool {
        false
    }

    pub fn sign(_challenge: &[u8], _create: bool) -> Option<Zeroizing<Vec<u8>>> {
        None
    }
}

fn refused() -> CmdError {
    CmdError::new("hello_refused", "the fingerprint was not confirmed")
}

async fn sign(challenge: [u8; quick_unlock::CHALLENGE_LEN], create: bool) -> CmdResult<Zeroizing<Vec<u8>>> {
    // The system prompt waits for a person: never on the command thread.
    tauri::async_runtime::spawn_blocking(move || device::sign(&challenge, create))
        .await
        .map_err(CmdError::internal)?
        .ok_or_else(refused)
}

#[tauri::command]
pub async fn hello_status(state: State<'_, AppState>) -> CmdResult<HelloStatus> {
    let enabled = file(&state).exists();
    let supported = tauri::async_runtime::spawn_blocking(device::supported).await.map_err(CmdError::internal)?;
    Ok(HelloStatus { supported, enabled })
}

/// The master password is asked again so that nobody else at an unlocked computer
/// can add their own way in.
#[tauri::command]
pub async fn hello_enable(state: State<'_, AppState>, password: String) -> CmdResult<()> {
    let password = SecureBytes::from_string(password);
    let before = OTHER_WAY.load(Ordering::SeqCst);
    state.with_vault(|v| {
        if v.dir() != state.vault_dir() || !v.matches(password.expose())? {
            return Err(CoreError::Decrypt.into());
        }
        Ok(())
    })?;
    drop(password);
    let challenge = quick_unlock::new_challenge()?;
    let signature = sign(challenge, true).await?;
    state.with_vault(|v| {
        if before != OTHER_WAY.load(Ordering::SeqCst) || v.dir() != state.vault_dir() {
            return Err(refused());
        }
        let stored = v.wrap_device_key(|record| quick_unlock::wrap(&signature, &challenge, record))?;
        crate::autolock::write_credential(&v.dir().join(quick_unlock::FILE), &stored)
    })
}

#[tauri::command]
pub async fn hello_disable(state: State<'_, AppState>) -> CmdResult<()> {
    superseded();
    state.with_vault(|v| {
        let _ = fs::remove_file(v.dir().join(quick_unlock::FILE));
        Ok(())
    })?;
    Ok(())
}

#[tauri::command]
pub async fn hello_unlock(app: AppHandle, state: State<'_, AppState>) -> CmdResult<VaultView> {
    let path = state.vault_dir().join(quick_unlock::FILE);
    let stored = fs::read(&path).map_err(|_| CmdError::new("not_found", "quick unlock is off"))?;
    let before = OTHER_WAY.load(Ordering::SeqCst);
    let signature = sign(quick_unlock::challenge_of(&stored)?, false).await?;
    // Opened another way while the sensor waited (perhaps the second vault): leave it.
    if OTHER_WAY.load(Ordering::SeqCst) != before || state.vault.lock().is_some() {
        return Err(refused());
    }
    // A changed key (new PIN reset, other computer) can never open it again.
    let record = quick_unlock::unwrap(&signature, &stored).inspect_err(|_| {
        let _ = fs::remove_file(&path);
    })?;
    let legacy = std::str::from_utf8(&record).is_ok();
    let out = open_vault(&app, &state, move |dir| Vault::unlock_device(dir, &record, false)).await?;
    if legacy {
        let challenge = quick_unlock::challenge_of(&stored)?;
        let _ = state.with_vault(|v| {
            if v.dir() != state.vault_dir() || before != OTHER_WAY.load(Ordering::SeqCst) {
                return Err(refused());
            }
            let wrapped = v.wrap_device_key(|key| quick_unlock::wrap(&signature, &challenge, key))?;
            crate::autolock::write_credential(&path, &wrapped)
        });
    }
    crate::autolock::after_unlock(&state, true);
    crate::shred::wipe_all(&app, &state).await;
    Ok(out)
}
