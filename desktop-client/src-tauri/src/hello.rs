//! "Parmak izi veya yüzle aç": Windows Hello unlocks the vault. Off until the user
//! turns it on, and it only ever opens the vault that stored it.

use crate::{open_vault, AppState, CmdError, CmdResult, VaultView};
use core_vault::{memory::SecureBytes, quick_unlock, Error as CoreError, Vault};
use serde::Serialize;
use std::{fs, path::PathBuf, sync::atomic::Ordering};
use tauri::{AppHandle, State};
use zeroize::Zeroizing;

#[derive(Serialize)]
pub struct HelloStatus {
    /// This computer has a PIN, fingerprint or face sign-in set up.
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

    pub fn supported() -> bool {
        KeyCredentialManager::IsSupportedAsync().and_then(|op| op.join()).unwrap_or(false)
    }

    /// Ask the user to prove who they are and sign `challenge`. `create` sets up
    /// the key on first use.
    pub fn sign(challenge: &[u8], create: bool) -> Option<Zeroizing<Vec<u8>>> {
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

    pub fn sign(_challenge: &[u8], _create: bool) -> Option<Zeroizing<Vec<u8>>> {
        None
    }
}

fn refused() -> CmdError {
    CmdError::new("hello_refused", "Windows Hello did not confirm")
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
    if !state.with_vault(|v| Ok(v.matches(password.expose())?))? {
        return Err(CoreError::Decrypt.into());
    }
    let challenge = quick_unlock::new_challenge()?;
    let signature = sign(challenge, true).await?;
    let stored = quick_unlock::wrap(&signature, &challenge, password.expose())?;
    fs::write(file(&state), stored).map_err(CmdError::internal)?;
    Ok(())
}

#[tauri::command]
pub async fn hello_disable(state: State<'_, AppState>) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    let _ = fs::remove_file(file(&state));
    Ok(())
}

#[tauri::command]
pub async fn hello_unlock(app: AppHandle, state: State<'_, AppState>) -> CmdResult<VaultView> {
    let path = state.vault_dir().join(quick_unlock::FILE);
    let stored = fs::read(&path).map_err(|_| CmdError::new("not_found", "quick unlock is off"))?;
    let signature = sign(quick_unlock::challenge_of(&stored)?, false).await?;
    // A changed key (new PIN reset, other computer) can never open it again.
    let password = quick_unlock::unwrap(&signature, &stored).inspect_err(|_| {
        let _ = fs::remove_file(&path);
    })?;
    state.decoy_session.store(false, Ordering::SeqCst);
    let out = open_vault(&app, &state, move |dir| Vault::unlock(dir, &password)).await?;
    crate::shred::wipe_all(&app, &state).await;
    Ok(out)
}
