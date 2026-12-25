//! The moment of a failure outside Rust's own checks: a library or a driver inside this process broke. No panic is raised
//! then, and not every Windows keeps a log of it. The failing program writes one short line, the code of the failure and
//! the name of the library, and goes on ending; the next start makes a note of it.
//!
//! At that moment nothing can be trusted: no memory is asked for, no lock is taken (the loader's neither), and the paths
//! were made ready beforehand.

use std::{ffi::c_void, fmt::Write, os::windows::ffi::OsStrExt, path::Path, sync::OnceLock};

use windows::Win32::{
    Foundation::{CloseHandle, GENERIC_WRITE},
    Storage::FileSystem::{CreateFileW, GetFileAttributesW, WriteFile, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_NONE, INVALID_FILE_ATTRIBUTES},
    System::{
        Diagnostics::Debug::{SetUnhandledExceptionFilter, EXCEPTION_POINTERS, LPTOP_LEVEL_EXCEPTION_FILTER},
        ProcessStatus::K32GetMappedFileNameW,
        Threading::GetCurrentProcess,
    },
};
use windows_core::PCWSTR;

const FILE: &str = "last-words.txt";

struct Ready {
    file: Vec<u16>,
    off: Vec<u16>,
    before: LPTOP_LEVEL_EXCEPTION_FILTER,
}
static READY: OnceLock<Ready> = OnceLock::new();

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain([0]).collect()
}

/// Text in a fixed place on the stack; what does not fit is left out.
struct Line {
    bytes: [u8; 96],
    len: usize,
}
impl Write for Line {
    fn write_str(&mut self, s: &str) -> std::fmt::Result {
        for b in s.bytes().take(self.bytes.len() - self.len) {
            self.bytes[self.len] = b;
            self.len += 1;
        }
        Ok(())
    }
}

/// The file name of the library that holds this address, asked of the system rather than of the loader.
fn library(address: *const c_void, line: &mut Line) {
    let mut path = [0u16; 260];
    // SAFETY: the address is only looked up, and the buffer is as long as is said.
    let len = (unsafe { K32GetMappedFileNameW(GetCurrentProcess(), address, &mut path) } as usize).min(path.len());
    let from = path[..len].iter().rposition(|c| *c == u16::from(b'\\')).map_or(0, |at| at + 1);
    for c in &path[from..len] {
        let _ = line.write_char(char::from_u32(u32::from(*c)).unwrap_or('?'));
    }
}

unsafe extern "system" fn broke(info: *const EXCEPTION_POINTERS) -> i32 {
    let Some(ready) = READY.get() else { return 0 };
    // SAFETY: the system passes the record of the failure; everything else was made ready by `watch`.
    unsafe {
        if let Some(record) = info.as_ref().and_then(|i| i.ExceptionRecord.as_ref()) {
            if GetFileAttributesW(PCWSTR(ready.off.as_ptr())) == INVALID_FILE_ATTRIBUTES {
                let mut line = Line { bytes: [0; 96], len: 0 };
                let _ = write!(line, "{:08x} ", record.ExceptionCode.0 as u32);
                library(record.ExceptionAddress, &mut line);
                if let Ok(file) = CreateFileW(PCWSTR(ready.file.as_ptr()), GENERIC_WRITE.0, FILE_SHARE_NONE, None, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, None) {
                    let mut written = 0;
                    let _ = WriteFile(file, Some(&line.bytes[..line.len]), Some(&mut written), None);
                    let _ = CloseHandle(file);
                }
            }
        }
        // Whoever looked at failures before, and then Windows, go on as they would have.
        ready.before.map_or(0, |next| next(info))
    }
}

/// From here on a failure leaves its line in `dir`, unless the file `off` says that nothing is to be noted.
pub fn watch(dir: &Path, off: &Path) {
    // SAFETY: both functions live as long as the program.
    let before = unsafe { SetUnhandledExceptionFilter(None) };
    let _ = READY.set(Ready { file: wide(&dir.join(FILE)), off: wide(off), before });
    // SAFETY: as above.
    unsafe { SetUnhandledExceptionFilter(Some(broke)) };
}

/// What the run before this one left: the minute it broke, and how. The line is taken away.
pub fn take(dir: &Path) -> Option<(String, String)> {
    let file = dir.join(FILE);
    let when = std::fs::metadata(&file).and_then(|m| m.modified()).ok().and_then(crate::system_log::local_minute);
    let line = std::fs::read(&file).ok()?;
    let _ = std::fs::remove_file(&file);
    let line = String::from_utf8_lossy(&line);
    let (code, library) = line.trim().split_once(' ').unwrap_or((line.trim(), ""));
    Some((when?, core_vault::report::how_it_broke(code, library)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_that_was_left_is_read_once_and_only_its_code_and_library_are_kept() {
        let dir = std::env::temp_dir().join(format!("kuzgun-last-words-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(take(&dir), None);
        std::fs::write(dir.join(FILE), "c0000005 nvwgf2umx.dll").unwrap();
        assert_eq!(take(&dir).unwrap().1, "crashed 0xc0000005 in nvwgf2umx.dll");
        assert_eq!(take(&dir), None);
        // Cut off in the middle of writing, or written over by something else.
        for (left, how) in [("", "crashed"), ("c00", "crashed 0x00000c00"), ("c0000005 kişisel belge.docx", "crashed 0xc0000005"), ("\u{0}\u{1}", "crashed")] {
            std::fs::write(dir.join(FILE), left).unwrap();
            assert_eq!(take(&dir).unwrap().1, how, "{left:?}");
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn the_library_of_an_address_is_named_without_its_folder() {
        let mut line = Line { bytes: [0; 96], len: 0 };
        library(library as *const c_void, &mut line);
        let name = std::str::from_utf8(&line.bytes[..line.len]).unwrap();
        assert!(name.starts_with("kuzgun") && name.ends_with(".exe") && !name.contains('\\'), "{name}");
        // More than fits is cut, not written past the end.
        let _ = line.write_str(&"x".repeat(500));
        assert_eq!(line.len, 96);
    }
}
