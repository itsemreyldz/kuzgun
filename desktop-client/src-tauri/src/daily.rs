//! Everyday shell commands: tab sound, the imitation-address override, screen
//! capture protection, the clipboard for the redaction tool, exchange rates and
//! the second (decoy) vault.

use crate::{clipboard, panes, tools, AppState, CmdError, CmdResult};
use core_vault::{library, memory::SecureBytes, rates, Vault};
use std::time::Duration;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn pane_set_audio(app: AppHandle, state: State<'_, AppState>, id: String, muted: bool, volume: u16) -> CmdResult<()> {
    panes::set_audio(&app, &state, &id, muted, volume)
}

/// "Yine de devam et" on the imitation-address warning.
#[tauri::command]
pub fn lookalike_allow(state: State<'_, AppState>, url: String) {
    state.panes.guards.allow(&url);
}

/// "Şifresiz aç" on the open-network warning.
#[tauri::command]
pub fn insecure_allow(state: State<'_, AppState>, url: String) {
    state.panes.guards.allow_plain(&url);
}

/// "Bu kez burada aç" for a site a rule sends elsewhere.
#[tauri::command]
pub fn rule_stay_here(state: State<'_, AppState>, id: String, url: String) {
    state.panes.guards.stay_here(&id, &url);
}

/// Keep the window out of screenshots, recordings and remote-desktop views.
#[tauri::command]
pub fn window_capture_guard(app: AppHandle, on: bool) -> CmdResult<()> {
    #[cfg(windows)]
    {
        use tauri::Manager;
        use windows::Win32::{
            Foundation::HWND,
            UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_NONE},
        };
        let window = app.get_window(panes::MAIN_LABEL).ok_or_else(|| CmdError::internal("main window missing"))?;
        let hwnd = HWND(window.hwnd().map_err(CmdError::internal)?.0 as _);
        // SAFETY: our own top-level window, which lives as long as the app.
        unsafe { SetWindowDisplayAffinity(hwnd, if on { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE }) }
            .map_err(CmdError::internal)?;
    }
    #[cfg(not(windows))]
    let _ = (app, on);
    Ok(())
}

/// A page went full screen (or left it): the window follows, so the taskbar goes too.
#[tauri::command]
pub fn window_fullscreen(app: AppHandle, on: bool) -> CmdResult<()> {
    use tauri::Manager;
    let window = app.get_window(panes::MAIN_LABEL).ok_or_else(|| CmdError::internal("main window missing"))?;
    window.set_fullscreen(on).map_err(CmdError::internal)
}

/// Ask a page to leave full screen (another tab was brought forward, or the tab was closed).
#[tauri::command]
pub fn pane_exit_fullscreen(app: AppHandle, id: String) -> CmdResult<()> {
    let wv = tools::page(&app, &id)?;
    tools::run_quietly(&wv, "document.fullscreenElement && document.exitFullscreen()".into());
    Ok(())
}

/// End the process that draws a page which stopped answering. The engine then reports the end
/// (`PaneEvent::Crashed`) and the interface loads the page again. Other tabs are not touched, but
/// tabs of the same site may share the process and end with it.
/// (Async: asking the engine for the process waits for the main thread.)
#[tauri::command]
pub async fn pane_end_renderer(app: AppHandle, id: String) -> CmdResult<()> {
    tools::page(&app, &id)?;
    let pid = panes::process(&app, &id).ok_or_else(|| CmdError::new("not_found", "the page has no process"))?;
    #[cfg(windows)]
    {
        use windows::Win32::{Foundation::CloseHandle, System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE}};
        // SAFETY: the id came from the engine's own list of this page's renderer; the handle is closed.
        unsafe {
            let process = OpenProcess(PROCESS_TERMINATE, false, pid).map_err(|e| CmdError::internal(e.to_string()))?;
            let ended = TerminateProcess(process, 1);
            let _ = CloseHandle(process);
            ended.map_err(|e| CmdError::internal(e.to_string()))?;
        }
    }
    #[cfg(not(windows))]
    let _ = pid;
    Ok(())
}

/// Read the clipboard, only when the user asks to clean up what is on it.
#[tauri::command]
pub async fn clipboard_read() -> CmdResult<String> {
    let text = clipboard::apart(|| Ok(clipboard::text().unwrap_or_default())).await?;
    if text.chars().count() > tools::MAX_CLIPBOARD_CHARS {
        return Err(CmdError::new("invalid_input", "text too long"));
    }
    Ok(text.to_string())
}

/// Asks the bank; blocks until it has answered.
pub(crate) fn fetch_rates() -> Result<rates::Rates, core_vault::Error> {
    let net = |e: ureq::Error| core_vault::Error::Net(e.to_string());
    // The bank's server leaves out its intermediate certificate, which the built-in list cannot make up for. Windows can: it
    // checks the certificate as strictly, and fetches the missing link from its issuer, as it does for web pages.
    let tls = ureq::tls::TlsConfig::builder().root_certs(ureq::tls::RootCerts::PlatformVerifier).build();
    let config = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(10))).https_only(true).tls_config(tls).build();
    let mut response = ureq::Agent::new_with_config(config).get(rates::SOURCE_URL).call().map_err(net)?;
    rates::parse(&response.body_mut().with_config().limit(256 * 1024).read_to_string().map_err(net)?)
}

