//! When Windows says memory is running low, the interface is told so that it can
//! put background tabs to sleep. The thread only ever waits on Windows' own
//! notifications: nothing is measured or polled. Processor load has no such
//! notification and is not watched.

use tauri::{AppHandle, Emitter};

use crate::panes;

const EVT_PRESSURE: &str = "kuzgun://pressure";

pub(crate) fn tell(app: &AppHandle) {
    let _ = app.emit_to(panes::MAIN_LABEL, EVT_PRESSURE, ());
}

/// Whether Windows says memory is short right now.
pub(crate) fn strained() -> bool {
    #[cfg(windows)]
    return watch::Notices::new().is_ok_and(|n| n.low_now());
    #[cfg(not(windows))]
    false
}

#[cfg(windows)]
mod watch {
    use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
    use windows::core::BOOL;
    use windows::Win32::System::Memory::{CreateMemoryResourceNotification, HighMemoryResourceNotification, LowMemoryResourceNotification, QueryMemoryResourceNotification};
    use windows::Win32::System::Threading::{WaitForSingleObject, INFINITE};

    /// Signalled while memory is short, and while it is plentiful.
    pub struct Notices {
        low: HANDLE,
        high: HANDLE,
    }

    impl Notices {
        pub fn new() -> windows::core::Result<Self> {
            // SAFETY: both calls only create kernel objects that this value owns and closes.
            unsafe {
                Ok(Self {
                    low: CreateMemoryResourceNotification(LowMemoryResourceNotification)?,
                    high: CreateMemoryResourceNotification(HighMemoryResourceNotification)?,
                })
            }
        }

        pub fn low_now(&self) -> bool {
            let mut state = BOOL(0);
            // SAFETY: the handle lives as long as `self` and `state` outlives the call.
            unsafe { QueryMemoryResourceNotification(self.low, &mut state) }.is_ok() && state.as_bool()
        }

        /// Calls `short` once each time memory runs low, not again until it was plentiful in between.
        pub fn follow(&self, short: impl Fn()) {
            // SAFETY: the handles live as long as `self`.
            let wait = |handle| unsafe { WaitForSingleObject(handle, INFINITE) } == WAIT_OBJECT_0;
            while wait(self.low) {
                short();
                if !wait(self.high) {
                    break;
                }
            }
        }
    }

    impl Drop for Notices {
        fn drop(&mut self) {
            // SAFETY: created in `new`, closed once.
            unsafe {
                let _ = CloseHandle(self.low);
                let _ = CloseHandle(self.high);
            }
        }
    }
}

pub(crate) fn start(app: &AppHandle) {
    // Test builds say themselves when memory is short (`e2e_pressure`).
    #[cfg(all(windows, not(feature = "e2e")))]
    {
        let handle = app.clone();
        std::thread::spawn(move || {
            if let Ok(notices) = watch::Notices::new() {
                notices.follow(|| tell(&handle));
            }
        });
    }
    #[cfg(any(not(windows), feature = "e2e"))]
    let _ = app;
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn windows_provides_both_memory_notifications() {
        assert!(super::watch::Notices::new().is_ok());
    }
}
