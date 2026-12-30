//! Windows' clipboard, opened in the name of a window of our own.

use super::{Board, Opened, Text};
use windows::core::w;
use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, HWND};
use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, GetClipboardData, OpenClipboard, RegisterClipboardFormatW, SetClipboardData};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::System::Ole::CF_UNICODETEXT;
use windows::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, HWND_MESSAGE, WINDOW_EX_STYLE, WINDOW_STYLE};
use zeroize::Zeroizing;

/// More than this is a file somebody copied as text, not something to look an address up in.
const MOST_BYTES: usize = 32 * 1024 * 1024;

pub struct System;

/// Lives only as long as the clipboard is open: a window that stayed would have to answer
/// messages from every program that copies something later.
struct Owner(HWND);

impl Owner {
    fn new() -> Option<Self> {
        // SAFETY: a message-only window of a system class, destroyed by the same thread.
        unsafe { CreateWindowExW(WINDOW_EX_STYLE(0), w!("STATIC"), None, WINDOW_STYLE(0), 0, 0, 0, 0, Some(HWND_MESSAGE), None, None, None) }.ok().map(Owner)
    }
}

impl Drop for Owner {
    fn drop(&mut self) {
        // SAFETY: made by `new` on this thread.
        let _ = unsafe { DestroyWindow(self.0) };
    }
}

/// The open clipboard. Closed before its window goes.
pub struct Open {
    _owner: Owner,
}

impl Board for System {
    type Open = Open;

    fn open(&mut self) -> Option<Open> {
        let owner = Owner::new()?;
        // SAFETY: the window is ours and outlives the opening.
        unsafe { OpenClipboard(Some(owner.0)) }.ok()?;
        Some(Open { _owner: owner })
    }
}

impl Drop for Open {
    fn drop(&mut self) {
        // SAFETY: opened by this thread, which never left it.
        let _ = unsafe { CloseClipboard() };
    }
}

/// Memory of the clipboard's kind, freed unless Windows takes it over.
struct Block(HGLOBAL);

impl Block {
    fn holding<T: Copy>(items: &[T]) -> Option<Self> {
        // SAFETY: the block is as large as what is copied into it and is not shared yet.
        unsafe {
            let block = Block(GlobalAlloc(GMEM_MOVEABLE, size_of_val(items).max(1)).ok()?);
            let to = GlobalLock(block.0).cast::<T>();
            if to.is_null() {
                return None;
            }
            std::ptr::copy_nonoverlapping(items.as_ptr(), to, items.len());
            let _ = GlobalUnlock(block.0);
            Some(block)
        }
    }

    fn give(self, format: u32) -> bool {
        // SAFETY: the clipboard is open and emptied by us; on success the memory is Windows'.
        let taken = unsafe { SetClipboardData(format, Some(HANDLE(self.0 .0))) }.is_ok();
        if taken {
            std::mem::forget(self);
        }
        taken
    }
}

impl Drop for Block {
    fn drop(&mut self) {
        // SAFETY: still ours.
        let _ = unsafe { GlobalFree(Some(self.0)) };
    }
}

impl Opened for Open {
    fn text(&mut self) -> Option<Text> {
        // SAFETY: the handle and what it points to are valid while the clipboard is open, which
        // `self` guarantees; the length is the block's own.
        unsafe {
            let block = HGLOBAL(GetClipboardData(u32::from(CF_UNICODETEXT.0)).ok()?.0);
            let bytes = GlobalSize(block);
            if bytes > MOST_BYTES {
                return None;
            }
            let from = GlobalLock(block).cast::<u16>();
            if from.is_null() {
                return None;
            }
            let units = std::slice::from_raw_parts(from, bytes / 2);
            let end = units.iter().position(|&u| u == 0).unwrap_or(units.len());
            // Room for the longest it can become: growing would leave unwiped pieces behind.
            let mut text = Zeroizing::new(String::with_capacity(end * 3));
            text.extend(char::decode_utf16(units[..end].iter().copied()).map(|c| c.unwrap_or(char::REPLACEMENT_CHARACTER)));
            let _ = GlobalUnlock(block);
            Some(text)
        }
    }

    fn put(&mut self, text: &str, secret: bool) -> bool {
        let mut units = Zeroizing::new(Vec::with_capacity(text.len() + 1));
        units.extend(text.encode_utf16().chain([0]));
        let Some(block) = Block::holding(&units) else { return false };
        // SAFETY: the clipboard is open.
        if unsafe { EmptyClipboard() }.is_err() || !block.give(u32::from(CF_UNICODETEXT.0)) {
            return false;
        }
        if !secret {
            return true;
        }
        let kept_out = [w!("CanIncludeInClipboardHistory"), w!("CanUploadToCloudClipboard")].into_iter().all(|name| {
            // SAFETY: a constant, terminated name.
            let format = unsafe { RegisterClipboardFormatW(name) };
            format != 0 && Block::holding(&[0u32]).is_some_and(|no| no.give(format))
        });
        // A secret that would end up in the history does not stay.
        if !kept_out {
            self.clear();
        }
        kept_out
    }

    fn clear(&mut self) -> bool {
        // SAFETY: the clipboard is open.
        unsafe { EmptyClipboard() }.is_ok()
    }
}
