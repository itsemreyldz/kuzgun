//! Test builds keep what would go to the clipboard in memory, so a test run never overwrites the
//! user's. Everything in front of it is the real thing.

use super::{Board, Opened, Text};
use parking_lot::Mutex;
use zeroize::Zeroizing;

pub static PRETEND: Mutex<String> = Mutex::new(String::new());

pub struct System;
pub struct Open;

impl Board for System {
    type Open = Open;

    fn open(&mut self) -> Option<Open> {
        Some(Open)
    }
}

impl Opened for Open {
    fn text(&mut self) -> Option<Text> {
        Some(Zeroizing::new(PRETEND.lock().clone()))
    }

    fn put(&mut self, text: &str, _secret: bool) -> bool {
        *PRETEND.lock() = text.to_string();
        // Lets a test read the clipboard after the process that wrote it has ended.
        if let Some(path) = std::env::var_os("KUZGUN_E2E_CLIPBOARD_FILE") {
            let _ = std::fs::write(path, text);
        }
        true
    }

    fn clear(&mut self) -> bool {
        self.put("", false)
    }
}
