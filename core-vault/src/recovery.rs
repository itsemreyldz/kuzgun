//! Recovery packages against a lost or reformatted computer: the vault, locked with
//! a password, kept as a file or tucked into an ordinary PNG picture.
//!
//! Hiding in a picture keeps it from a casual look only; someone analysing the file
//! can tell that something is in it. The password is what protects the contents.

use crate::{
    crypto,
    migrator::{self, VaultData},
    Error, Result,
};
use base64::Engine;
use flate2::{read::DeflateDecoder, write::DeflateEncoder, Compression};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{Read, Write},
    path::Path,
};
use zeroize::Zeroizing;

pub const MIN_PASSWORD_CHARS: usize = 10;
const KIND: &str = "kuzgun-recovery";
const MAX_UNPACKED: u64 = 600 * 1024 * 1024;
const MAX_PIXELS: usize = 40_000_000;

#[derive(Serialize, Deserialize)]
struct Package {
    kind: String,
    data: serde_json::Value,
    /// Document files exactly as stored (already encrypted), base64.
    #[serde(default)]
    files: Vec<(String, String)>,
}

fn base64() -> base64::engine::GeneralPurpose {
    base64::engine::general_purpose::STANDARD
}

/// Everything, document files included.
pub fn full(data: &VaultData, blob_dir: &Path, password: &[u8]) -> Result<Vec<u8>> {
    let mut files = Vec::new();
    let stored = data.documents.iter().map(|d| &d.blob).chain(data.snapshots.iter().map(|s| &s.blob));
    for blob in stored {
        let name = format!("{}.bin", blob.id);
        files.push((name.clone(), base64().encode(fs::read(blob_dir.join(&name))?)));
    }
    seal(data.clone(), files, password)
}

/// Small enough for a picture: without history, open tabs and document files.
pub fn compact(data: &VaultData, password: &[u8]) -> Result<Vec<u8>> {
    let mut data = data.clone();
    data.history.clear();
    data.session.clear();
    data.seen.clear();
    data.documents.clear();
    data.snapshots.clear();
    data.bookmarks.iter_mut().for_each(|b| b.cover.clear());
    seal(data, Vec::new(), password)
}

fn seal(data: VaultData, files: Vec<(String, String)>, password: &[u8]) -> Result<Vec<u8>> {
    if String::from_utf8_lossy(password).chars().count() < MIN_PASSWORD_CHARS {
        return Err(Error::InvalidInput("the password is too short"));
    }
    let package = Package { kind: KIND.into(), data: serde_json::to_value(&data)?, files };
    let json = Zeroizing::new(serde_json::to_vec(&package)?);
    let mut encoder = DeflateEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(&json)?;
    let packed = Zeroizing::new(encoder.finish()?);
    crypto::seal(password, &packed)
}

#[derive(Debug)]
pub struct Restored {
    pub data: VaultData,
    /// `(file name, contents)` for the blob folder.
    pub files: Vec<(String, Vec<u8>)>,
}

/// Open a package: the file itself, or a picture it is hidden in.
pub fn open(bytes: &[u8], password: &[u8]) -> Result<Restored> {
    let hidden;
    let sealed = if bytes.starts_with(b"\x89PNG") {
        hidden = reveal(bytes)?;
        &hidden[..]
    } else {
        bytes
    };
    let packed = crypto::open(password, sealed)?;
    let mut json = Zeroizing::new(Vec::new());
    DeflateDecoder::new(packed.as_slice()).take(MAX_UNPACKED).read_to_end(&mut json)?;
    let package: Package = serde_json::from_slice(&json)?;
    if package.kind != KIND {
        return Err(Error::Corrupted("not a recovery package"));
    }
    let mut files = Vec::new();
    for (name, contents) in package.files {
        // A name from a file must not choose where it is written.
        let plain = name.strip_suffix(".bin").is_some_and(|id| id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()));
        if !plain {
            return Err(Error::Corrupted("unexpected file name in the package"));
        }
        files.push((name, base64().decode(contents).map_err(|_| Error::Corrupted("damaged file in the package"))?));
    }
    Ok(Restored { data: migrator::migrate(package.data)?.data, files })
}

// ───────────────────────────── pictures ─────────────────────────────

const BAD_PICTURE: Error = Error::InvalidInput("the picture cannot be read");

