//! How the vault is opened on this computer (Ayarlar › Gizlilik ve güvenlik › Kullanım modu).
//!
//! * **Standart:** KUZGUN opens by itself. The vault stays encrypted; its key lies beside it in
//!   `device.bin`, sealed by Windows for the signed-in account. Whoever uses that account can use
//!   the browser, and the interface says so.
//! * **Korumalı:** the master password, Windows Hello and the automatic lock, as before 3.0.2.
//!
//! The mode is not a setting that could disagree with the files: it is Standart exactly when
//! `device.bin` belongs to the key the vault has now (`core_vault::device_key`). Every change is
//! one atomic step, so a power cut leaves the old mode or the new one. Going to Korumalı always
//! gives the vault a new key, which makes every copy of the old one worthless.

use core_vault::{device_key, memory::SecureBytes, Error as CoreError, Vault};
use serde::Serialize;
use std::{fs, path::Path};
use tauri::{AppHandle, State};

use crate::{autolock, open_vault, shares, vault_commands, AppState, CmdError, CmdResult, VaultView};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Standard,
    Protected,
    Guest,
}

#[derive(Serialize)]
pub struct Usage {
    mode: Mode,
    /// Opening without a password is possible here: not on a copy that is carried about.
    offered: bool,
    /// The vault can also be opened with a master password.
    has_password: bool,
    has_code: bool,
}

/// Whether the vault in `dir` has a key kept for this computer.
pub fn is_standard(dir: &Path) -> bool {
    device_key::current(dir, device_key::FILE).is_some()
}

/// A stick is used on many computers and by many accounts; the key would fit only one.
fn offered(state: &AppState) -> bool {
    cfg!(windows) && !carried(state)
}

fn carried(state: &AppState) -> bool {
    // The test copies are portable; those that try this mode say so.
    #[cfg(feature = "e2e")]
    if std::env::var_os("KUZGUN_E2E_STANDARD").is_some() {
        return false;
    }
    state.portable
}

fn no_seal() -> CmdError {
    CmdError::new("device_key", "Windows did not open the key of this computer")
}

/// Seal the open vault's key for this account, and make sure that it comes back.
fn keep(vault: &Vault) -> Result<(), CoreError> {
    let refused = || CoreError::InvalidInput("the device key cannot be sealed");
    let sealed = vault.wrap_device_key(autolock::protect).ok_or_else(refused)?;
    let back = autolock::unprotect(&sealed).ok_or_else(refused)?;
    if !vault.wrap_device_key(|record| *record == back[..]) {
        return Err(refused());
    }
    let path = vault.dir().join(device_key::FILE);
    autolock::write_credential(&path, &vault.frame(&sealed)).map_err(|_| CoreError::Io(std::io::Error::other("cannot keep the device key")))
}

/// The files that open the vault without its password.
pub fn forget(dir: &Path) {
    for name in [device_key::FILE, device_key::CODE_FILE] {
        let _ = fs::remove_file(dir.join(name));
    }
}

fn unseal(dir: &Path) -> Option<zeroize::Zeroizing<Vec<u8>>> {
    autolock::unprotect(&device_key::current(dir, device_key::FILE)?)
}

/// The password opened a vault whose device key this Windows account cannot use (the folder came
/// from another account or computer). The new account has to be allowed anew, by the user.
pub fn settle(state: &AppState) {
    let dir = state.vault_dir();
    if !state.decoy_session.load(std::sync::atomic::Ordering::SeqCst) && is_standard(&dir) && unseal(&dir).is_none() {
        let _ = fs::remove_file(dir.join(device_key::FILE));
    }
}

fn usage(state: &AppState) -> Usage {
    if state.guest {
        return Usage { mode: Mode::Guest, offered: false, has_password: false, has_code: false };
    }
    let dir = state.vault_dir();
    // The second vault must not look different from an ordinary one.
    if state.decoy_session.load(std::sync::atomic::Ordering::SeqCst) {
        return Usage { mode: Mode::Protected, offered: offered(state), has_password: true, has_code: false };
    }
    let has_password = device_key::has_password(&dir).unwrap_or(true);
    let mode = if is_standard(&dir) || !has_password { Mode::Standard } else { Mode::Protected };
    Usage { mode, offered: offered(state), has_password, has_code: device_key::current(&dir, device_key::CODE_FILE).is_some() }
}

#[tauri::command]
pub async fn usage_status(state: State<'_, AppState>) -> CmdResult<Usage> {
    Ok(usage(&state))
}

/// The first run: a vault that opens by itself.
#[tauri::command]
pub async fn usage_create(app: AppHandle, state: State<'_, AppState>) -> CmdResult<VaultView> {
    if !offered(&state) {
        return Err(CmdError::new("portable", "a portable copy needs a password"));
    }
    open_vault(&app, &state, |dir| Vault::create_without_password(dir, keep)).await
}

/// Open the vault with this computer's key.
#[tauri::command]
pub async fn usage_open(app: AppHandle, state: State<'_, AppState>) -> CmdResult<VaultView> {
    if carried(&state) {
        return Err(no_seal());
    }
    let record = unseal(&state.vault_dir()).ok_or_else(no_seal)?;
    let out = open_vault(&app, &state, move |dir| Vault::unlock_owner(dir, &record)).await?;
    crate::hello::superseded();
    crate::shred::wipe_all(&app, &state).await;
    Ok(out)
}

