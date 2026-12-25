//! How the engine puts pages in our window.
//!
//! WebView2's ordinary way gives every page a window of its own. Windows' text input process
//! (ctfmon.exe) then keeps a third of a megabyte, until the person signs out, each time a text
//! field and a new page follow each other. The engine's other way, "Window to Visual", leaves
//! nothing there, but a program that asks Windows which element has the keyboard is told about
//! our window instead of the page (docs/lykia/DENEYLER.md). So the ordinary way is what
//! KUZGUN starts with, and the other one is the person's to choose.
//!
//! The choice belongs to this computer, not to the vault: it is read before the vault opens and
//! must not follow a vault to a computer where a screen reader is used.

use serde::{Deserialize, Serialize};
use std::{
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{AppState, CmdResult};

/// The file, beside the vault, that keeps the choice.
pub const MARKER: &str = "pages.drawing";

/// The engine reads this once, when it starts.
const VARIABLE: &str = "COREWEBVIEW2_FORCED_HOSTING_MODE";
const IN_VISUALS: &str = "COREWEBVIEW2_HOSTING_MODE_WINDOW_TO_VISUAL";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Choice {
    /// In visuals unless an assistive tool is running, or there is a pen, when KUZGUN starts.
    Auto,
    /// Always in visuals.
    Optimized,
    /// The engine's ordinary way.
    Compatible,
}

impl Choice {
    fn name(self) -> &'static str {
        match self {
            Choice::Auto => "auto",
            Choice::Optimized => "optimized",
            Choice::Compatible => "compatible",
        }
    }

    /// Anything but a word we wrote is the ordinary way.
    fn parse(text: &str) -> Choice {
        match text.trim() {
            "auto" => Choice::Auto,
            "optimized" => Choice::Optimized,
            _ => Choice::Compatible,
        }
    }

    pub fn in_visuals(self, needs_window: bool) -> bool {
        match self {
            Choice::Auto => !needs_window,
            Choice::Optimized => true,
            Choice::Compatible => false,
        }
    }
}

pub fn read(data_dir: &Path) -> Choice {
    std::fs::read(data_dir.join(MARKER)).map_or(Choice::Compatible, |bytes| Choice::parse(&String::from_utf8_lossy(&bytes)))
}

/// What this run uses.
static RUNNING: AtomicBool = AtomicBool::new(false);
/// Said once per run.
static TOLD: AtomicBool = AtomicBool::new(false);

/// Call before the first webview. A value from outside is replaced: a restarted KUZGUN inherits
/// the variable of the run before it, and would never come back to the ordinary way.
pub fn apply(data_dir: &Path) {
    let visuals = cfg!(windows) && read(data_dir).in_visuals(assisted() || pen());
    RUNNING.store(visuals, Ordering::SeqCst);
    if visuals {
        std::env::set_var(VARIABLE, IN_VISUALS);
    } else {
        std::env::remove_var(VARIABLE);
    }
}

/// Windows' own list of the tools that are switched on, by the names it registers them under.
/// Those that read the screen or act on what has the keyboard.
fn names_a_tool(configuration: &str) -> bool {
    const TOOLS: [&str; 5] = ["narrator", "voiceaccess", "speechreco", "magnifierpane", "osk"];
    configuration.split(',').any(|name| TOOLS.contains(&name.trim().to_ascii_lowercase().as_str()))
}

/// Whether a screen reader or another assistive tool is running. Third-party readers raise the
/// system's screen reader flag; Windows' own tools are also in its list.
#[cfg(windows)]
pub fn assisted() -> bool {
    use windows::{
        core::w,
        Win32::{
            System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ},
            UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETSCREENREADER},
        },
    };
    // Tests cannot start a reader on the developer's computer.
    #[cfg(feature = "e2e")]
    if let Some(said) = std::env::var_os("KUZGUN_E2E_ASSISTED") {
        return Path::new(&said).exists();
    }
    let mut flag = windows::core::BOOL(0);
    // SAFETY: the call writes one BOOL into `flag`, which outlives it.
    let asked = unsafe { SystemParametersInfoW(SPI_GETSCREENREADER, 0, Some(&mut flag as *mut _ as *mut _), Default::default()) };
    // Not being able to ask is not an answer: the way every tool understands is used.
    if asked.is_err() || flag.as_bool() {
        return true;
    }
    let mut text = [0u16; 512];
    let mut size = std::mem::size_of_val(&text) as u32;
    // SAFETY: `text` and `size` outlive the call and `size` is the true length in bytes.
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!(r"Software\Microsoft\Windows NT\CurrentVersion\Accessibility"),
            w!("Configuration"),
            RRF_RT_REG_SZ,
            None,
            Some(text.as_mut_ptr() as *mut _),
            Some(&mut size),
        )
    };
    let length = text.iter().position(|c| *c == 0).unwrap_or(text.len());
    status.is_ok() && names_a_tool(&String::from_utf16_lossy(&text[..length]))
}

