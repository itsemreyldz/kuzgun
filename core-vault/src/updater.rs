//! Serverless auto-update.
//!
//! Releases are published as plain static files (GitHub Releases):
//!
//! * `latest.json`      – the [`Manifest`]
//! * `latest.json.sig`  – base64 Ed25519 signature over the *raw bytes* of
//!   `latest.json`
//!
//! The manifest is the only thing that is signed; it carries the BLAKE3 hash
//! and size of every artifact and of the filter list, so everything it points
//! to is authenticated transitively. Downgrades and prereleases are refused
//! unless explicitly allowed.

pub mod journal;

use crate::crypto::blake3_hex;
use crate::shield::{ReloadReport, Shield};
use crate::{Error, Result};
use base64::Engine;
use ed25519_dalek::{Signature, VerifyingKey};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const DEFAULT_MANIFEST_URL: &str =
    "https://github.com/itsemreyldz/kuzgun/releases/latest/download/latest.json";
pub const DEFAULT_SIGNATURE_URL: &str =
    "https://github.com/itsemreyldz/kuzgun/releases/latest/download/latest.json.sig";

const MAX_MANIFEST_BYTES: usize = 1024 * 1024;
const MAX_SIGNATURE_BYTES: usize = 4 * 1024;
const MAX_FILTER_BYTES: usize = 16 * 1024 * 1024;
const MAX_ARTIFACT_BYTES: u64 = 1024 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlatformAsset {
    pub url: String,
    /// Tauri updater (minisign) signature of the artifact. Unused by this
    /// module; kept so the same `latest.json` serves both updaters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signature: Option<String>,
    /// Lower-case hex BLAKE3 of the artifact.
    pub blake3: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FilterRef {
    /// Monotonic serial; a list is installed only if it is newer.
    pub serial: u64,
    pub url: String,
    pub blake3: String,
    #[serde(default)]
    pub version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Manifest {
    pub version: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub pub_date: String,
    /// Keyed by `"<os>-<arch>"`, e.g. `windows-x86_64`, `macos-aarch64`.
    #[serde(default)]
    pub platforms: BTreeMap<String, PlatformAsset>,
    #[serde(default)]
    pub filters: Option<FilterRef>,
}

/// A filter list that was verified and hot-loaded.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FilterUpdate {
    pub serial: u64,
    pub report: ReloadReport,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateInfo {
    pub version: String,
    pub notes: String,
    pub url: String,
    pub blake3: String,
    pub size: u64,
}

/// `"<os>-<arch>"` for the running binary, using the same keys as the Tauri
/// updater's static manifest (`windows-x86_64`, `linux-x86_64`,
/// `darwin-aarch64`, …) so one `latest.json` can serve both updaters.
pub fn current_target() -> String {
    let os = match std::env::consts::OS {
        "macos" => "darwin",
        other => other,
    };
    format!("{os}-{}", std::env::consts::ARCH)
}

/// Decode a base64 Ed25519 public key (32 bytes).
/// Ed25519 public key that authenticates `latest.json` for every client
/// (the matching secret is held offline; see `examples/release_tool.rs`).
pub const CORE_UPDATE_PUBKEY_B64: &str = "LjyitSlJha3Y/SBuyeYthvheq7h1pBYbwGELO8bkN/g=";

pub fn pubkey_from_b64(b64: &str) -> Result<[u8; 32]> {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|_| Error::Manifest("public key is not valid base64".into()))?;
    raw.try_into().map_err(|_| Error::Manifest("public key must be 32 bytes".into()))
}

/// Test builds may ask a server on this computer; the feature is never part of a release.
#[cfg(feature = "loopback-updates")]
const LOOPBACK: &str = "http://127.0.0.1:";

fn require_https(url: &str) -> Result<()> {
    #[cfg(feature = "loopback-updates")]
    if url.starts_with(LOOPBACK) {
        return Ok(());
    }
    if url.starts_with("https://") {
        Ok(())
    } else {
        Err(Error::Manifest(format!("refusing non-https url: {url}")))
    }
}

fn require_hash(h: &str) -> Result<()> {
    if h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err(Error::Manifest("malformed blake3 hash".into()))
    }
}

/// Verify the detached Ed25519 signature over `raw` and parse the manifest.
pub fn verify_manifest(raw: &[u8], signature_b64: &str, pubkey: &[u8; 32]) -> Result<Manifest> {
    let sig_bytes = base64::engine::general_purpose::STANDARD
        .decode(signature_b64.trim())
        .map_err(|_| Error::Signature)?;
    let sig_arr: [u8; 64] = sig_bytes.try_into().map_err(|_| Error::Signature)?;
    let key = VerifyingKey::from_bytes(pubkey).map_err(|_| Error::Signature)?;
    key.verify_strict(raw, &Signature::from_bytes(&sig_arr))
        .map_err(|_| Error::Signature)?;
    let manifest: Manifest = serde_json::from_slice(raw)?;
    Version::parse(&manifest.version)
        .map_err(|e| Error::Manifest(format!("bad manifest version: {e}")))?;
    Ok(manifest)
}

