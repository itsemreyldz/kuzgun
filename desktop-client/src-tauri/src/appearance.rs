//! The shell's colours before its interface has painted.
//!
//! The vault is locked when the window is made, so the chosen look (Pure White, Obsidian or
//! the system's) cannot be read from it. It is kept in a small file beside the vault, the way
//! the other start-up switches are, and the window takes its colour from that: no dark flash
//! on a light desktop, no white flash the other way round.

use serde::Deserialize;
use std::path::Path;
use tauri::{window::Color, AppHandle, Manager};

/// The file that keeps the chosen mode.
pub const MARKER: &str = "theme.mode";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Light,
    Obsidian,
    System,
}

impl Mode {
    pub fn parse(name: &str) -> Option<Mode> {
        match name {
            "light" => Some(Mode::Light),
            "obsidian" => Some(Mode::Obsidian),
            "system" => Some(Mode::System),
            _ => None,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Mode::Light => "light",
            Mode::Obsidian => "obsidian",
            Mode::System => "system",
        }
    }
}

/// The mode kept for the next start; what 2.0.0 looked like when there is none.
pub fn read(data_dir: &Path) -> Mode {
    std::fs::read(data_dir.join(MARKER))
        .ok()
        .and_then(|bytes| Mode::parse(String::from_utf8_lossy(&bytes).trim()))
        .unwrap_or(Mode::Obsidian)
}

/// Keep `mode` for the next start; a file that already says so is left alone.
pub fn remember(data_dir: &Path, mode: Mode) {
    if read(data_dir) == mode && data_dir.join(MARKER).exists() {
        return;
    }
    let _ = std::fs::write(data_dir.join(MARKER), mode.name());
}

/// Whether `mode` shows the light look when the system prefers light (`os_light`).
pub fn shows_light(mode: Mode, os_light: bool) -> bool {
    match mode {
        Mode::Light => true,
        Mode::Obsidian => false,
        Mode::System => os_light,
    }
}

/// The window colour of each look: `--kz-bg` of Pure White, and the dark window of every start.
pub fn background(light: bool) -> Color {
    if light {
        Color(255, 255, 255, 255)
    } else {
        Color(9, 9, 11, 255)
    }
}

/// Whether the operating system is set to light apps.
#[cfg(windows)]
fn os_prefers_light() -> bool {
    use windows::{
        core::w,
        Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD},
    };
    let mut value = 0u32;
    let mut size = std::mem::size_of::<u32>() as u32;
    // SAFETY: `value` and `size` outlive the call and `size` is its true length.
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"),
            w!("AppsUseLightTheme"),
            RRF_RT_REG_DWORD,
            None,
            Some(&mut value as *mut u32 as *mut _),
            Some(&mut size),
        )
    };
    status.is_ok() && value != 0
}

#[cfg(not(windows))]
fn os_prefers_light() -> bool {
    false
}

/// The colour for a window made now.
pub fn startup_background(data_dir: &Path) -> Color {
    background(shows_light(read(data_dir), os_prefers_light()))
}

/// The interface reports the look it is showing: keep the choice and recolour the window, so
/// that resizing it does not show the old colour at the edge.
#[tauri::command]
pub async fn shell_theme(app: AppHandle, state: tauri::State<'_, crate::AppState>, mode: String, light: bool) -> crate::CmdResult<()> {
    let mode = Mode::parse(&mode).ok_or_else(|| crate::CmdError::new("invalid_input", "unknown theme mode"))?;
    remember(&state.data_dir, mode);
    let colour = Some(background(light));
    if let Some(window) = app.get_window(crate::panes::MAIN_LABEL) {
        let _ = window.set_background_color(colour);
    }
    if let Some(interface) = app.get_webview(crate::panes::MAIN_LABEL) {
        let _ = interface.set_background_color(colour);
    }
    Ok(())
}

#[cfg(test)]
mod tests;
