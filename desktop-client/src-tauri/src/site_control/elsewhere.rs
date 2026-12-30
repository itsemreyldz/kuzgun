//! The same address in another browser of this computer, when a site will not work here. Only the address goes: no
//! cookie, no sign-in. The browser is chosen by name from those Windows knows, and never KUZGUN itself, so that
//! being the default browser cannot send a page round in circles.

use crate::{CmdError, CmdResult};
use std::path::{Path, PathBuf};
use tauri::Url;

/// The program in a registered open command: `"C:\…\msedge.exe" --flag` or a bare path.
fn program_in(command: &str) -> Option<PathBuf> {
    let command = command.trim();
    let path = match command.strip_prefix('"') {
        Some(rest) => rest.split('"').next()?,
        None => command.get(..command.to_ascii_lowercase().find(".exe")? + 4)?,
    };
    let path = PathBuf::from(path);
    (path.is_absolute() && path.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe"))).then_some(path)
}

/// KUZGUN itself, and Internet Explorer, which Windows still names although nobody should be sent there.
fn never(path: &Path) -> bool {
    path.file_stem().is_some_and(|n| matches!(n.to_string_lossy().to_ascii_lowercase(), n if n.starts_with("kuzgun") || n == "iexplore"))
}

/// Only a page of the web, without a name and password written into its address.
fn address(url: &str) -> CmdResult<String> {
    let mut url = Url::parse(url).ok().filter(|u| matches!(u.scheme(), "http" | "https") && u.host().is_some()).ok_or_else(|| CmdError::new("invalid_input", "not a web page"))?;
    let _ = url.set_username("");
    let _ = url.set_password(None);
    Ok(url.into())
}

#[cfg(windows)]
fn installed() -> Vec<(String, PathBuf)> {
    use windows::{
        core::{HSTRING, PWSTR},
        Win32::System::Registry::{RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, RRF_RT_REG_SZ},
    };
    const ROOT: &str = r"SOFTWARE\Clients\StartMenuInternet";
    let text = |root: HKEY, path: &str| {
        let mut buffer = [0u16; 1024];
        let mut size = std::mem::size_of_val(&buffer) as u32;
        // SAFETY: the size names the whole buffer; the call ends what it writes with a zero.
        let read = unsafe { RegGetValueW(root, &HSTRING::from(path), None, RRF_RT_REG_SZ, None, Some(buffer.as_mut_ptr().cast()), Some(&mut size)) };
        read.is_ok().then(|| String::from_utf16_lossy(&buffer[..(size as usize / 2).saturating_sub(1)]))
    };
    let mut found: Vec<(String, PathBuf)> = Vec::new();
    for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        let mut key = HKEY::default();
        // SAFETY: `key` is closed below, on the only way out.
        if unsafe { RegOpenKeyExW(root, &HSTRING::from(ROOT), None, KEY_READ, &mut key) }.is_err() {
            continue;
        }
        for index in 0..32 {
            let mut name = [0u16; 256];
            let mut length = name.len() as u32;
            // SAFETY: `length` names the buffer the name is written to.
            if unsafe { RegEnumKeyExW(key, index, Some(PWSTR(name.as_mut_ptr())), &mut length, None, None, None, None) }.is_err() {
                break;
            }
            let entry = format!(r"{ROOT}\{}", String::from_utf16_lossy(&name[..length as usize]));
            let Some(program) = text(root, &format!(r"{entry}\shell\open\command")).as_deref().and_then(program_in) else { continue };
            if never(&program) || !program.is_file() || found.iter().any(|(_, p)| p == &program) {
                continue;
            }
            let title = text(root, &entry).filter(|t| !t.trim().is_empty() && !t.starts_with('@'));
            found.push((title.unwrap_or_else(|| program.file_stem().unwrap_or_default().to_string_lossy().into_owned()), program));
        }
        // SAFETY: opened above.
        let _ = unsafe { RegCloseKey(key) };
    }
    found.sort_by(|a, b| a.0.cmp(&b.0));
    found
}

#[cfg(not(windows))]
fn installed() -> Vec<(String, PathBuf)> {
    Vec::new()
}

/// The other browsers of this computer, by name. Looked up when the user asks.
#[tauri::command]
pub(crate) async fn other_browsers() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(|| installed().into_iter().map(|(name, _)| name).collect()).await.unwrap_or_default()
}

#[tauri::command]
pub(crate) async fn open_elsewhere(url: String, browser: String) -> CmdResult<()> {
    let url = address(&url)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (_, program) = installed().into_iter().find(|(name, _)| *name == browser).ok_or_else(|| CmdError::new("not_found", "no such browser"))?;
        std::process::Command::new(program).arg(url).spawn().map(drop).map_err(CmdError::internal)
    })
    .await
    .map_err(CmdError::internal)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_registered_command_names_its_program() {
        let edge = PathBuf::from(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe");
        assert_eq!(program_in(r#""C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --x"#), Some(edge.clone()));
        assert_eq!(program_in(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"), Some(edge));
        for bad in ["", "msedge.exe", r#""C:\a.cmd""#, r"C:\a.bat"] {
            assert_eq!(program_in(bad), None, "{bad}");
        }
        for (program, left_out) in [("KUZGUN", true), ("kuzgun-desktop", true), ("IEXPLORE", true), ("firefox", false), ("brave", false)] {
            assert_eq!(never(Path::new(&format!(r"C:\x\{program}.exe"))), left_out, "{program}");
        }
    }

    #[test]
    fn only_a_web_address_leaves_and_without_a_password() {
        assert_eq!(address("https://ad:gizli@site.example/a?b=1").unwrap(), "https://site.example/a?b=1");
        for bad in ["file:///C:/x", "javascript:1", "--flag", "microsoft-edge:https://a.example", ""] {
            assert!(address(bad).is_err(), "{bad}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn what_windows_knows_is_never_this_program() {
        assert!(installed().iter().all(|(name, program)| !name.is_empty() && program.is_file() && !never(program)));
    }
}
