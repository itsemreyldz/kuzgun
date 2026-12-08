//! The fingerprint sensor itself. Windows Hello offers a PIN beside the fingerprint
//! and no way to switch that off, so quick unlock asks here first: the Windows
//! Biometric Framework knows nothing but fingers. Anything unclear refuses.

use parking_lot::Mutex;
use std::{sync::mpsc, time::Duration};
use windows::Win32::{
    Devices::BiometricFramework::{
        WinBioCancel, WinBioCloseSession, WinBioEnumBiometricUnits, WinBioFree, WinBioIdentify, WinBioOpenSession, WINBIO_IDENTITY,
        WINBIO_POOL_SYSTEM,
    },
    Foundation::{CloseHandle, HANDLE},
    Security::{GetLengthSid, GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER},
    System::Threading::{GetCurrentProcess, OpenProcessToken},
};

// From winbio_types.h; the bindings do not carry them.
const FINGERPRINT: u32 = 0x08;
const ID_IS_SID: u32 = 3;
const DEFAULT_SESSION: u32 = 0;
/// A forgotten prompt ends by itself.
const WAIT: Duration = Duration::from_secs(30);

static PENDING: Mutex<Option<u32>> = Mutex::new(None);

/// How many fingerprint readers Windows can use; `None` when it could not say.
pub fn sensors() -> Option<usize> {
    let mut units = std::ptr::null_mut();
    let mut count = 0usize;
    // SAFETY: the list is allocated by the call and freed right after.
    unsafe {
        let found = WinBioEnumBiometricUnits(FINGERPRINT, &mut units, &mut count).is_ok();
        if !units.is_null() {
            let _ = WinBioFree(units.cast());
        }
        found.then_some(count)
    }
}

pub fn sensor_present() -> bool {
    sensors().is_some_and(|n| n > 0)
}

/// The security identifier of the signed-in account.
fn my_sid() -> Option<Vec<u8>> {
    // SAFETY: the token is closed here; the buffer is sized by the first call and
    // aligned for TOKEN_USER, and the SID is copied out while it lives.
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).ok()?;
        let mut length = 0u32;
        let _ = GetTokenInformation(token, TokenUser, None, 0, &mut length);
        let mut buffer = vec![0u64; (length as usize).div_ceil(8)];
        let read = GetTokenInformation(token, TokenUser, Some(buffer.as_mut_ptr().cast()), length, &mut length);
        let _ = CloseHandle(token);
        read.ok()?;
        let sid = (*buffer.as_ptr().cast::<TOKEN_USER>()).User.Sid;
        let size = GetLengthSid(sid) as usize;
        Some(std::slice::from_raw_parts(sid.0.cast::<u8>(), size).to_vec())
    }
}

/// Whether the sensor recognised a finger of this very account.
fn same_account(found: &WINBIO_IDENTITY, mine: &[u8]) -> bool {
    if found.Type != ID_IS_SID {
        return false;
    }
    // SAFETY: the type says the union holds an account SID.
    let (size, data) = unsafe { (found.Value.AccountSid.Size as usize, found.Value.AccountSid.Data) };
    !mine.is_empty() && data.get(..size) == Some(mine)
}

/// Wait for a finger. Blocks: never call on the command thread.
pub fn confirm() -> bool {
    let Some(mine) = my_sid() else { return false };
    // SAFETY: the session is closed before returning.
    let Ok(session) = (unsafe { WinBioOpenSession(FINGERPRINT, WINBIO_POOL_SYSTEM, DEFAULT_SESSION, None, None) }) else { return false };
    *PENDING.lock() = Some(session);
    let (done, finished) = mpsc::channel::<()>();
    std::thread::spawn(move || {
        if finished.recv_timeout(WAIT) == Err(mpsc::RecvTimeoutError::Timeout) {
            cancel();
        }
    });
    let mut found = WINBIO_IDENTITY::default();
    // SAFETY: an open session and an identity structure of the right size.
    let matched = unsafe { WinBioIdentify(session, None, Some(&mut found), None, None) }.is_ok();
    drop(done);
    let still_wanted = PENDING.lock().take() == Some(session);
    // SAFETY: opened above.
    let _ = unsafe { WinBioCloseSession(session) };
    matched && still_wanted && same_account(&found, &mine)
}

/// Give up a waiting request (the password was used instead).
pub fn cancel() {
    if let Some(session) = PENDING.lock().take() {
        // SAFETY: a session that was open when it was noted; cancelling twice is harmless.
        let _ = unsafe { WinBioCancel(session) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn finger_of(kind: u32, sid: &[u8]) -> WINBIO_IDENTITY {
        let mut identity = WINBIO_IDENTITY { Type: kind, ..Default::default() };
        let mut data = [0u8; 68];
        data[..sid.len()].copy_from_slice(sid);
        identity.Value.AccountSid.Size = sid.len() as u32;
        identity.Value.AccountSid.Data = data;
        identity
    }

    #[test]
    fn only_a_finger_of_the_signed_in_account_counts() {
        let mine = my_sid().expect("the account has a SID");
        assert_eq!((mine[0], mine.len()), (1, 8 + 4 * usize::from(mine[1])));
        assert!(same_account(&finger_of(ID_IS_SID, &mine), &mine));

        let mut other = mine.clone();
        *other.last_mut().unwrap() ^= 1;
        assert!(!same_account(&finger_of(ID_IS_SID, &other), &mine));
        assert!(!same_account(&finger_of(ID_IS_SID, &mine[..8]), &mine));
        assert!(!same_account(&finger_of(2, &mine), &mine), "not an account at all");
        assert!(!same_account(&WINBIO_IDENTITY::default(), &mine));
    }

    #[test]
    fn asking_about_the_sensor_is_harmless_with_or_without_one() {
        let _ = sensor_present();
        cancel();
    }
}