#[cfg(not(windows))]
pub fn assisted() -> bool {
    false
}

/// Whether Windows knows a pen here. In visuals, writing by hand straight into a text field is not certain to work.
#[cfg(windows)]
pub fn pen() -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_DIGITIZER};
    #[cfg(feature = "e2e")]
    if let Some(said) = std::env::var_os("KUZGUN_E2E_PEN") {
        return Path::new(&said).exists();
    }
    // SAFETY: a plain question without pointers.
    unsafe { GetSystemMetrics(SM_DIGITIZER) & (NID_INTEGRATED_PEN | NID_EXTERNAL_PEN) != 0 }
}
#[cfg(windows)]
const NID_INTEGRATED_PEN: i32 = 0x04;
#[cfg(windows)]
const NID_EXTERNAL_PEN: i32 = 0x08;

#[cfg(not(windows))]
pub fn pen() -> bool {
    false
}

#[derive(Serialize)]
pub struct Drawing {
    choice: Choice,
    /// This run draws pages in visuals.
    optimized: bool,
    /// What the next start would do.
    next: bool,
    assisted: bool,
    pen: bool,
}

fn state_of(data_dir: &Path) -> Drawing {
    let (choice, assisted, pen) = (read(data_dir), assisted(), pen());
    Drawing { choice, optimized: RUNNING.load(Ordering::SeqCst), next: choice.in_visuals(assisted || pen), assisted, pen }
}

#[tauri::command]
pub fn drawing_state(state: State<'_, AppState>) -> Drawing {
    state_of(&state.data_dir)
}

#[tauri::command]
pub fn drawing_choose(state: State<'_, AppState>, choice: Choice) -> CmdResult<Drawing> {
    std::fs::write(state.data_dir.join(MARKER), choice.name()).map_err(core_vault::Error::from)?;
    Ok(state_of(&state.data_dir))
}

/// KUZGUN's window came to the front. A tool that was started after KUZGUN is noticed here, not
/// by a timer; someone who chose "optimized" was told what it means when choosing.
pub fn came_forward(app: &AppHandle) {
    if !RUNNING.load(Ordering::SeqCst) || TOLD.load(Ordering::SeqCst) {
        return;
    }
    let Some(state) = app.try_state::<AppState>() else { return };
    if read(&state.data_dir) == Choice::Auto && assisted() && !TOLD.swap(true, Ordering::SeqCst) {
        let _ = app.emit_to(crate::panes::MAIN_LABEL, "kuzgun://drawing", ());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_ordinary_way_is_the_default_and_the_answer_to_anything_unreadable() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read(dir.path()), Choice::Compatible);
        for damaged in ["", "OPTIMIZED", "auto optimized", "1", "\u{0}"] {
            std::fs::write(dir.path().join(MARKER), damaged).unwrap();
            assert_eq!(read(dir.path()), Choice::Compatible, "{damaged:?}");
        }
        for choice in [Choice::Auto, Choice::Optimized, Choice::Compatible] {
            std::fs::write(dir.path().join(MARKER), choice.name()).unwrap();
            assert_eq!(read(dir.path()), choice);
        }
    }

    #[test]
    fn automatic_gives_way_to_an_assistive_tool() {
        assert!(Choice::Auto.in_visuals(false) && !Choice::Auto.in_visuals(true));
        assert!(Choice::Optimized.in_visuals(true));
        assert!(!Choice::Compatible.in_visuals(false));
    }

    #[test]
    fn windows_list_of_tools_is_read_by_whole_names() {
        for on in ["narrator", "magnifierpane,Narrator", "VoiceAccess", "osk, colorfiltering", "SpeechReco"] {
            assert!(names_a_tool(on), "{on}");
        }
        for off in ["", "colorfiltering", "stickykeys,filterkeys", "narratorish"] {
            assert!(!names_a_tool(off), "{off}");
        }
    }

    /// Only this test touches the variable. The engine reads it by this exact name and value.
    #[cfg(windows)]
    #[test]
    fn a_restarted_kuzgun_does_not_inherit_the_way_of_the_run_before() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(MARKER), "optimized").unwrap();
        apply(dir.path());
        assert_eq!(std::env::var("COREWEBVIEW2_FORCED_HOSTING_MODE").as_deref(), Ok("COREWEBVIEW2_HOSTING_MODE_WINDOW_TO_VISUAL"));
        std::fs::write(dir.path().join(MARKER), "compatible").unwrap();
        apply(dir.path());
        assert!(std::env::var_os("COREWEBVIEW2_FORCED_HOSTING_MODE").is_none());
    }
}
