//! Reading a manifest and unpacking an extension safely.

use super::*;

#[derive(Debug, Clone, PartialEq)]
pub struct Manifest {
    pub name: String,
    pub version: String,
    pub description: String,
    pub permissions: Vec<String>,
    /// Sites it can read and change: host permissions and content-script matches.
    pub hosts: Vec<String>,
    pub all_sites: bool,
    pub popup: Option<String>,
    pub options: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub(super) struct RawManifest {
    pub(super) manifest_version: u32,
    pub(super) name: String,
    pub(super) version: String,
    pub(super) description: String,
    pub(super) default_locale: String,
    pub(super) permissions: Vec<serde_json::Value>,
    pub(super) optional_permissions: Vec<serde_json::Value>,
    pub(super) host_permissions: Vec<String>,
    pub(super) optional_host_permissions: Vec<String>,
    pub(super) content_scripts: Vec<RawContentScript>,
    pub(super) action: RawAction,
    pub(super) options_page: String,
    pub(super) options_ui: RawOptions,
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub(super) struct RawContentScript {
    pub(super) matches: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub(super) struct RawAction {
    pub(super) default_popup: String,
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub(super) struct RawOptions {
    pub(super) page: String,
}

pub(super) fn read_limited(path: &Path, limit: u64) -> Option<Vec<u8>> {
    let file = fs::File::open(path).ok()?;
    let mut out = Vec::new();
    file.take(limit + 1).read_to_end(&mut out).ok()?;
    (out.len() as u64 <= limit).then_some(out)
}

/// `__MSG_key__` looked up in the extension's own translations.
pub(super) fn translate(dir: &Path, default_locale: &str, text: &str) -> String {
    let Some(key) = text.strip_prefix("__MSG_").and_then(|t| t.strip_suffix("__")) else { return text.to_string() };
    ["tr", default_locale, "en"]
        .iter()
        .filter(|l| !l.is_empty() && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
        .filter_map(|l| read_limited(&dir.join("_locales").join(l).join("messages.json"), MAX_MANIFEST_BYTES))
        .filter_map(|bytes| serde_json::from_slice::<serde_json::Map<String, serde_json::Value>>(&bytes).ok())
        .find_map(|messages| {
            messages
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case(key))
                .and_then(|(_, v)| v.get("message")?.as_str().map(str::to_string))
        })
        .unwrap_or_default()
}

/// A page inside the extension folder, or nothing.
pub(super) fn page_in(dir: &Path, relative: &str) -> Option<String> {
    let path = relative.trim_start_matches('/');
    let file = path.split(['?', '#']).next()?;
    let inside = !file.is_empty() && !file.contains(['\\', ':']) && file.split('/').all(|part| part != ".." && !part.is_empty());
    (inside && dir.join(file).is_file()).then(|| path.to_string())
}

pub(super) fn clip(text: &str, max: usize) -> String {
    text.trim().chars().take(max).collect()
}

pub(super) fn covers_every_site(pattern: &str) -> bool {
    pattern == "<all_urls>" || pattern.split_once("://").is_some_and(|(_, rest)| rest == "*" || rest.starts_with("*/"))
}

pub fn read_manifest(dir: &Path) -> CmdResult<Manifest> {
    let bytes = read_limited(&dir.join("manifest.json"), MAX_MANIFEST_BYTES)
        .ok_or_else(|| manifest_error("manifest.json is missing or too large"))?;
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes);
    let raw: RawManifest = serde_json::from_slice(bytes).map_err(|_| manifest_error("manifest.json cannot be read"))?;
    if raw.manifest_version != 3 {
        return Err(CmdError::new("ext_version", "only Manifest V3 extensions are supported"));
    }
    let strings = |list: &[serde_json::Value]| -> Vec<String> {
        list.iter().filter_map(|v| v.as_str()).take(MAX_LIST).map(|s| clip(s, 200)).collect()
    };
    let permissions = strings(&raw.permissions);
    if permissions.iter().chain(&strings(&raw.optional_permissions)).any(|p| FORBIDDEN.contains(&p.as_str())) {
        return Err(CmdError::new("ext_forbidden", "the extension asks to reach outside the browser"));
    }
    let name = clip(&translate(dir, &raw.default_locale, &raw.name), 80);
    if name.is_empty() {
        return Err(manifest_error("the extension has no name"));
    }
    let parts: Vec<&str> = raw.version.split('.').collect();
    if parts.len() > 4 || !parts.iter().all(|p| !p.is_empty() && p.len() <= 9 && p.bytes().all(|b| b.is_ascii_digit())) {
        return Err(manifest_error("the version number is not valid"));
    }
    let hosts: BTreeSet<String> = raw
        .host_permissions
        .iter()
        .chain(&raw.optional_host_permissions)
        .chain(raw.content_scripts.iter().flat_map(|c| &c.matches))
        .take(MAX_LIST)
        .map(|h| clip(h, 200))
        .collect();
    let options = if raw.options_ui.page.is_empty() { &raw.options_page } else { &raw.options_ui.page };
    Ok(Manifest {
        name,
        description: clip(&translate(dir, &raw.default_locale, &raw.description), 300),
        popup: page_in(dir, &raw.action.default_popup),
        options: page_in(dir, options),
        version: raw.version,
        permissions,
        all_sites: hosts.iter().any(|h| covers_every_site(h)),
        hosts: hosts.into_iter().collect(),
    })
}

// ───────────────────────────── unpacking ─────────────────────────────

/// Running totals shared by folder copies and archive extraction.
#[derive(Default)]
pub(super) struct Budget {
    pub(super) files: usize,
    pub(super) bytes: u64,
}

impl Budget {
    pub(super) fn write(&mut self, source: &mut impl Read, target: &Path) -> CmdResult<()> {
        self.files += 1;
        if self.files > MAX_FILES {
            return Err(too_large());
        }
        let mut out = Vec::new();
        source.take(MAX_FILE_BYTES + 1).read_to_end(&mut out).map_err(archive_error)?;
        self.bytes += out.len() as u64;
        if out.len() as u64 > MAX_FILE_BYTES || self.bytes > MAX_TOTAL_BYTES {
            return Err(too_large());
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(io_error)?;
        }
        fs::write(target, out).map_err(io_error)
    }
}

pub(super) fn copy_folder(from: &Path, to: &Path, budget: &mut Budget, depth: usize) -> CmdResult<()> {
    if depth > MAX_DEPTH {
        return Err(too_large());
    }
    fs::create_dir_all(to).map_err(io_error)?;
    for entry in fs::read_dir(from).map_err(io_error)? {
        let entry = entry.map_err(io_error)?;
        let kind = entry.file_type().map_err(io_error)?;
        let name = entry.file_name();
        // Version-control folders are not part of the extension.
        if name == ".git" {
            continue;
        }
        if kind.is_symlink() {
            return Err(archive_error("links are not allowed in an extension folder"));
        }
        if kind.is_dir() {
            copy_folder(&entry.path(), &to.join(&name), budget, depth + 1)?;
        } else {
            budget.write(&mut fs::File::open(entry.path()).map_err(io_error)?, &to.join(&name))?;
        }
    }
    Ok(())
}

/// Where the zip data of a `.zip` or `.crx` starts. CRX signatures are not checked.
pub(super) fn zip_start(bytes: &[u8]) -> CmdResult<usize> {
    if !bytes.starts_with(b"Cr24") {
        return Ok(0);
    }
    let word = |at: usize| -> CmdResult<usize> {
        let four = bytes.get(at..at + 4).ok_or_else(|| archive_error("truncated CRX"))?;
        Ok(u32::from_le_bytes([four[0], four[1], four[2], four[3]]) as usize)
    };
    let start = match word(4)? {
        3 => 12usize.saturating_add(word(8)?),
        2 => 16usize.saturating_add(word(8)?).saturating_add(word(12)?),
        _ => return Err(archive_error("unknown CRX version")),
    };
    if start >= bytes.len() {
        return Err(archive_error("truncated CRX"));
    }
    Ok(start)
}

pub(super) fn unpack(archive: &Path, to: &Path) -> CmdResult<()> {
    let size = fs::metadata(archive).map_err(archive_error)?.len();
    if size > MAX_ARCHIVE_BYTES {
        return Err(too_large());
    }
    let bytes = fs::read(archive).map_err(archive_error)?;
    let start = zip_start(&bytes)?;
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(&bytes[start..])).map_err(archive_error)?;
    if zip.len() > MAX_FILES {
        return Err(too_large());
    }
    let mut budget = Budget::default();
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(archive_error)?;
        let name = entry.name().map_err(archive_error)?.replace('\\', "/");
        let name = name.trim_end_matches('/');
        // Plain relative paths only: no climbing, no drives, no absolute names.
        let safe = !name.is_empty()
            && !name.contains(':')
            && name.split('/').all(|part| !part.is_empty() && part != "." && part != "..")
            && name.split('/').count() <= MAX_DEPTH;
        if !safe || entry.is_symlink() {
            return Err(archive_error("the archive contains an unsafe path"));
        }
        let target = name.split('/').fold(to.to_path_buf(), |path, part| path.join(part));
        if entry.is_dir() {
            fs::create_dir_all(target).map_err(io_error)?;
        } else {
            budget.write(&mut entry, &target)?;
        }
    }
    Ok(())
}

/// Archives often wrap everything in one folder; lift it.
pub(super) fn flatten(dir: &Path) -> CmdResult<()> {
    if dir.join("manifest.json").is_file() {
        return Ok(());
    }
    let entries: Vec<PathBuf> = fs::read_dir(dir).map_err(io_error)?.flatten().map(|e| e.path()).collect();
    if let [only] = entries.as_slice() {
        if only.join("manifest.json").is_file() {
            let aside = dir.with_extension("inner");
            fs::rename(only, &aside).map_err(io_error)?;
            fs::remove_dir(dir).map_err(io_error)?;
            fs::rename(aside, dir).map_err(io_error)?;
        }
    }
    Ok(())
}

// ───────────────────────────── the installed set ─────────────────────────────
