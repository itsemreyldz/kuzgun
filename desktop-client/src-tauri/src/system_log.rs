//! What Windows wrote in its own log about the end of this program. A failure outside the Rust code, or a window that
//! stopped answering and was closed, leaves KUZGUN no moment to note anything; Windows does. Read once, after a run that
//! was cut off, and only the entries that name this very program file; nothing of it leaves the computer.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use windows::Win32::{
    Foundation::{FILETIME, SYSTEMTIME},
    System::{
        EventLog::{EvtClose, EvtNext, EvtQuery, EvtQueryChannelPath, EvtQueryReverseDirection, EvtRender, EvtRenderEventXml, EVT_HANDLE},
        Time::{FileTimeToSystemTime, SystemTimeToTzSpecificLocalTime},
    },
};
use windows_core::{w, HSTRING};

/// Entries looked at, newest first: other programs may have failed since.
const LOOK_AT: usize = 40;
const TO_1970: u64 = 116_444_736_000_000_000;

struct Entry(EVT_HANDLE);
impl Drop for Entry {
    fn drop(&mut self) {
        // SAFETY: a handle this module was given, closed once.
        let _ = unsafe { EvtClose(self.0) };
    }
}

fn xml(entry: &Entry) -> Option<String> {
    let (mut used, mut properties) = (0u32, 0u32);
    // The first call only says how much room the text needs, in bytes.
    // SAFETY: no buffer is given, and the two counters live across the call.
    let _ = unsafe { EvtRender(None, entry.0, EvtRenderEventXml.0, 0, None, &mut used, &mut properties) };
    let mut text = vec![0u16; (used as usize).div_ceil(2)];
    // SAFETY: the buffer is as long as is said.
    unsafe { EvtRender(None, entry.0, EvtRenderEventXml.0, (text.len() * 2) as u32, Some(text.as_mut_ptr().cast()), &mut used, &mut properties) }.ok()?;
    let end = text.iter().position(|c| *c == 0).unwrap_or(text.len());
    Some(String::from_utf16_lossy(&text[..end]))
}

/// The newest entry about this program within the last `age`: when, on the clock of this computer, and how it stopped.
pub fn own_stop(age: Duration) -> Option<(String, String)> {
    let exe = std::env::current_exe().ok()?;
    let exe = exe.to_string_lossy();
    let exe = exe.trim_start_matches(r"\\?\");
    let asked = format!(
        "*[System[Provider[@Name='Application Error' or @Name='Application Hang'] and (EventID=1000 or EventID=1002) and TimeCreated[timediff(@SystemTime) <= {}]]]",
        age.as_millis()
    );
    // SAFETY: the texts live across the call; the handle is closed by `Entry`.
    let list = Entry(unsafe { EvtQuery(None, w!("Application"), &HSTRING::from(asked), EvtQueryChannelPath.0 | EvtQueryReverseDirection.0) }.ok()?);
    for _ in 0..LOOK_AT {
        let (mut next, mut got) = ([0isize; 1], 0u32);
        // SAFETY: room for one handle, and one is asked for.
        unsafe { EvtNext(list.0, &mut next, 1000, 0, &mut got) }.ok()?;
        let entry = Entry(EVT_HANDLE(next[0]));
        if let Some(stop) = xml(&entry).and_then(|text| core_vault::report::system_stop(&text, exe)) {
            return Some((local_of_utc(&stop.when)?, stop.how));
        }
    }
    None
}

fn shown(utc: &SYSTEMTIME) -> Option<String> {
    let mut t = SYSTEMTIME::default();
    // SAFETY: plain data in and out; the time zone is the one in use.
    unsafe { SystemTimeToTzSpecificLocalTime(None, utc, &mut t) }.ok()?;
    Some(format!("{:04}-{:02}-{:02} {:02}:{:02}", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute))
}

/// `2026-12-24T17:31:09` in UTC as the minute on this computer's clock.
fn local_of_utc(text: &str) -> Option<String> {
    let part = |from: usize, to: usize| text.get(from..to)?.parse::<u16>().ok();
    shown(&SYSTEMTIME { wYear: part(0, 4)?, wMonth: part(5, 7)?, wDay: part(8, 10)?, wHour: part(11, 13)?, wMinute: part(14, 16)?, ..Default::default() })
}

/// A moment as the minute on this computer's clock.
pub fn local_minute(at: SystemTime) -> Option<String> {
    let ticks = u64::try_from(at.duration_since(UNIX_EPOCH).ok()?.as_nanos() / 100).ok()?.checked_add(TO_1970)?;
    let mut utc = SYSTEMTIME::default();
    // SAFETY: plain data in and out.
    unsafe { FileTimeToSystemTime(&FILETIME { dwLowDateTime: ticks as u32, dwHighDateTime: (ticks >> 32) as u32 }, &mut utc) }.ok()?;
    shown(&utc)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_ways_to_a_local_minute_agree() {
        // 2026-12-24T17:31:09Z
        let at = UNIX_EPOCH + Duration::from_secs(1_798_133_469);
        let minute = local_minute(at).unwrap();
        assert_eq!(Some(&minute), local_of_utc("2026-12-24T17:31:09").as_ref());
        assert_eq!((minute.len(), &minute[14..]), (16, "31"));
        for broken in ["", "2026-12-24", "2026-13-24T17:31:09", "ikibin-on-iki"] {
            assert_eq!(local_of_utc(broken), None, "{broken}");
        }
    }

    #[test]
    fn a_program_that_never_failed_has_no_entry() {
        // The log is there and can be asked; nothing in it is about this test program.
        assert_eq!(own_stop(Duration::from_secs(60)), None);
    }
}
