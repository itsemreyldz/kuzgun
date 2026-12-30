//! Tests on the real Windows clipboard that never see the user's.
//!
//! Every window station has a clipboard of its own. A test here starts this same test program
//! in a new, invisible station; what happens in there, a crash included, stays in there.

use std::process::Command;
use windows::core::{HSTRING, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::StationsAndDesktops::{
    CreateDesktopW, CreateWindowStationW, GetProcessWindowStation, GetUserObjectInformationW, SetProcessWindowStation, DESKTOP_CONTROL_FLAGS, UOI_NAME,
};
use windows::Win32::System::Threading::{
    CreateProcessW, GetExitCodeProcess, TerminateProcess, WaitForSingleObject, INFINITE, PROCESS_CREATION_FLAGS, PROCESS_INFORMATION, STARTUPINFOW,
};

const INNER: &str = "KUZGUN_STATION_TEST";
const ALL_ACCESS: u32 = 0x10000000; // GENERIC_ALL
const PATIENCE_MS: u32 = 60_000;

/// Windows names the station after the user's session: a second one at the same time would be the same one.
static ONE: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

/// Run the ignored test `name` of this module's neighbours in a station of its own; its exit code.
pub fn run(name: &str) -> i32 {
    let _one = ONE.lock();
    // A process can only be moved while it has touched no window yet: a helper copy does the moving.
    Command::new(std::env::current_exe().expect("this test program"))
        .args(["clipboard::station::host", "--exact", "--ignored", "--nocapture", "--test-threads=1"])
        .env(INNER, name)
        .status()
        .expect("the helper runs")
        .code()
        .unwrap_or(-1)
}

pub fn station_name() -> String {
    let mut name = [0u16; 128];
    // SAFETY: the station is this process's own and the buffer's size is given in bytes.
    unsafe {
        let station = GetProcessWindowStation().expect("a station");
        GetUserObjectInformationW(HANDLE(station.0), UOI_NAME, Some(name.as_mut_ptr().cast()), 256, None).expect("its name");
    }
    String::from_utf16_lossy(&name).trim_end_matches('\0').to_string()
}

/// The first line of every test that touches the clipboard: never in the user's own station.
pub fn only_in_here() {
    assert_ne!(station_name().to_lowercase(), "winsta0", "this test would use the user's clipboard");
}

#[test]
#[ignore = "started by station::run"]
fn host() {
    let Ok(inner) = std::env::var(INNER) else { return };
    // SAFETY: plain creation calls; the handles live until this process ends, after its child.
    let code = unsafe {
        let station = CreateWindowStationW(None, 0, ALL_ACCESS, None).expect("a new station");
        SetProcessWindowStation(station).expect("moved into it");
        CreateDesktopW(&HSTRING::from("kuzgun"), None, None, DESKTOP_CONTROL_FLAGS(0), ALL_ACCESS, None).expect("its desktop");
        only_in_here();
        let mut place: Vec<u16> = format!("{}\\kuzgun\0", station_name()).encode_utf16().collect();
        let exe = std::env::current_exe().expect("this test program");
        let mut line: Vec<u16> = format!("\"{}\" {inner} --exact --ignored --nocapture --test-threads=1\0", exe.display()).encode_utf16().collect();
        let start = STARTUPINFOW { cb: size_of::<STARTUPINFOW>() as u32, lpDesktop: PWSTR(place.as_mut_ptr()), ..Default::default() };
        let mut child = PROCESS_INFORMATION::default();
        CreateProcessW(None, Some(PWSTR(line.as_mut_ptr())), None, None, true, PROCESS_CREATION_FLAGS(0), None, None, &start, &mut child).expect("the test starts");
        if WaitForSingleObject(child.hProcess, PATIENCE_MS).0 != 0 {
            let _ = TerminateProcess(child.hProcess, 99);
            WaitForSingleObject(child.hProcess, INFINITE);
        }
        let mut code = 0;
        GetExitCodeProcess(child.hProcess, &mut code).expect("its end");
        let _ = CloseHandle(child.hThread);
        let _ = CloseHandle(child.hProcess);
        code
    };
    std::process::exit(code as i32);
}
