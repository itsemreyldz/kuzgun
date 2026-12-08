//! Other people's mini tools and themes: what a package may contain, how the store's
//! list is checked and what is kept in the vault. Running a tool is the shell's job,
//! inside an interpreter that can reach nothing.

use crate::{migrator::VaultData, Error, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// The store: static files in the project's own repository.
pub const STORE_URL: &str = "https://raw.githubusercontent.com/itsemreyldz/kuzgun/main/store/";
pub const INDEX_FILE: &str = "index.json";
pub const MAX_PACKAGE_BYTES: usize = 512 * 1024;
const MAX_INSTALLED: usize = 40;
const MAX_FIELDS: usize = 12;
const MAX_LISTED: usize = 500;
/// The quiet grey the interface writes with; a theme must keep it readable.
const DIM_TEXT: &str = "#A1A1AA";
const MIN_CONTRAST: f64 = 4.5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Tool,
    Theme,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FieldKind {
    Text,
    Long,
    Number,
    Choice,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Field {
    pub id: String,
    pub label: String,
    pub kind: FieldKind,
    #[serde(default)]
    pub options: Vec<String>,
    /// What the box starts with.
    #[serde(default)]
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Colors {
    pub accent: String,
    pub background: String,
    pub surface: String,
    pub raised: String,
}

/// The theme package in use.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Look {
    pub id: String,
    pub colors: Colors,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Package {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    pub description: String,
    pub kind: Kind,
    /// What a tool is given besides its fields. Only `page`: the open page's text.
    #[serde(default)]
    pub reads: Vec<String>,
    #[serde(default)]
    pub fields: Vec<Field>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub code: String,
    /// A WebAssembly module, base64.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub wasm: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub colors: Option<Colors>,
}

/// One line of the store's list.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    pub description: String,
    pub kind: Kind,
    pub file: String,
    pub sha256: String,
    pub size: usize,
}

fn bad<T>(what: &'static str) -> Result<T> {
    Err(Error::InvalidInput(what))
}

fn slug(text: &str) -> bool {
    (2..=40).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn within(text: &str, max: usize) -> bool {
    !text.trim().is_empty() && text.chars().count() <= max && !text.chars().any(|c| c.is_control() && c != '\n')
}

/// WCAG relative luminance of `#rrggbb`.
fn luminance(colour: &str) -> Option<f64> {
    let hex = colour.strip_prefix('#').filter(|h| h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit()))?;
    let channel = |at: usize| {
        let value = f64::from(u8::from_str_radix(&hex[at..at + 2], 16).unwrap_or(0)) / 255.0;
        if value <= 0.04045 { value / 12.92 } else { ((value + 0.055) / 1.055).powf(2.4) }
    };
    Some(0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4))
}

fn readable(text: &str, ground: &str) -> bool {
    match (luminance(text), luminance(ground)) {
        (Some(a), Some(b)) => (a.max(b) + 0.05) / (a.min(b) + 0.05) >= MIN_CONTRAST,
        _ => false,
    }
}

fn check_field(field: &Field) -> Result<()> {
    // `page` is where the open page is handed over.
    if !slug_or_letter(&field.id) || field.id == "page" || !within(&field.label, 60) || field.value.chars().count() > 2000 {
        return bad("a field of the package is unusable");
    }
    let choices = field.options.len();
    if (field.kind == FieldKind::Choice) != (choices > 0) || choices > 40 || !field.options.iter().all(|o| within(o, 60)) {
        return bad("a choice field needs its options, and only it has them");
    }
    Ok(())
}

fn slug_or_letter(id: &str) -> bool {
    (1..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// A package file, checked completely.
pub fn parse(bytes: &[u8]) -> Result<Package> {
    if bytes.len() > MAX_PACKAGE_BYTES {
        return bad("the package is too large");
    }
    let package: Package = serde_json::from_slice(bytes).map_err(|_| Error::InvalidInput("not a KUZGUN package"))?;
    check(&package)?;
    Ok(package)
}

fn check(p: &Package) -> Result<()> {
    if !slug(&p.id) || !within(&p.name, 60) || !within(&p.author, 60) || !within(&p.description, 300) || semver::Version::parse(&p.version).is_err() {
        return bad("the package's name, version or description is unusable");
    }
    match p.kind {
        Kind::Tool => {
            if p.colors.is_some() || p.code.is_empty() == p.wasm.is_empty() {
                return bad("a tool has either code or wasm, and no colours");
            }
            if p.reads.iter().any(|r| r != "page") || p.reads.len() > 1 {
                return bad("the package asks for something KUZGUN does not give");
            }
            if p.fields.len() > MAX_FIELDS {
                return bad("too many fields");
            }
            p.fields.iter().try_for_each(check_field)?;
            let ids: std::collections::BTreeSet<&str> = p.fields.iter().map(|f| f.id.as_str()).collect();
            if ids.len() != p.fields.len() {
                return bad("two fields share a name");
            }
        }
        Kind::Theme => {
            let Some(c) = &p.colors else { return bad("a theme needs its colours") };
            if !p.code.is_empty() || !p.wasm.is_empty() || !p.fields.is_empty() || !p.reads.is_empty() {
                return bad("a theme is only colours");
            }
            let grounds = [&c.background, &c.surface, &c.raised];
            if !grounds.iter().all(|g| readable(DIM_TEXT, g)) || !grounds[..2].iter().all(|g| readable(&c.accent, g)) {
                return bad("the theme's colours would be hard to read");
            }
        }
    }
    Ok(())
}

/// The store's list. File names are plain names inside the store folder.
pub fn parse_index(bytes: &[u8]) -> Result<Vec<Entry>> {
    #[derive(Deserialize)]
    struct Index {
        packages: Vec<Entry>,
    }
    let index: Index = serde_json::from_slice(bytes).map_err(|_| Error::Corrupted("the store's list cannot be read"))?;
    let plain = |file: &str| file.strip_suffix(".json").is_some_and(slug);
    let sound = index.packages.len() <= MAX_LISTED
        && index.packages.iter().all(|e| {
            slug(&e.id) && within(&e.name, 60) && within(&e.author, 60) && within(&e.description, 300) && plain(&e.file) && e.size <= MAX_PACKAGE_BYTES
        });
    if !sound {
        return Err(Error::Corrupted("the store's list cannot be used"));
    }
    Ok(index.packages)
}

/// A downloaded package must be byte for byte what the list names.
pub fn check_download(entry: &Entry, bytes: &[u8]) -> Result<Package> {
    let hex: String = Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect();
    if bytes.len() != entry.size || hex != entry.sha256.to_ascii_lowercase() {
        return Err(Error::Corrupted("the downloaded package does not match the store's list"));
    }
    let package = parse(bytes)?;
    if package.id != entry.id || package.version != entry.version || package.kind != entry.kind {
        return Err(Error::Corrupted("the package is not the one listed"));
    }
    Ok(package)
}

/// Add a package, or replace the one with the same id.
pub fn install(data: &mut VaultData, package: Package) -> Result<()> {
    check(&package)?;
    let store = &mut data.addons;
    match store.packages.iter().position(|p| p.id == package.id) {
        Some(at) => store.packages[at] = package.clone(),
        None if store.packages.len() >= MAX_INSTALLED => return bad("too many packages are installed"),
        None => store.packages.push(package.clone()),
    }
    // An updated theme in use takes its new colours.
    if store.look.as_ref().is_some_and(|l| l.id == package.id) {
        store.look = package.colors.map(|colors| Look { id: package.id, colors });
    }
    Ok(())
}

pub fn remove(data: &mut VaultData, id: &str) {
    data.addons.packages.retain(|p| p.id != id);
    if data.addons.look.as_ref().is_some_and(|l| l.id == id) {
        data.addons.look = None;
    }
}

/// Use an installed theme; an empty id goes back to KUZGUN's own look.
pub fn use_theme(data: &mut VaultData, id: &str) -> Result<()> {
    data.addons.look = if id.is_empty() {
        None
    } else {
        let colors = data.addons.packages.iter().find(|p| p.id == id).and_then(|p| p.colors.clone());
        Some(Look { id: id.into(), colors: colors.ok_or(Error::InvalidInput("no such theme is installed"))? })
    };
    Ok(())
}

#[cfg(test)]
mod tests;
