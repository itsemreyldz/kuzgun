//! Local memory: the cleaned text of pages the user read, kept so they can be
//! found again by what they said. One encrypted file per page; the key lives in
//! the vault. Files of different vaults share the folder and cannot be told
//! apart: each vault sees and removes only what its own key opens.

use crate::{crypto, memory::SecureKey, Error, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};
use zeroize::Zeroize;

mod query;
pub use query::{fold, parse_query, worth_keeping, Query};

pub const MAX_PAGES: usize = 3000;
/// Characters of one page that are kept.
pub const MAX_TEXT: usize = 24_000;

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Page {
    pub url: String,
    pub title: String,
    pub text: String,
    pub seen_ms: u64,
    /// Meaning of the page as the user's own model sees it; empty without one.
    #[serde(default)]
    pub vector: Vec<f32>,
    #[serde(default)]
    pub model: String,
}

impl Drop for Page {
    fn drop(&mut self) {
        self.url.zeroize();
        self.title.zeroize();
        self.text.zeroize();
    }
}

pub fn new_key() -> Result<String> {
    Ok(crypto::random_bytes::<32>()?.iter().map(|b| format!("{b:02x}")).collect())
}

pub struct Store {
    dir: PathBuf,
    key: SecureKey,
}

impl Store {
    pub fn new(dir: &Path, key_hex: &str) -> Result<Store> {
        let bytes: Option<Vec<u8>> = (key_hex.is_ascii() && key_hex.len() == 64)
            .then(|| (0..64).step_by(2).map(|i| u8::from_str_radix(&key_hex[i..i + 2], 16).ok()).collect())
            .flatten();
        let mut bytes = bytes.ok_or(Error::Corrupted("bad memory key"))?;
        let key = SecureKey::from_slice(&bytes);
        bytes.zeroize();
        Ok(Store { dir: dir.to_path_buf(), key: key? })
    }

    /// The file of an address. Keyed, so the folder does not tell which pages are in it.
    fn name(&self, url: &str) -> String {
        blake3::keyed_hash(self.key.expose(), url.as_bytes()).to_hex()[..32].to_string()
    }

    fn file(&self, name: &str) -> PathBuf {
        self.dir.join(format!("{name}.bin"))
    }

    /// Keep a page, replacing what was kept of the same address.
    pub fn put(&self, page: &Page) -> Result<()> {
        let mut page = page.clone();
        if let Some((cut, _)) = page.text.char_indices().nth(MAX_TEXT) {
            page.text.truncate(cut);
        }
        let name = self.name(&page.url);
        let plain = zeroize::Zeroizing::new(serde_json::to_vec(&page)?);
        let sealed = crypto::encrypt(&self.key, &plain, name.as_bytes())?;
        fs::create_dir_all(&self.dir)?;
        let temporary = self.file(&name).with_extension("tmp");
        fs::write(&temporary, sealed)?;
        fs::rename(&temporary, self.file(&name))?;
        Ok(())
    }

    fn read(&self, path: &Path) -> Option<Page> {
        let name = path.file_stem()?.to_str()?;
        let sealed = fs::read(path).ok()?;
        let plain = crypto::decrypt(&self.key, &sealed, name.as_bytes()).ok()?;
        serde_json::from_slice(&plain).ok()
    }

    pub fn get(&self, url: &str) -> Option<Page> {
        self.read(&self.file(&self.name(url)))
    }

    fn own(&self) -> Vec<(PathBuf, Page)> {
        let Ok(entries) = fs::read_dir(&self.dir) else { return Vec::new() };
        entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|e| e == "bin"))
            .filter_map(|p| self.read(&p).map(|page| (p, page)))
            .collect()
    }

    /// Every page this key opens, newest first. The oldest beyond the cap are removed.
    pub fn all(&self) -> Vec<Page> {
        let mut own = self.own();
        own.sort_by_key(|(_, page)| std::cmp::Reverse(page.seen_ms));
        for (path, _) in own.drain(own.len().min(MAX_PAGES)..) {
            let _ = fs::remove_file(path);
        }
        own.into_iter().map(|(_, page)| page).collect()
    }

    /// How many files the folder holds, whoever they belong to.
    pub fn files(&self) -> usize {
        fs::read_dir(&self.dir).map_or(0, |entries| entries.count())
    }

    pub fn remove(&self, url: &str) {
        let _ = fs::remove_file(self.file(&self.name(url)));
    }

    /// Remove this vault's pages; says how many there were.
    pub fn clear(&self) -> usize {
        self.own().into_iter().filter(|(path, _)| fs::remove_file(path).is_ok()).count()
    }
}

#[cfg(test)]
mod tests;