/// Korumalı → Standart. The password goes on working: it is the way back when the account changes.
#[tauri::command]
pub async fn usage_to_standard(app: AppHandle, state: State<'_, AppState>, password: String) -> CmdResult<Usage> {
    let password = SecureBytes::from_string(password);
    if !offered(&state) {
        return Err(CmdError::new("portable", "a portable copy needs a password"));
    }
    vault_commands::off_main(&app, move |state| {
        state.with_vault(|v| {
            if v.dir() != state.vault_dir() || (v.has_password() && !v.matches(password.expose())?) {
                return Err(CoreError::Decrypt.into());
            }
            keep(v)?;
            autolock::forget(v.dir());
            Ok(())
        })?;
        Ok(usage(state))
    })
    .await
    .inspect(|_| autolock::rearm(&app))
}

/// Standart → Korumalı: a password and a new key. The same password may be chosen again.
#[tauri::command]
pub async fn usage_to_protected(app: AppHandle, state: State<'_, AppState>, password: String) -> CmdResult<VaultView> {
    let out = vault_commands::rekey(&state, SecureBytes::from_string(password), false).await?;
    autolock::rearm(&app);
    Ok(out)
}

/// A recovery code for a vault that opens by itself. An earlier code stops working.
#[tauri::command]
pub async fn usage_code(state: State<'_, AppState>) -> CmdResult<String> {
    state.with_vault(|v| {
        if v.dir() != state.vault_dir() || !is_standard(v.dir()) {
            return Err(CoreError::Decrypt.into());
        }
        let (file, code) = v.recovery_code()?;
        autolock::write_credential(&v.dir().join(device_key::CODE_FILE), &file)?;
        Ok(code.to_string())
    })
}

/// Open the vault with the recovery code: another Windows account or another computer. From then
/// on it opens by itself here, or, with `new_password`, only with that password.
#[tauri::command]
pub async fn usage_recover(app: AppHandle, state: State<'_, AppState>, code: String, new_password: Option<String>) -> CmdResult<VaultView> {
    let code = zeroize::Zeroizing::new(code);
    let password = new_password.map(SecureBytes::from_string);
    if password.is_none() && !offered(&state) {
        return Err(CmdError::new("portable", "a portable copy needs a password"));
    }
    crate::hello::superseded();
    let out = open_vault(&app, &state, move |dir| {
        let mut vault = device_key::unlock_with_code(&dir, &code)?;
        match password {
            Some(password) => {
                vault.change_password(password.expose())?;
                shares::forget_password_copies(&dir);
            }
            None => keep(&vault)?,
        }
        Ok(vault)
    })
    .await
    .map_err(|e| if e.message.contains(device_key::MISTYPED) { CmdError::new("code_typo", e.message) } else { e })?;
    crate::shred::wipe_all(&app, &state).await;
    Ok(out)
}

/// A vault that nothing here can open: no password, and Windows does not give its key. It is moved
/// aside, never deleted, so that KUZGUN can be used again; its account or recovery code still opens it.
#[tauri::command]
pub async fn usage_set_aside(state: State<'_, AppState>) -> CmdResult<()> {
    let dir = state.vault_dir();
    let shut = state.vault.lock().is_none() && device_key::has_password(&dir) == Some(false) && unseal(&dir).is_none();
    if state.guest || !shut {
        return Err(CmdError::new("invalid_input", "this vault can still be opened"));
    }
    set_aside(&dir).map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(())
}

fn set_aside(dir: &Path) -> std::io::Result<std::path::PathBuf> {
    let name = dir.file_name().unwrap_or_default().to_string_lossy();
    let free = (1..1000).map(|n| dir.with_file_name(format!("{name}-kenarda-{n}"))).find(|p| !p.exists());
    let to = free.ok_or_else(|| std::io::Error::other("too many vaults were set aside"))?;
    fs::rename(dir, &to)?;
    Ok(to)
}

/// After the vault got a new key while it was in Standart: the computer's copy follows.
pub(crate) fn follow(vault: &Vault) -> Result<(), CoreError> {
    keep(vault)
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn the_computers_key_opens_the_vault_until_a_password_is_set() {
        let dir = tempfile::tempdir().unwrap();
        let mut v = Vault::create_without_password(dir.path(), keep).unwrap();
        assert!(is_standard(dir.path()));
        let raw = fs::read(dir.path().join(device_key::FILE)).unwrap();
        assert!(v.wrap_device_key(|record| !raw.windows(16).any(|w| w == &record[4..20])), "the key is not lying about");
        assert!(Vault::unlock_owner(dir.path(), &unseal(dir.path()).unwrap()).is_ok());
        v.change_password(b"bir parola").unwrap();
        assert!(!is_standard(dir.path()) && unseal(dir.path()).is_none());
        follow(&v).unwrap();
        assert!(is_standard(dir.path()));
        shares::forget_password_copies(dir.path());
        assert!(!dir.path().join(device_key::FILE).exists());
    }

    #[test]
    fn a_vault_set_aside_is_kept_whole() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("vault");
        let made = Vault::create_without_password(&dir, keep).unwrap();
        drop(made);
        let first = set_aside(&dir).unwrap();
        assert!(!dir.exists() && Vault::unlock_owner(&first, &unseal(&first).unwrap()).is_ok());
        drop(Vault::create_without_password(&dir, keep).unwrap());
        assert_ne!(set_aside(&dir).unwrap(), first);
    }

    #[test]
    fn a_seal_of_another_account_does_not_open() {
        let dir = tempfile::tempdir().unwrap();
        let v = Vault::create_without_password(dir.path(), keep).unwrap();
        // What another account's Windows would have written: well formed, but not ours.
        let mut file = fs::read(dir.path().join(device_key::FILE)).unwrap();
        let last = file.len() - 40;
        file[last] ^= 1;
        fs::write(dir.path().join(device_key::FILE), file).unwrap();
        assert!(is_standard(dir.path()), "the file belongs to this vault");
        assert!(unseal(dir.path()).is_none());
        keep(&v).unwrap();
        assert!(unseal(dir.path()).is_some());
    }
}
