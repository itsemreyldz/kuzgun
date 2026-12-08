//! Being told when something is copied, without polling. A copy that asks not to
//! be kept or synced (password managers, KUZGUN's own secrets) is not reported.

pub struct Watcher {
    #[cfg(windows)]
    thread: u32,
}

#[cfg(windows)]
impl Watcher {
    pub fn start(on_copy: impl Fn() + Send + 'static) -> Option<Watcher> {
        use windows::core::w;
        use windows::Win32::System::DataExchange::{AddClipboardFormatListener, IsClipboardFormatAvailable, RegisterClipboardFormatW, RemoveClipboardFormatListener};
        use windows::Win32::System::Threading::GetCurrentThreadId;
        use windows::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, GetMessageW, HWND_MESSAGE, MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WM_CLIPBOARDUPDATE};

        let (ready, started) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            // SAFETY: a message-only window of a system class, used and destroyed on this thread.
            unsafe {
                let Ok(window) = CreateWindowExW(WINDOW_EX_STYLE(0), w!("STATIC"), None, WINDOW_STYLE(0), 0, 0, 0, 0, Some(HWND_MESSAGE), None, None, None) else { return };
                if AddClipboardFormatListener(window).is_ok() {
                    let secret = [w!("ExcludeClipboardContentFromMonitorProcessing"), w!("CanIncludeInClipboardHistory"), w!("CanUploadToCloudClipboard")].map(|name| RegisterClipboardFormatW(name));
                    let mut message = MSG::default();
                    // The first `GetMessageW` makes the queue that `WM_QUIT` is posted to.
                    let _ = windows::Win32::UI::WindowsAndMessaging::PeekMessageW(&mut message, None, 0, 0, windows::Win32::UI::WindowsAndMessaging::PM_NOREMOVE);
                    let _ = ready.send(GetCurrentThreadId());
                    while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                        if message.message == WM_CLIPBOARDUPDATE && !secret.iter().any(|&format| IsClipboardFormatAvailable(format).is_ok()) {
                            on_copy();
                        }
                    }
                    let _ = RemoveClipboardFormatListener(window);
                }
                let _ = DestroyWindow(window);
            }
        });
        started.recv().ok().map(|thread| Watcher { thread })
    }
}

#[cfg(windows)]
impl Drop for Watcher {
    fn drop(&mut self) {
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_QUIT};
        // SAFETY: posting to our own listener thread.
        let _ = unsafe { PostThreadMessageW(self.thread, WM_QUIT, WPARAM(0), LPARAM(0)) };
    }
}

#[cfg(not(windows))]
impl Watcher {
    pub fn start(_on_copy: impl Fn() + Send + 'static) -> Option<Watcher> {
        None
    }
}

#[cfg(test)]
mod tests {
    // Only starting and stopping: a test never writes to the user's clipboard.
    #[test]
    fn the_listener_starts_and_stops() {
        let watcher = super::Watcher::start(|| {});
        assert_eq!(watcher.is_some(), cfg!(windows));
    }
}
