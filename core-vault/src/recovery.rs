//! Recovery packages against a lost or reformatted computer, or for moving to a new one:
//! the vault, locked with a password, kept as one `.kuzgun-vault` file or tucked into
//! an ordinary PNG picture.
//!
//! Hiding in a picture keeps it from a casual look only; someone analysing the file
//! can tell that something is in it. The password is what protects the contents.

use crate::{
    crypto,
    migrator::{self, VaultData},
    Error, Result, Vault,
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
/// Folders next to the vault that hold encrypted files of their own.
pub const BLOBS: &str = "blobs";
pub const MEMORY: &str = "recall";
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
    /// Pages of the local memory, as stored; their key travels in `data`.
    #[serde(default)]
    memory: Vec<(String, String)>,
}

fn base64() -> base64::engine::GeneralPurpose {
    base64::engine::general_purpose::STANDARD
}

/// A name that stays inside its folder: what blobs and memory pages are called.
fn plain(name: &str) -> bool {
    name.strip_suffix(".bin").is_some_and(|id| id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// Everything: document files and the local memory included.
pub fn full(data: &VaultData, vault_dir: &Path, password: &[u8]) -> Result<Vec<u8>> {
    let mut files = Vec::new();
    let stored = data.documents.iter().map(|d| &d.blob).chain(data.snapshots.iter().map(|s| &s.blob)).chain(&data.own_wallpaper);
    for blob in stored {
        let name = format!("{}.bin", blob.id);
        files.push((name.clone(), base64().encode(fs::read(vault_dir.join(BLOBS).join(&name))?)));
    }
    let mut memory = Vec::new();
    if let Ok(entries) = fs::read_dir(vault_dir.join(MEMORY)) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if plain(&name) {
                memory.push((name, base64().encode(fs::read(entry.path())?)));
            }
        }
    }
    seal(data.clone(), files, memory, password)
}

/// Small enough for a picture: without history, open tabs and document files.
pub fn compact(data: &VaultData, password: &[u8]) -> Result<Vec<u8>> {
    let mut data = data.clone();
    data.history.clear();
    data.session.clear();
    data.capsules.clear();
    data.seen.clear();
    data.documents.clear();
    data.snapshots.clear();
    data.own_wallpaper = None;
    data.bookmarks.iter_mut().for_each(|b| b.cover.clear());
    seal(data, Vec::new(), Vec::new(), password)
}

fn seal(data: VaultData, files: Vec<(String, String)>, memory: Vec<(String, String)>, password: &[u8]) -> Result<Vec<u8>> {
    if String::from_utf8_lossy(password).chars().count() < MIN_PASSWORD_CHARS {
        return Err(Error::InvalidInput("the password is too short"));
    }
    let package = Package { kind: KIND.into(), data: serde_json::to_value(&data)?, files, memory };
    let json = Zeroizing::new(serde_json::to_vec(&package)?);
    // Never write a file that could not be opened again.
    if json.len() as u64 > MAX_UNPACKED {
        return Err(Error::InvalidInput("too much to put in one package"));
    }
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
    /// The same for the local memory.
    pub memory: Vec<(String, Vec<u8>)>,
}

fn unpack(entries: Vec<(String, String)>) -> Result<Vec<(String, Vec<u8>)>> {
    entries
        .into_iter()
        .map(|(name, contents)| {
            // A name from a file must not choose where it is written.
            if !plain(&name) {
                return Err(Error::Corrupted("unexpected file name in the package"));
            }
            Ok((name, base64().decode(contents).map_err(|_| Error::Corrupted("damaged file in the package"))?))
        })
        .collect()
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
    let files = unpack(package.files)?;
    let memory = unpack(package.memory)?;
    Ok(Restored { data: migrator::migrate(package.data)?.data, files, memory })
}

/// Make the vault of a new computer or phone from a package; its password becomes the
/// master password. An existing vault is never overwritten, and the package is opened
/// completely before anything is created, so a wrong password leaves no trace.
pub fn restore_into(dir: &Path, package: &[u8], password: &[u8]) -> Result<Vault> {
    if Vault::exists(dir) {
        return Err(Error::AlreadyExists);
    }
    let restored = open(package, password)?;
    let mut vault = Vault::create(dir, password)?;
    for (folder, entries) in [(BLOBS, restored.files), (MEMORY, restored.memory)] {
        if !entries.is_empty() {
            fs::create_dir_all(dir.join(folder))?;
        }
        for (name, contents) in entries {
            fs::write(dir.join(folder).join(name), contents)?;
        }
    }
    *vault.data_mut() = restored.data;
    vault.save()?;
    Ok(vault)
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
mod tests;
