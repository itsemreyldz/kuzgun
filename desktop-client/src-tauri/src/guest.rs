//! A guest session: a KUZGUN of its own that knows nothing of this one and leaves nothing here.
//!
//! It runs as a separate process with a folder of its own under `guest`. Its vault has a random key
//! that is never written down, every page is private, and the engine keeps its files in that folder
//! too. The folder goes when the session ends; what a power cut leaves behind cannot be read and
//! goes at the next start. Only files the guest saved to the download folder stay.
//!
//! It keeps a guest out of the vault, not out of the computer: the Windows account is the same.

use std::{
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

use core_vault::{migrator::AutoLock, Vault};
use parking_lot::Mutex;
use tauri::{AppHandle, State};

use crate::{open_vault, AppState, CmdError, CmdResult, VaultView};

const FLAG: &str = "--guest";
const CLEAN: &str = "--guest-clean";
const ROOT: &str = "guest";
/// Held open for as long as the session runs.
const IN_USE: &str = "in-use";
/// Choices of this computer, not of its user, that a guest meets too.
const CARRIED_OVER: [&str; 3] = [crate::vault_commands::LANGUAGE_FILE, crate::drawing::MARKER, "dpi.on"];

static HOLD: Mutex<Option<File>> = Mutex::new(None);

pub fn requested() -> bool {
    static ASKED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ASKED.get_or_init(|| std::env::args_os().skip(1).any(|a| a == FLAG))
}

fn is_session(path: &Path) -> bool {
    let named = |p: Option<&std::ffi::OsStr>, ok: &dyn Fn(&str) -> bool| p.and_then(|n| n.to_str()).is_some_and(ok);
    named(path.file_name(), &|n| n.len() == 32 && n.bytes().all(|b| b.is_ascii_hexdigit())) && named(path.parent().and_then(Path::file_name), &|n| n == ROOT)
}

fn hold(dir: &Path) -> io::Result<File> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(false);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(0);
    }
    options.open(dir.join(IN_USE))
}

/// A new folder for this session, with the few choices that belong to the computer.
pub fn begin(root: &Path, home: &Path) -> io::Result<PathBuf> {
    let name = u128::from_le_bytes(core_vault::crypto::random_bytes::<16>().map_err(io::Error::other)?);
    let dir = root.join(ROOT).join(format!("{name:032x}"));
    fs::create_dir_all(&dir)?;
    *HOLD.lock() = Some(hold(&dir)?);
    for file in CARRIED_OVER {
        let _ = fs::copy(home.join(file), dir.join(file));
    }
    Ok(dir)
}

/// Remove what sessions that were cut off left behind; running ones are left alone.
pub fn tidy(root: &Path) {
    let Ok(sessions) = fs::read_dir(root.join(ROOT)) else { return };
    for dir in sessions.flatten().map(|e| e.path()).filter(|p| is_session(p)) {
        let fresh = || fs::metadata(&dir).and_then(|m| m.modified()).is_ok_and(|t| SystemTime::now().duration_since(t).unwrap_or_default() < Duration::from_secs(60));
        if !dir.join(IN_USE).exists() && fresh() {
            continue; // being set up at this very moment
        }
        let free = !dir.join(IN_USE).exists() || hold(&dir).is_ok();
        if free {
            let _ = fs::remove_dir_all(&dir);
        }
    }
    // Goes only when nothing is left in it.
    let _ = fs::remove_dir(root.join(ROOT));
}

/// The session is over. The engine lets go of its files only after this process has ended, so a
/// small helper stays a moment to delete them.
pub fn end(state: &AppState) {
    if !state.guest || !is_session(&state.data_dir) {
        return;
    }
    HOLD.lock().take();
    let _ = fs::remove_dir_all(state.data_dir.join("vault"));
    if fs::remove_dir_all(&state.data_dir).is_ok() {
        return;
    }
    if let Ok(exe) = std::env::current_exe() {
        let _ = quiet(std::process::Command::new(exe).arg(CLEAN).arg(&state.data_dir)).spawn();
    }
}

fn quiet(command: &mut std::process::Command) -> &mut std::process::Command {
    use std::process::Stdio;
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
}