/// Decide whether `manifest` offers an upgrade over `current` for `target`.
pub fn check_update(
    manifest: &Manifest,
    current: &str,
    target: &str,
    allow_prerelease: bool,
) -> Result<Option<UpdateInfo>> {
    if !release_allowed(&manifest.version, current, allow_prerelease, None)? {
        return Ok(None);
    }
    manifest.platforms.get(target).map(|asset| artifact_info(manifest, asset)).transpose()
}

/// Use SemVer precedence (build metadata cannot grant an upgrade or rollback).
/// Only the explicit rollback action supplies a previously run version.
pub fn release_allowed(remote: &str, current: &str, beta: bool, previous: Option<&str>) -> Result<bool> {
    let parse = |v: &str| Version::parse(v).map_err(|e| Error::Manifest(e.to_string()));
    let version = parse(remote)?;
    let order = version.cmp_precedence(&parse(current)?);
    Ok(match previous {
        Some(wanted) => remote == wanted && order.is_lt(),
        None => order.is_gt() && (beta || version.pre.is_empty()),
    })
}

pub fn artifact_info(manifest: &Manifest, asset: &PlatformAsset) -> Result<UpdateInfo> {
    if asset.size == 0 || asset.size > MAX_ARTIFACT_BYTES {
        return Err(Error::Manifest("artifact size out of range".into()));
    }
    require_https(&asset.url)?;
    require_hash(&asset.blake3)?;
    Ok(UpdateInfo {
        version: manifest.version.clone(),
        notes: manifest.notes.clone(),
        url: asset.url.clone(),
        blake3: asset.blake3.to_ascii_lowercase(),
        size: asset.size,
    })
}

/// Check a downloaded artifact against the signed manifest values.
pub fn verify_artifact(bytes: &[u8], info: &UpdateInfo) -> Result<()> {
    if bytes.len() as u64 != info.size || blake3_hex(bytes) != info.blake3 {
        return Err(Error::Manifest("artifact integrity check failed".into()));
    }
    Ok(())
}

/// The filter list to install, if it is newer than `installed_serial`.
pub fn pending_filter_update(manifest: &Manifest, installed_serial: u64) -> Option<&FilterRef> {
    manifest.filters.as_ref().filter(|f| f.serial > installed_serial)
}

/// Check downloaded filter-list bytes against the signed manifest hash.
pub fn verify_filter_list(bytes: &[u8], f: &FilterRef) -> Result<()> {
    require_hash(&f.blake3)?;
    if blake3_hex(bytes) != f.blake3.to_ascii_lowercase() {
        return Err(Error::Manifest("filter list integrity check failed".into()));
    }
    Ok(())
}

// ───────────────────────────── network layer ─────────────────────────────

/// Minimal GET abstraction so every client (desktop, Android, iOS, tests) can
/// bring its own HTTP stack.
pub trait Fetcher {
    fn get(&self, url: &str, max_bytes: usize) -> Result<Vec<u8>>;
}

/// Blocking HTTPS-only fetcher backed by `ureq` (rustls).
#[cfg(feature = "http")]
pub struct HttpFetcher {
    agent: ureq::Agent,
}

#[cfg(feature = "http")]
impl HttpFetcher {
    pub fn new() -> Self {
        Self::with_user_agent("KUZGUN-Updater")
    }

    /// Read at most the signed size, reporting progress; `false` from it stops the download.
    /// The caller must verify_artifact before use.
    pub fn read_artifact(&self, info: &UpdateInfo, mut progress: impl FnMut(u64) -> bool) -> Result<Vec<u8>> {
        use std::io::Read;
        require_https(&info.url)?;
        if info.size == 0 || info.size > MAX_ARTIFACT_BYTES {
            return Err(Error::Manifest("artifact size out of range".into()));
        }
        let resp = self.agent.get(&info.url)
            .config().timeout_global(Some(std::time::Duration::from_secs(1800))).build()
            .call().map_err(|e| Error::Net(e.to_string()))?;
        let mut reader = resp.into_body().into_with_config().limit(info.size).reader();
        let mut bytes = Vec::new();
        let mut block = [0; 32 * 1024];
        loop {
            let n = reader.read(&mut block).map_err(|e| Error::Net(e.to_string()))?;
            if n == 0 { break; }
            bytes.extend_from_slice(&block[..n]);
            if !progress(bytes.len() as u64) {
                return Err(Error::InvalidInput("cancelled"));
            }
        }
        Ok(bytes)
    }

