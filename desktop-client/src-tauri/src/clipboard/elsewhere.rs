//! Every other system, through a library.

use super::{Board, Opened, Text};
use zeroize::Zeroizing;

pub struct System;

impl Board for System {
    type Open = arboard::Clipboard;

    fn open(&mut self) -> Option<arboard::Clipboard> {
        arboard::Clipboard::new().ok()
    }
}

impl Opened for arboard::Clipboard {
    fn text(&mut self) -> Option<Text> {
        self.get_text().ok().map(Zeroizing::new)
    }

    fn put(&mut self, text: &str, _secret: bool) -> bool {
        self.set_text(text).is_ok()
    }

    fn clear(&mut self) -> bool {
        arboard::Clipboard::clear(self).is_ok()
    }
}
