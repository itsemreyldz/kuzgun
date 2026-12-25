//! Split-key emergency recovery commands (`core_vault::shares`).

use crate::{open_vault, AppState, CmdError, CmdResult, VaultView};
use core_vault::{memory::SecureBytes, quick_unlock, shares, Error as CoreError, Vault};
use serde::Serialize;
use std::{fs, path::Path};
use tauri::{AppHandle, State};

#[derive(Serialize)]
pub struct SharesStatus {
    needed: u8,
    total: u8,
}

/// Files that keep the master password in another form: stale once it changes.
pub(crate) fn forget_password_copies(dir: &Path) {
    let _ = fs::remove_file(dir.join(shares::FILE));
    let _ = fs::remove_file(dir.join(quick_unlock::FILE));
    crate::autolock::forget(dir);
    crate::usage::forget(dir);
}

/// Of the open vault, or of the main one while locked.
fn folder(state: &AppState) -> std::path::PathBuf {
    let open = state.vault.lock().as_ref().map(|v| v.dir().to_path_buf());
    open.unwrap_or_else(|| state.vault_dir())
}

#[tauri::command]
pub fn shares_status(state: State<'_, AppState>) -> Option<SharesStatus> {
    let file = fs::read(folder(&state).join(shares::FILE)).ok()?;
    shares::info(&file).ok().map(|(needed, total)| SharesStatus { needed, total })
}

/// The master password is asked again so that nobody else at an unlocked computer
/// can add their own way in.
#[tauri::command]
pub async fn shares_create(state: State<'_, AppState>, password: String, needed: u8, total: u8) -> CmdResult<Vec<String>> {
    let password = SecureBytes::from_string(password);
    state.with_vault(|v| {
        if !v.matches(password.expose())? { return Err(CoreError::Decrypt.into()); }
        let made = shares::split(password.expose(), needed, total)?;
        crate::autolock::write_credential(&v.dir().join(shares::FILE), &made.file)?;
        Ok(made.shares.iter().map(|s| s.to_string()).collect())
    })
}

#[tauri::command]
pub async fn shares_remove(app: tauri::AppHandle) -> CmdResult<()> {
    crate::vault_commands::off_main(&app, |state| {
        state.with_vault(|v| {
            let _ = fs::remove_file(v.dir().join(shares::FILE));
            Ok(())
        })?;
        Ok(())
    })
    .await
}

fn explain(error: CoreError) -> CmdError {
    match error {
        CoreError::InvalidInput(shares::MISTYPED) => CmdError::new("share_typo", shares::MISTYPED),
        CoreError::InvalidInput(shares::OTHER_SET) => CmdError::new("share_set", shares::OTHER_SET),
        CoreError::InvalidInput(shares::TOO_FEW) => CmdError::new("share_few", shares::TOO_FEW),
        other => other.into(),
    }
}

/// Open the main vault with the parts and give it a new password. The parts that were
/// used, and everything else that held the old password, stop working.
#[tauri::command]
pub async fn shares_recover(app: AppHandle, state: State<'_, AppState>, parts: Vec<String>, new_password: String) -> CmdResult<VaultView> {
    let parts = zeroize::Zeroizing::new(parts);
    let new_password = SecureBytes::from_string(new_password);
    crate::hello::superseded();
    if new_password.expose().is_empty() || parts.len() > usize::from(shares::MAX_SHARES) {
        return Err(CmdError::new("invalid_input", "unusable input"));
    }
    let dir = state.vault_dir();
    let file = fs::read(dir.join(shares::FILE)).map_err(|_| CmdError::new("not_found", "no recovery parts were made"))?;
    let old = {
        let typed: Vec<&str> = parts.iter().map(String::as_str).collect();
        shares::join(&file, &typed).map_err(explain)?
    };
    let out = open_vault(&app, &state, move |dir| {
        let mut vault = Vault::unlock(dir.clone(), &old)?;
        vault.change_password(new_password.expose())?;
        forget_password_copies(&dir);
        Ok(vault)
    })
    .await?;
    crate::shred::wipe_all(&app, &state).await;
    Ok(out)
}