/// The central bank's rates, fetched only when a currency is typed.
#[tauri::command]
pub async fn exchange_rates() -> CmdResult<rates::Rates> {
    Ok(tauri::async_runtime::spawn_blocking(fetch_rates).await.map_err(CmdError::internal)??)
}

// ───────────────────────────── decoy vault ─────────────────────────────
// A second password opens a second, ordinary-looking vault. Inside it these
// commands behave exactly as in a vault that has no second password, and never
// touch the first one.

#[tauri::command]
pub fn decoy_status(state: State<'_, AppState>) -> CmdResult<bool> {
    state.with_vault(|v| Ok(v.dir() == state.vault_dir() && Vault::exists(state.decoy_dir())))
}

/// Roll back a crash between the two directory renames. Never replace a live vault.
pub(crate) fn recover_decoy_swap(data: &std::path::Path) -> std::io::Result<()> {
    let decoy = data.join("vault-2");
    let previous = decoy.with_extension("previous");
    if !decoy.try_exists()? && Vault::exists(&previous) {
        std::fs::rename(previous, decoy)?;
    }
    Ok(())
}

fn create_decoy(main: &Vault, decoy: std::path::PathBuf, password: &[u8]) -> Result<(), core_vault::Error> {
    if main.matches(password)? {
        return Err(core_vault::Error::InvalidInput("the second password must differ from the first"));
    }
    // Finish the replacement before moving the existing vault out of the way.
    let staged = decoy.with_extension("pending");
    let previous = decoy.with_extension("previous");
    if staged.try_exists()? || previous.try_exists()? || (decoy.try_exists()? && !Vault::exists(&decoy)) {
        return Err(core_vault::Error::InvalidInput("unfinished vault replacement"));
    }
    if password.is_empty() { return Err(core_vault::Error::EmptyPassword); }
    let mut vault = Vault::create(&staged, password)?;
    for (title, url) in [
        ("Vikipedi", "https://tr.wikipedia.org/"),
        ("Hava durumu", "https://www.mgm.gov.tr/"),
        ("Yemek tarifleri", "https://www.nefisyemektarifleri.com/"),
    ] {
        library::add_bookmark(vault.data_mut(), title, url, "", crate::now_ms())?;
    }
    vault.save()?;
    drop(vault);
    let replacing = decoy.try_exists()?;
    if replacing { std::fs::rename(&decoy, &previous)?; }
    if let Err(e) = std::fs::rename(&staged, &decoy) {
        if replacing { std::fs::rename(&previous, &decoy)?; }
        return Err(e.into());
    }
    if replacing { std::fs::remove_dir_all(previous)?; }
    Ok(())
}

#[tauri::command]
pub async fn decoy_set(app: AppHandle, password: String) -> CmdResult<()> {
    let password = SecureBytes::from_string(password);
    crate::vault_commands::off_main(&app, move |state| {
        state.with_vault(|v| {
            if v.dir() == state.vault_dir() {
                create_decoy(v, state.decoy_dir(), password.expose())?;
            }
            Ok(())
        })
    }).await
}

#[tauri::command]
pub async fn decoy_remove(app: AppHandle) -> CmdResult<()> {
    crate::vault_commands::off_main(&app, |state| {
        state.with_vault(|v| {
            if v.dir() == state.vault_dir() && Vault::exists(state.decoy_dir()) {
                std::fs::remove_dir_all(state.decoy_dir()).map_err(|_| CmdError::new("io", "cannot remove vault"))?;
            }
            Ok(())
        })
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interrupted_swap_restores_the_original() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("vault-2");
        Vault::create(path.with_extension("previous"), b"test-original").unwrap();
        Vault::create(path.with_extension("pending"), b"test-pending").unwrap();
        recover_decoy_swap(root.path()).unwrap();
        assert!(Vault::unlock(&path, b"test-original").is_ok());
        assert!(Vault::unlock(&path, b"test-pending").is_err());
    }

    #[test]
    fn the_decoy_has_its_own_password_and_innocent_content() {
        let dir = tempfile::tempdir().unwrap();
        let (main, decoy) = (dir.path().join("vault"), dir.path().join("vault-2"));
        let real = Vault::create(&main, b"the real one").unwrap();
        assert!(create_decoy(&real, decoy.clone(), b"the real one").is_err(), "same password refused");
        assert!(!Vault::exists(&decoy));
        create_decoy(&real, decoy.clone(), b"the other one").unwrap();
        assert_eq!(Vault::unlock(&decoy, b"the other one").unwrap().data().bookmarks.len(), 3);
        assert!(Vault::unlock(&main, b"the other one").is_err());
        // Setting it again replaces it.
        assert!(create_decoy(&real, decoy.clone(), b"").is_err());
        assert!(Vault::unlock(&decoy, b"the other one").is_ok());
        create_decoy(&real, decoy.clone(), b"a third one").unwrap();
        assert!(Vault::unlock(&decoy, b"the other one").is_err());
        assert!(Vault::unlock(&decoy, b"a third one").is_ok());
    }
}