    /// Same HTTPS-only client with a custom `User-Agent` (e.g. a generic
    /// browser string when fetching pages for summarisation).
    pub fn with_user_agent(user_agent: &str) -> Self {
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .https_only(!cfg!(feature = "loopback-updates"))
            .timeout_global(Some(std::time::Duration::from_secs(30)))
            .user_agent(user_agent)
            .build()
            .into();
        Self { agent }
    }
}

#[cfg(feature = "http")]
impl Default for HttpFetcher {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(feature = "http")]
impl Fetcher for HttpFetcher {
    fn get(&self, url: &str, max_bytes: usize) -> Result<Vec<u8>> {
        require_https(url)?;
        let mut resp = self.agent.get(url).call().map_err(|e| Error::Net(e.to_string()))?;
        resp.body_mut()
            .with_config()
            .limit(max_bytes as u64)
            .read_to_vec()
            .map_err(|e| Error::Net(e.to_string()))
    }
}

#[derive(Debug, Clone)]
pub struct UpdaterConfig {
    pub manifest_url: String,
    pub signature_url: String,
    pub pubkey: [u8; 32],
    pub current_version: String,
    pub target: String,
    pub allow_prerelease: bool,
}

impl UpdaterConfig {
    /// Config pointing at the default GitHub Releases location for the
    /// running platform.
    pub fn new(pubkey: [u8; 32], current_version: &str) -> Self {
        Self {
            manifest_url: DEFAULT_MANIFEST_URL.to_string(),
            signature_url: DEFAULT_SIGNATURE_URL.to_string(),
            pubkey,
            current_version: current_version.to_string(),
            target: current_target(),
            allow_prerelease: false,
        }
    }
}

pub struct Updater<F: Fetcher> {
    cfg: UpdaterConfig,
    fetcher: F,
}

impl<F: Fetcher> Updater<F> {
    pub fn new(cfg: UpdaterConfig, fetcher: F) -> Self {
        Self { cfg, fetcher }
    }

    /// Download and verify the signed manifest.
    pub fn fetch_manifest(&self) -> Result<Manifest> {
        require_https(&self.cfg.manifest_url)?;
        require_https(&self.cfg.signature_url)?;
        let raw = self.fetcher.get(&self.cfg.manifest_url, MAX_MANIFEST_BYTES)?;
        let sig = self.fetcher.get(&self.cfg.signature_url, MAX_SIGNATURE_BYTES)?;
        let sig = String::from_utf8(sig).map_err(|_| Error::Signature)?;
        verify_manifest(&raw, &sig, &self.cfg.pubkey)
    }

    /// `Some(info)` when a newer, verified release exists for this platform.
    pub fn check(&self) -> Result<Option<UpdateInfo>> {
        let m = self.fetch_manifest()?;
        check_update(&m, &self.cfg.current_version, &self.cfg.target, self.cfg.allow_prerelease)
    }

    /// Download an artifact and verify it; the bytes are returned only if the
    /// hash and size match the signed manifest.
    pub fn download(&self, info: &UpdateInfo) -> Result<Vec<u8>> {
        require_https(&info.url)?;
        if info.size == 0 || info.size > MAX_ARTIFACT_BYTES {
            return Err(Error::Manifest("artifact size out of range".into()));
        }
        let bytes = self.fetcher.get(&info.url, info.size as usize)?;
        verify_artifact(&bytes, info)?;
        Ok(bytes)
    }

    /// Fetch a newer filter list (if any), verify it and hot-reload `shield`.
    /// The verified text is returned so the caller can persist it for the
    /// next offline start.
    pub fn refresh_filters(
        &self,
        shield: &Shield,
        installed_serial: u64,
    ) -> Result<Option<FilterUpdate>> {
        self.refresh_filters_from(&self.fetch_manifest()?, shield, installed_serial)
    }

    /// The same with a manifest that has just been verified.
    pub fn refresh_filters_from(&self, m: &Manifest, shield: &Shield, installed_serial: u64) -> Result<Option<FilterUpdate>> {
        let Some(f) = pending_filter_update(m, installed_serial) else {
            return Ok(None);
        };
        require_https(&f.url)?;
        let bytes = self.fetcher.get(&f.url, MAX_FILTER_BYTES)?;
        verify_filter_list(&bytes, f)?;
        let text = String::from_utf8(bytes)
            .map_err(|_| Error::Filter("filter list is not valid UTF-8".into()))?;
        let report = shield.hot_reload(&text)?;
        Ok(Some(FilterUpdate { serial: f.serial, report, text }))
    }
}

#[cfg(test)]
mod tests;
