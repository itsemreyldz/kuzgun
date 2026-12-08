//! Recovery package commands (`core_vault::recovery`).

use crate::{open_vault, tools, AppState, CmdError, CmdResult, VaultView};
use base64::Engine;
use core_vault::{memory::SecureBytes, recovery, Error as CoreError, Vault};
use std::{fs, path::PathBuf};
use tauri::{AppHandle, State};

/// A package with many document scans can be large; anything bigger is not one.
const MAX_PACKAGE_BYTES: u64 = 900 * 1024 * 1024;
const MAX_PICTURE_BYTES: usize = 60 * 1024 * 1024;

fn write(path: PathBuf, bytes: &[u8]) -> CmdResult<Option<String>> {
    fs::write(&path, bytes).map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(Some(path.display().to_string()))
}

/// The full package as a file the user keeps on a USB stick or elsewhere.
#[tauri::command]
pub async fn recovery_save(app: AppHandle, state: State<'_, AppState>, password: String) -> CmdResult<Option<String>> {
    let password = SecureBytes::from_string(password);
    let sealed = state.with_vault(|v| Ok(recovery::full(v.data(), &v.dir().join("blobs"), password.expose())?))?;
    let Some(path) = tools::pick_save(&app, "KUZGUN-kurtarma.kzr", core_vault::lang::tr("KUZGUN kurtarma paketi"), "kzr").await else {
        return Ok(None);
    };
    write(path, &sealed)
}

/// The compact package hidden inside a PNG picture the user chose.
#[tauri::command]
pub async fn recovery_hide(app: AppHandle, state: State<'_, AppState>, password: String, picture: String) -> CmdResult<Option<String>> {
    if picture.len() > MAX_PICTURE_BYTES / 3 * 4 {
        return Err(CmdError::new("invalid_input", "the picture is too large"));
    }
    let password = SecureBytes::from_string(password);
    let picture = base64::engine::general_purpose::STANDARD.decode(picture).map_err(CmdError::internal)?;
    let sealed = state.with_vault(|v| Ok(recovery::compact(v.data(), password.expose())?))?;
    let hidden = recovery::hide(&picture, &sealed).map_err(|e| match e {
        CoreError::InvalidInput("the picture is too small") => CmdError::new("small_picture", "the picture is too small"),
        other => other.into(),
    })?;
    let Some(path) = tools::pick_save(&app, "duvar-kagidi.png", "PNG", "png").await else { return Ok(None) };
    write(path, &hidden)
}

#[tauri::command]
pub async fn recovery_pick(app: AppHandle) -> Option<String> {
    tools::pick_file(&app, core_vault::lang::tr("Kurtarma paketi"), &["kzr", "png"]).await.map(|p| p.display().to_string())
}

/// Only onto a computer without a vault: nothing existing is ever overwritten.
/// The package password becomes the master password.
#[tauri::command]
pub async fn recovery_restore(app: AppHandle, state: State<'_, AppState>, path: String, password: String) -> CmdResult<VaultView> {
    if Vault::exists(state.vault_dir()) {
        return Err(CmdError::new("already_exists", "this computer already has a vault"));
    }
    let password = SecureBytes::from_string(password);
    let size = fs::metadata(&path).map_err(|e| CmdError::new("io", e.to_string()))?.len();
    if size > MAX_PACKAGE_BYTES {
        return Err(CmdError::new("invalid_input", "this is not a recovery package"));
    }
    let out = open_vault(&app, &state, move |dir| {
        // Opened completely before anything is created, so a wrong password leaves no trace.
        let restored = recovery::open(&fs::read(path)?, password.expose())?;
        let mut vault = Vault::create(dir.clone(), password.expose())?;
        let blobs = dir.join("blobs");
        if !restored.files.is_empty() {
            fs::create_dir_all(&blobs)?;
        }
        for (name, contents) in restored.files {
            fs::write(blobs.join(name), contents)?;
        }
        *vault.data_mut() = restored.data;
        vault.save()?;
        Ok(vault)
    })
    .await?;
    crate::shred::wipe_all(&app, &state).await;
    Ok(out)
}