/// The helper: returns whether this process was only that.
pub fn cleaned() -> bool {
    let mut arguments = std::env::args_os().skip(1);
    if arguments.next().is_none_or(|a| a != CLEAN) {
        return false;
    }
    let Some(dir) = arguments.next().map(PathBuf::from).filter(|p| is_session(p)) else { return true };
    for _ in 0..80 {
        if !dir.exists() || fs::remove_dir_all(&dir).is_ok() {
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    if let Some(root) = dir.parent() {
        let _ = fs::remove_dir(root);
    }
    true
}

/// What a guest cannot do: open the owner's doors, bring things in from this account, or change the program.
pub fn may_call(command: &str) -> bool {
    const CLOSED: [&str; 13] = [
        "hello_", "shares_", "recovery_", "decoy_", "import_", "sync_", "mesh_", "drop_", "extensions_", "usb_", "update_", "hub_", "usage_",
    ];
    const ALSO: [&str; 9] = [
        "vault_create", "vault_unlock", "vault_change_password", "session_enable", "session_unlock", "app_rollback", "default_apps_open", "guest_start",
        "updater_refresh_filters",
    ];
    // Asking how things stand changes nothing.
    let asks = command.ends_with("_status") || command.ends_with("_list") || command == "drop_inbox";
    asks || !(ALSO.contains(&command) || CLOSED.iter().any(|c| command.starts_with(c)))
}

/// Start a guest session beside this one. The vault may be locked, or not exist yet.
#[tauri::command]
pub async fn guest_start() -> CmdResult<()> {
    let exe = std::env::current_exe().map_err(CmdError::internal)?;
    quiet(std::process::Command::new(exe).arg(FLAG)).spawn().map_err(CmdError::internal)?;
    Ok(())
}

/// The vault of a guest session; its key exists only in this process.
#[tauri::command]
pub async fn guest_open(app: AppHandle, state: State<'_, AppState>) -> CmdResult<VaultView> {
    if !state.guest {
        return Err(CmdError::new("invalid_input", "not a guest session"));
    }
    open_vault(&app, &state, |dir| {
        let mut vault = Vault::create_without_password(dir, |_| Ok(()))?;
        let settings = &mut vault.data_mut().settings;
        settings.launcher = false;
        settings.auto_update = false;
        settings.restore_session = false;
        settings.auto_lock = AutoLock::default();
        vault.save()?;
        Ok(vault)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_session_has_its_own_folder_and_leaves_with_it() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join(crate::drawing::MARKER), "auto").unwrap();
        fs::write(root.path().join("theme.look"), "x").unwrap();
        let dir = begin(root.path(), root.path()).unwrap();
        assert!(is_session(&dir) && dir.join(crate::drawing::MARKER).exists());
        assert!(!dir.join("theme.look").exists(), "nothing of the owner's taste");
        // A running session is not tidied away; one that was cut off is.
        #[cfg(windows)]
        {
            tidy(root.path());
            assert!(dir.exists());
        }
        HOLD.lock().take();
        fs::create_dir_all(root.path().join(ROOT).join("notlar")).unwrap();
        tidy(root.path());
        assert!(!dir.exists());
        assert!(root.path().join(ROOT).join("notlar").exists(), "only what is certainly a session");
    }

    #[test]
    fn only_a_session_folder_is_ever_deleted() {
        for path in ["C:/x/guest", "C:/x/guest/abc", "C:/x/konuk/0123456789abcdef0123456789abcdef", "C:/x/guest/0123456789abcdef0123456789abcdeg"] {
            assert!(!is_session(Path::new(path)), "{path}");
        }
        assert!(is_session(Path::new("C:/x/guest/0123456789abcdef0123456789abcdef")));
    }

    #[test]
    fn a_guest_cannot_reach_the_owners_doors() {
        for command in ["vault_unlock", "usage_open", "usage_to_standard", "hello_unlock", "recovery_restore", "import_sources", "sync_connect", "update_install", "app_rollback", "extensions_install", "session_unlock"] {
            assert!(!may_call(command), "{command}");
        }
        for command in ["guest_open", "vault_lock", "panes_sync", "downloads_list", "download_save", "usage_status", "update_status", "lang_set"] {
            assert!(may_call(command), "{command}");
        }
    }
}