/// Any PNG as 8-bit RGBA.
fn pixels(picture: &[u8]) -> Result<(u32, u32, Vec<u8>)> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(picture));
    decoder.set_transformations(png::Transformations::normalize_to_color8() | png::Transformations::ALPHA);
    let mut reader = decoder.read_info().map_err(|_| BAD_PICTURE)?;
    let info = reader.info();
    if info.width as usize * info.height as usize > MAX_PIXELS {
        return Err(Error::InvalidInput("the picture is too large"));
    }
    let mut buffer = vec![0; reader.output_buffer_size().ok_or(BAD_PICTURE)?];
    let frame = reader.next_frame(&mut buffer).map_err(|_| BAD_PICTURE)?;
    buffer.truncate(frame.buffer_size());
    let rgba = match frame.color_type {
        png::ColorType::Rgba => buffer,
        png::ColorType::GrayscaleAlpha => buffer.as_chunks::<2>().0.iter().flat_map(|&[l, a]| [l, l, l, a]).collect(),
        _ => return Err(BAD_PICTURE),
    };
    Ok((frame.width, frame.height, rgba))
}

/// The colour bytes, the only ones that carry hidden bits.
fn carriers(len: usize) -> impl Iterator<Item = usize> {
    (0..len).filter(|i| i % 4 != 3)
}

pub fn capacity(width: u32, height: u32) -> usize {
    (width as usize * height as usize * 3 / 8).saturating_sub(4)
}

/// Write `payload` into the lowest bit of the colours; the picture looks the same.
pub fn hide(picture: &[u8], payload: &[u8]) -> Result<Vec<u8>> {
    let (width, height, mut rgba) = pixels(picture)?;
    if payload.len() > capacity(width, height) {
        return Err(Error::InvalidInput("the picture is too small"));
    }
    let length = u32::try_from(payload.len()).map_err(|_| BAD_PICTURE)?.to_le_bytes();
    let bits = length.iter().chain(payload).flat_map(|byte| (0..8).map(move |i| (byte >> i) & 1));
    for (at, bit) in carriers(rgba.len()).zip(bits) {
        rgba[at] = (rgba[at] & !1) | bit;
    }
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .and_then(|mut writer| writer.write_image_data(&rgba))
        .map_err(|_| BAD_PICTURE)?;
    Ok(out)
}

pub fn reveal(picture: &[u8]) -> Result<Vec<u8>> {
    let (width, height, rgba) = pixels(picture)?;
    let mut bits = carriers(rgba.len()).map(|at| rgba[at] & 1);
    let mut byte = || (0..8).try_fold(0u8, |acc, i| bits.next().map(|bit| acc | (bit << i)));
    let none = Error::Corrupted("nothing is hidden in this picture");
    let mut length = [0u8; 4];
    for slot in &mut length {
        *slot = byte().ok_or(Error::Corrupted("nothing is hidden in this picture"))?;
    }
    let length = u32::from_le_bytes(length) as usize;
    if length == 0 || length > capacity(width, height) {
        return Err(none);
    }
    (0..length).map(|_| byte().ok_or(Error::Corrupted("the hidden data is cut off"))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(width: u32, height: u32) -> Vec<u8> {
        let mut out = Vec::new();
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        let rgb: Vec<u8> = (0..width * height * 3).map(|i| (i % 251) as u8).collect();
        encoder.write_header().unwrap().write_image_data(&rgb).unwrap();
        out
    }

    fn sample() -> VaultData {
        let mut data = VaultData::default();
        data.folders.push("Banka".into());
        data.history.push(crate::migrator::HistoryEntry { url: "https://a.example/".into(), title: "a".into(), last_visit_ms: 1, visits: 1 });
        data
    }

    #[test]
    fn a_picture_carries_the_package_and_looks_the_same() {
        let password = b"uzun bir parola";
        let original = picture(200, 120);
        let hidden = hide(&original, &compact(&sample(), password).unwrap()).unwrap();
        let (_, _, before) = pixels(&original).unwrap();
        let (_, _, after) = pixels(&hidden).unwrap();
        assert!(before.iter().zip(&after).all(|(a, b)| a.abs_diff(*b) <= 1));

        let restored = open(&hidden, password).unwrap();
        assert_eq!(restored.data.folders, ["Banka"]);
        assert!(restored.data.history.is_empty());
        assert!(open(&hidden, b"yanlis parola 1").is_err());
        assert!(open(&original, password).is_err());
        assert!(hide(&picture(10, 10), &[0; 4096]).is_err());
    }

    #[test]
    fn a_full_package_brings_back_history() {
        let dir = std::env::temp_dir();
        let sealed = full(&sample(), &dir, b"uzun bir parola").unwrap();
        assert_eq!(open(&sealed, b"uzun bir parola").unwrap().data.history.len(), 1);
        assert!(full(&sample(), &dir, b"kisa").is_err());
    }
}
