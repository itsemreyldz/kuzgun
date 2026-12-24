//! The shell's colours before its interface has painted.
//!
//! The vault is locked when the window is made, so the chosen look (Pure White, Obsidian or
//! the system's) cannot be read from it. It is kept in a small file beside the vault, the way
//! the other start-up switches are, and the window takes its colour from that: no dark flash
//! on a light desktop, no white flash the other way round.

use serde::Deserialize;
use std::{
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{window::Color, AppHandle, Manager};

/// The file that keeps the chosen mode.
pub const MARKER: &str = "theme.mode";

/// The palettes chosen for each side, so that the lock screen already wears them. A file of its
/// own: 2.0.1 reads `MARKER` and must find nothing new in it after going back.
pub const LOOK: &str = "theme.look";

/// The two palettes by name, and the ground colour of each.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Look {
    pub light: String,
    pub dark: String,
    light_ground: Color,
    dark_ground: Color,
}

impl Look {
    /// "porcelain graphite #F5F6F8 #17181B". The file may have been edited by anyone.
    pub fn parse(text: &str) -> Option<Look> {
        let mut words = text.split_whitespace();
        let mut name = || words.next().filter(|w| w.len() <= 16 && w.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')).map(str::to_owned);
        let (light, dark) = (name()?, name()?);
        let mut colour = || {
            let word = words.next().filter(|w| core_vault::migrator::is_hex_color(w))?;
            let part = |at: usize| u8::from_str_radix(&word[at..at + 2], 16).ok();
            Some(Color(part(1)?, part(3)?, part(5)?, 255))
        };
        let (light_ground, dark_ground) = (colour()?, colour()?);
        words.next().is_none().then_some(Look { light, dark, light_ground, dark_ground })
    }

    /// What 2.x looked like.
    fn before() -> Look {
        Look { light: "white".into(), dark: "onyx".into(), light_ground: Color(255, 255, 255, 255), dark_ground: Color(9, 9, 11, 255) }
    }

    fn lykia() -> Look {
        Look { light: "porcelain".into(), dark: "graphite".into(), light_ground: Color(0xF5, 0xF6, 0xF8, 255), dark_ground: Color(0x17, 0x18, 0x1B, 255) }
    }

    pub fn ground(&self, light: bool) -> Color {
        if light {
            self.light_ground
        } else {
            self.dark_ground
        }
    }
}

/// Whether KUZGUN has been used here before.
fn used(data_dir: &Path) -> bool {
    [core_vault::storage::SLOT_A_FILE, core_vault::storage::SLOT_B_FILE].iter().any(|slot| data_dir.join(slot).exists())
}

pub fn look(data_dir: &Path) -> Look {
    std::fs::read_to_string(data_dir.join(LOOK))
        .ok()
        .and_then(|text| Look::parse(&text))
        .unwrap_or_else(|| if used(data_dir) { Look::before() } else { Look::lykia() })
}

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

/// The look on screen, for pages opened later.
static LIGHT: AtomicBool = AtomicBool::new(false);

/// The mode kept for the next start. Without one: the system's on a new computer, and what 2.0.0
/// looked like where it was used.
pub fn read(data_dir: &Path) -> Mode {
    std::fs::read(data_dir.join(MARKER))
        .ok()
        .and_then(|bytes| Mode::parse(String::from_utf8_lossy(&bytes).trim()))
        .unwrap_or(if used(data_dir) { Mode::Obsidian } else { Mode::System })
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
    look(data_dir).ground(shows_light(read(data_dir), os_prefers_light()))
}

/// What the interface needs to paint its first frame in the chosen look, as a script.
pub fn startup_script(data_dir: &Path) -> String {
    let (mode, look) = (read(data_dir), look(data_dir));
    // Every part is one of our words: nothing here can end the string or the script.
    format!("window.__KZ_START__ = {{ mode: '{}', light: '{}', dark: '{}' }};", mode.name(), look.light, look.dark)
}

/// Whether sites are told that light is preferred. A light window around a page with black scroll
/// bars and dark content is not a light look; in every other case sites follow the system, and
/// "open sites dark" always wins.
pub fn sites_prefer_light(light: bool, auto_dark: bool) -> bool {
    light && !auto_dark
}

/// The same question for a page opened now.
pub fn page_prefers_light(auto_dark: bool) -> bool {
    sites_prefer_light(LIGHT.load(Ordering::SeqCst), auto_dark)
}

/// Tell every open page which look its site should choose.
pub fn tell_pages(app: &AppHandle) {
    #[cfg(windows)]
    {
        let auto_dark = app.state::<crate::AppState>().with_vault(|v| Ok(v.data().settings.auto_dark)).unwrap_or(false);
        let light = page_prefers_light(auto_dark);
        for (label, page) in app.webviews() {
            if label.starts_with("pane-") {
                let _ = page.with_webview(move |platform| {
                    let _ = crate::webview2::prefer_light(&platform, light);
                });
            }
        }
    }
    #[cfg(not(windows))]
    let _ = app;
}

/// The interface reports the look it is showing: keep the choice and recolour the window, so
/// that resizing it does not show the old colour at the edge.
#[tauri::command]
pub async fn shell_theme(app: AppHandle, state: tauri::State<'_, crate::AppState>, mode: String, light: bool, look: Option<String>) -> crate::CmdResult<()> {
    let mode = Mode::parse(&mode).ok_or_else(|| crate::CmdError::new("invalid_input", "unknown theme mode"))?;
    let chosen = match &look {
        Some(text) => Look::parse(text).ok_or_else(|| crate::CmdError::new("invalid_input", "unknown look"))?,
        None => self::look(&state.data_dir),
    };
    remember(&state.data_dir, mode);
    if let Some(text) = look.filter(|_| !state.data_dir.join(LOOK).exists() || self::look(&state.data_dir) != chosen) {
        let _ = std::fs::write(state.data_dir.join(LOOK), text);
    }
    let colour = Some(chosen.ground(light));
    if let Some(window) = app.get_window(crate::panes::MAIN_LABEL) {
        let _ = window.set_background_color(colour);
    }
    if let Some(interface) = app.get_webview(crate::panes::MAIN_LABEL) {
        let _ = interface.set_background_color(colour);
    }
    if LIGHT.swap(light, Ordering::SeqCst) != light {
        tell_pages(&app);
    }
    Ok(())
}

#[cfg(test)]
mod tests;
