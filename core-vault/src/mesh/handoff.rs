//! KUZGUN Drop: a tab, some text or a file that the user sends on purpose to the other
//! device over the open bridge. Everything rides the bridge's encrypted, numbered
//! messages; nothing leaves the local network and nothing is kept here. The receiver
//! is shown what arrived and decides: a file only flows after it has said yes.

use super::{Channel, Message, MAX_CLIP};
use crate::{Error, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};

/// The biggest file that can be dropped.
pub const MAX_FILE: u64 = 200 * 1024 * 1024;
/// Bytes of a file in one message.
pub const PART_BYTES: usize = 512 * 1024;
const MAX_URL: usize = 8192;
const MAX_TITLE: usize = 300;
const MAX_NAME: usize = 255;
/// A part as the wire carries it (base64 of [`PART_BYTES`]).
pub const MAX_PART_TEXT: usize = PART_BYTES.div_ceil(3) * 4;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "what", rename_all = "snake_case")]
pub enum Item {
    /// A page to open.
    Tab { url: String, title: String },
    /// Words to copy.
    Text { text: String },
    /// An offer of a file: its parts follow only after the receiver has accepted.
    File { name: String, size: u64 },
}

fn web_address(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    (lower.starts_with("http://") || lower.starts_with("https://"))
        && url.len() <= MAX_URL
        && !url.chars().any(|c| c.is_control() || c.is_whitespace())
}

fn plain_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= MAX_NAME
        && name != "."
        && name != ".."
        && !name.chars().any(|c| c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
}

impl Item {
    /// A tab to send. Only a web address can be one: nothing else is opened on another device's say-so.
    pub fn tab(url: &str, title: &str) -> Result<Item> {
        let item = Item::Tab { url: url.trim().into(), title: title.chars().take(MAX_TITLE).collect() };
        item.within_limits().then_some(item).ok_or(Error::InvalidInput("only a web address can be sent as a tab"))
    }

    /// An offer to send a file `name` of `size` bytes.
    pub fn file(name: &str, size: u64) -> Result<Item> {
        let item = Item::File { name: name.into(), size };
        item.within_limits().then_some(item).ok_or(Error::InvalidInput("this file cannot be sent"))
    }

    /// Whether the item follows the rules. Both ends check: a device that does not is refused.
    pub fn within_limits(&self) -> bool {
        match self {
            Item::Tab { url, title } => web_address(url) && title.len() <= MAX_TITLE * 4,
            Item::Text { text } => text.len() <= MAX_CLIP,
            Item::File { name, size } => plain_name(name) && *size <= MAX_FILE,
        }
    }
}

pub fn encode_part(bytes: &[u8]) -> String {
    STANDARD.encode(bytes)
}

pub fn decode_part(data: &str) -> Result<Vec<u8>> {
    if data.len() > MAX_PART_TEXT {
        return Err(Error::Corrupted("a part was too long"));
    }
    STANDARD.decode(data).map_err(|_| Error::Corrupted("a part could not be read"))
}

/// What a receiver keeps track of while an accepted file arrives: the parts come in order,
/// never add up to more than was offered, and only the last one ends it.
pub struct Incoming {
    size: u64,
    received: u64,
    next: u32,
}

impl Incoming {
    pub fn new(size: u64) -> Result<Self> {
        if size > MAX_FILE {
            return Err(Error::InvalidInput("this file is too big"));
        }
        Ok(Self { size, received: 0, next: 0 })
    }

    /// Account for part `seq` of `len` bytes; `true` when the file is complete.
    pub fn push(&mut self, seq: u32, last: bool, len: usize) -> Result<bool> {
        let bad = || Error::Corrupted("the file did not arrive as offered");
        let total = self.received.checked_add(len as u64).ok_or_else(bad)?;
        if seq != self.next || total > self.size || last != (total == self.size) {
            return Err(bad());
        }
        self.received = total;
        self.next = self.next.checked_add(1).ok_or_else(bad)?;
        Ok(last)
    }
}

/// Send the parts of an accepted file. `go` is asked before each part with the bytes sent so far
/// (it also reports progress) and returns `false` to stop. `reader` must hold exactly `size` bytes.
pub fn send_file(
    out: &mut Channel,
    stream: &mut impl Write,
    id: u64,
    reader: &mut impl Read,
    size: u64,
    go: &mut dyn FnMut(u64) -> bool,
) -> Result<()> {
    if size > MAX_FILE {
        return Err(Error::InvalidInput("this file is too big"));
    }
    let (mut sent, mut seq) = (0u64, 0u32);
    let mut buffer = vec![0u8; PART_BYTES];
    loop {
        if !go(sent) {
            return Err(Error::InvalidInput("the file was not sent to the end"));
        }
        let want = (size - sent).min(PART_BYTES as u64) as usize;
        reader.read_exact(&mut buffer[..want]).map_err(|_| Error::InvalidInput("the file changed while it was being sent"))?;
        sent += want as u64;
        let last = sent == size;
        out.send(stream, &Message::DropPart { id, seq, last, data: encode_part(&buffer[..want]) })?;
        if last {
            return go(sent).then_some(()).ok_or(Error::InvalidInput("the file was not sent to the end"));
        }
        seq += 1;
    }
}

#[cfg(test)]
mod tests;
