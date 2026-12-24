//! The user's own picture for the new tab page. The interface has already redrawn it (smaller, without
//! metadata); here it is encrypted beside the vault, like a document, and decrypted only into memory.

use crate::{vault_commands::off_main, view, AppState, CmdError, CmdResult, VaultView};
use base64::Engine;
use core_vault::{blobs, migrator::VaultData, recovery::BLOBS};
use tauri::{ipc::Response, AppHandle};

const MAX_BYTES: usize = 8 * 1024 * 1024;

fn is_jpeg(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0xFF, 0xD8, 0xFF])
}

fn replace(data: &mut VaultData, with: Option<blobs::BlobRef>) -> Option<String> {
    std::mem::replace(&mut data.own_wallpaper, with).map(|old| old.id.clone())
}

#[tauri::command]
pub async fn wallpaper_set(app: AppHandle, data: String) -> CmdResult<VaultView> {
    if data.len() > MAX_BYTES / 3 * 4 + 4 {
        return Err(CmdError::new("invalid_input", "the picture is too large"));
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(CmdError::internal)?;
    if !is_jpeg(&bytes) {
        return Err(CmdError::new("invalid_input", "not a picture"));
    }
    off_main(&app, move |state| {
        state.with_vault(|v| {
            let dir = v.dir().join(BLOBS);
            let blob = blobs::seal(&dir, &bytes)?;
            let id = blob.id.clone();
            let old = replace(v.data_mut(), Some(blob));
            // A file the vault does not know about would stay on disk for ever.
            v.save().inspect_err(|_| blobs::remove(&dir, &id))?;
            if let Some(old) = old {
                blobs::remove(&dir, &old);
            }
            Ok(view(v))
        })
    })
    .await
}

/// The picture as bytes; the interface shows it from memory.
#[tauri::command]
pub async fn wallpaper_read(app: AppHandle) -> CmdResult<Response> {
    off_main(&app, |state: &AppState| {
        let (blob, dir) = state.with_vault(|v| Ok((v.data().own_wallpaper.clone(), v.dir().join(BLOBS))))?;
        let blob = blob.ok_or_else(|| CmdError::new("invalid_input", "no picture is stored"))?;
        Ok(Response::new(blobs::open(&dir, &blob)?.to_vec()))
    })
    .await
}

#[tauri::command]
pub async fn wallpaper_remove(app: AppHandle) -> CmdResult<VaultView> {
    off_main(&app, |state| {
        state.with_vault(|v| {
            let old = replace(v.data_mut(), None);
            if v.data().theme.wallpaper.id == "own" {
                let mut theme = v.data().theme.clone();
                theme.wallpaper.id.clear();
                core_vault::library::apply_theme(v.data_mut(), theme, crate::now_ms());
            }
            v.save()?;
            if let Some(old) = old {
                blobs::remove(&v.dir().join(BLOBS), &old);
            }
            Ok(view(v))
        })
    })
    .await
}
