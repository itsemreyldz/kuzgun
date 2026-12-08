//! A USB stick as a physical key: pulling it out locks KUZGUN and puts the window
//! away; plugging it back in brings the window back to the lock screen. The
//! stick is recognised by its volume serial number; nothing is written to it.
//! Windows announces drives coming and going, so nothing is polled.

use std::{
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{panes, AppState, CmdError, CmdResult};

const EVT_USB: &str = "kuzgun://usb-key";
const FILE: &str = "usbkey.json";

/// Whether the key was plugged in the last time we looked.
static PRESENT: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Drive {
    serial: u32,
    letter: char,
    name: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct Key {
    serial: u32,
    name: String,
}

#[cfg(all(windows, not(feature = "e2e")))]
fn drives() -> Vec<Drive> {
    use windows::{
        core::HSTRING,
        Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW},
    };
    const REMOVABLE: u32 = 2;
    // SAFETY: plain queries with buffers that live for the whole call.
    let mask = unsafe { GetLogicalDrives() };
    (0..26u8)
        .filter(|i| mask & (1 << i) != 0)
        .filter_map(|i| {
            let letter = char::from(b'A' + i);
            let root = HSTRING::from(format!("{letter}:\\"));
            if unsafe { GetDriveTypeW(&root) } != REMOVABLE {
                return None;
            }
            let mut label = [0u16; 64];
            let mut serial = 0u32;
            unsafe { GetVolumeInformationW(&root, Some(&mut label), Some(&mut serial), None, None, None) }.ok()?;
            let end = label.iter().position(|c| *c == 0).unwrap_or(label.len());
            let name = String::from_utf16_lossy(&label[..end]);
            Some(Drive { serial, letter, name: if name.is_empty() { "USB bellek".into() } else { name } })
        })
        .collect()
}

// Test builds list pretend drives: `serial letter name` per line of `usb.txt`.
#[cfg(feature = "e2e")]
fn drives() -> Vec<Drive> {
    let Some(dir) = std::env::var_os("KUZGUN_E2E_PICK_DIR") else { return Vec::new() };
    let text = std::fs::read_to_string(PathBuf::from(dir).join("usb.txt")).unwrap_or_default();
    text.lines()
        .filter_map(|line| {
            let mut parts = line.splitn(3, ' ');
            Some(Drive { serial: parts.next()?.parse().ok()?, letter: parts.next()?.chars().next()?, name: parts.next()?.to_string() })
        })
        .collect()
}

#[cfg(all(not(windows), not(feature = "e2e")))]
fn drives() -> Vec<Drive> {
    Vec::new()
}

fn file(data_dir: &Path) -> PathBuf {
    data_dir.join(FILE)
}

fn key(data_dir: &Path) -> Option<Key> {
    serde_json::from_slice(&std::fs::read(file(data_dir)).ok()?).ok()
}

/// What a change of drives means for the key.
#[derive(Debug, PartialEq)]
enum Change {
    None,
    Removed,
    Inserted,
}

fn change(was: bool, now: bool) -> Change {
    match (was, now) {
        (true, false) => Change::Removed,
        (false, true) => Change::Inserted,
        _ => Change::None,
    }
}

fn plugged(serial: u32) -> bool {
    drives().iter().any(|d| d.serial == serial)
}

/// Called when Windows says a drive arrived or left.
pub fn changed(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let Some(key) = key(&state.data_dir) else { return };
    let now = plugged(key.serial);
    let what = change(PRESENT.swap(now, Ordering::SeqCst), now);
    let Some(window) = app.get_window(panes::MAIN_LABEL) else { return };
    match what {
        Change::Removed => {
            // Out of sight at once; the interface locks the vault right after.
            let _ = window.minimize();
            let _ = app.emit_to(panes::MAIN_LABEL, EVT_USB, false);
        }
        Change::Inserted => {
            let _ = window.unminimize();
            let _ = window.set_focus();
            let _ = app.emit_to(panes::MAIN_LABEL, EVT_USB, true);
        }
        Change::None => {}
    }
}

#[cfg(windows)]
unsafe extern "system" fn watch(
    hwnd: windows::Win32::Foundation::HWND,
    message: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
    _id: usize,
    data: usize,
) -> windows::Win32::Foundation::LRESULT {
    const WM_DEVICECHANGE: u32 = 0x0219;
    const ARRIVAL: usize = 0x8000;
    const REMOVED: usize = 0x8004;
    if message == WM_DEVICECHANGE && matches!(wparam.0, ARRIVAL | REMOVED) {
        // SAFETY: `data` is the handle leaked in `start` and is never freed.
        let app = (*(data as *const AppHandle)).clone();
        // Never do the work inside the window procedure.
        std::thread::spawn(move || changed(&app));
    }
    windows::Win32::UI::Shell::DefSubclassProc(hwnd, message, wparam, lparam)
}

/// Remember whether the key is in, and listen for it. Call on the main thread.
pub fn start(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        PRESENT.store(key(&state.data_dir).is_some_and(|k| plugged(k.serial)), Ordering::SeqCst);
    }
    #[cfg(windows)]
    if let Some(hwnd) = app.get_window(panes::MAIN_LABEL).and_then(|w| w.hwnd().ok()) {
        let data = Box::into_raw(Box::new(app.clone())) as usize;
        // SAFETY: the window belongs to this thread and outlives the subclass.
        let _ = unsafe { windows::Win32::UI::Shell::SetWindowSubclass(windows::Win32::Foundation::HWND(hwnd.0), Some(watch), 1, data) };
    }
}

#[tauri::command]
pub fn usb_drives() -> Vec<Drive> {
    drives()
}

#[derive(Serialize)]
pub struct KeyStatus {
    name: String,
    present: bool,
}

#[tauri::command]
pub fn usb_key_status(state: State<'_, AppState>) -> Option<KeyStatus> {
    key(&state.data_dir).map(|k| KeyStatus { present: plugged(k.serial), name: k.name })
}

/// Make the plugged-in drive with this serial the key, or forget the key.
#[tauri::command]
pub fn usb_key_set(state: State<'_, AppState>, serial: Option<u32>) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    let Some(serial) = serial else {
        let _ = std::fs::remove_file(file(&state.data_dir));
        PRESENT.store(false, Ordering::SeqCst);
        return Ok(());
    };
    let drive = drives().into_iter().find(|d| d.serial == serial).ok_or_else(|| CmdError::new("not_found", "the drive is not plugged in"))?;
    let json = serde_json::to_vec(&Key { serial, name: drive.name }).map_err(CmdError::internal)?;
    std::fs::write(file(&state.data_dir), json).map_err(CmdError::internal)?;
    PRESENT.store(true, Ordering::SeqCst);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_moment_it_leaves_or_arrives_matters() {
        assert_eq!(change(true, false), Change::Removed);
        assert_eq!(change(false, true), Change::Inserted);
        assert_eq!(change(true, true), Change::None);
        assert_eq!(change(false, false), Change::None);
    }
}
