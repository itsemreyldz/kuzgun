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

fn require_https(url: &str) -> Result<()> {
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
    let cur = Version::parse(current)
        .map_err(|e| Error::Manifest(format!("bad current version: {e}")))?;
    let remote = Version::parse(&manifest.version)
        .map_err(|e| Error::Manifest(format!("bad manifest version: {e}")))?;
    if !allow_prerelease && !remote.pre.is_empty() {
        return Ok(None);
    }
    if remote <= cur {
        return Ok(None);
    }
    let Some(asset) = manifest.platforms.get(target) else {
        return Ok(None);
    };
    require_https(&asset.url)?;
    require_hash(&asset.blake3)?;
    Ok(Some(UpdateInfo {
        version: manifest.version.clone(),
        notes: manifest.notes.clone(),
        url: asset.url.clone(),
        blake3: asset.blake3.to_ascii_lowercase(),
        size: asset.size,
    }))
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

    /// Same HTTPS-only client with a custom `User-Agent` (e.g. a generic
    /// browser string when fetching pages for summarisation).
    pub fn with_user_agent(user_agent: &str) -> Self {
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .https_only(true)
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
        let m = self.fetch_manifest()?;
        let Some(f) = pending_filter_update(&m, installed_serial) else {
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
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use std::collections::HashMap;

    const MANIFEST_URL: &str = "https://example.test/latest.json";
    const SIG_URL: &str = "https://example.test/latest.json.sig";

    fn signing_key() -> SigningKey {
        SigningKey::from_bytes(&[7u8; 32])
    }

    fn sign(raw: &[u8], key: &SigningKey) -> String {
        base64::engine::general_purpose::STANDARD.encode(key.sign(raw).to_bytes())
    }

    struct FakeFetcher(HashMap<String, Vec<u8>>);
    impl Fetcher for FakeFetcher {
        fn get(&self, url: &str, max_bytes: usize) -> Result<Vec<u8>> {
            let b = self.0.get(url).ok_or_else(|| Error::Net(format!("404 {url}")))?;
            if b.len() > max_bytes {
                return Err(Error::Net("response too large".into()));
            }
            Ok(b.clone())
        }
    }

    fn manifest(version: &str) -> Manifest {
        let artifact = b"installer-bytes";
        let mut platforms = BTreeMap::new();
        platforms.insert(
            "windows-x86_64".to_string(),
            PlatformAsset {
                url: "https://example.test/kuzgun-setup.exe".into(),
                signature: Some("dW50cnVzdGVkIGNvbW1lbnQ6IHRlc3Q=".into()),
                blake3: blake3_hex(artifact),
                size: artifact.len() as u64,
            },
        );
        Manifest {
            version: version.into(),
            notes: "notes".into(),
            pub_date: "2026-12-07T00:00:00Z".into(),
            platforms,
            filters: Some(FilterRef {
                serial: 5,
                url: "https://example.test/filters.txt".into(),
                blake3: blake3_hex(b"||fresh-tracker.net^\n"),
                version: Some("5".into()),
            }),
        }
    }

    fn signed(m: &Manifest) -> (Vec<u8>, String) {
        let raw = serde_json::to_vec(m).unwrap();
        let sig = sign(&raw, &signing_key());
        (raw, sig)
    }

    fn pubkey() -> [u8; 32] {
        signing_key().verifying_key().to_bytes()
    }

    #[test]
    fn valid_signature_verifies_and_parses() {
        let (raw, sig) = signed(&manifest("0.2.0"));
        let m = verify_manifest(&raw, &sig, &pubkey()).unwrap();
        assert_eq!(m.version, "0.2.0");
        assert!(m.platforms.contains_key("windows-x86_64"));
    }

    #[test]
    fn tampered_manifest_wrong_key_and_garbage_signatures_fail() {
        let (raw, sig) = signed(&manifest("0.2.0"));
        let mut bad = raw.clone();
        bad[10] ^= 1;
        assert!(matches!(verify_manifest(&bad, &sig, &pubkey()), Err(Error::Signature)));

        let other = SigningKey::from_bytes(&[9u8; 32]).verifying_key().to_bytes();
        assert!(matches!(verify_manifest(&raw, &sig, &other), Err(Error::Signature)));

        for junk in ["", "not base64!!", "AAAA", &"A".repeat(200)] {
            assert!(matches!(verify_manifest(&raw, junk, &pubkey()), Err(Error::Signature)), "{junk:?}");
        }
        // a non-curve public key must not panic either
        assert!(verify_manifest(&raw, &sig, &[0xFF; 32]).is_err());
    }

    #[test]
    fn signed_but_malformed_manifest_is_rejected() {
        let raw = br#"{"version":"not-semver"}"#;
        let sig = sign(raw, &signing_key());
        assert!(matches!(verify_manifest(raw, &sig, &pubkey()), Err(Error::Manifest(_))));
        let raw = b"{ definitely not json";
        let sig = sign(raw, &signing_key());
        assert!(matches!(verify_manifest(raw, &sig, &pubkey()), Err(Error::Json(_))));
    }

    #[test]
    fn version_policy_newer_equal_older_prerelease() {
        let t = "windows-x86_64";
        let up = |remote: &str, cur: &str, pre: bool| check_update(&manifest(remote), cur, t, pre).unwrap();
        assert_eq!(up("0.2.0", "0.1.0", false).unwrap().version, "0.2.0");
        assert!(up("0.1.0", "0.1.0", false).is_none());
        assert!(up("0.1.0", "0.2.0", false).is_none(), "downgrade must be refused");
        assert!(up("0.10.0", "0.9.0", false).is_some(), "semver, not string, ordering");
        assert!(up("1.0.0-beta.1", "0.9.0", false).is_none());
        assert!(up("1.0.0-beta.1", "0.9.0", true).is_some());
        assert!(up("1.0.0-beta.1", "1.0.0", true).is_none(), "prerelease < release");
        assert!(check_update(&manifest("0.2.0"), "0.1.0", "linux-riscv64", false).unwrap().is_none());
        assert!(check_update(&manifest("0.2.0"), "garbage", t, false).is_err());
    }

    #[test]
    fn insecure_or_malformed_assets_are_rejected() {
        let mut m = manifest("0.2.0");
        m.platforms.get_mut("windows-x86_64").unwrap().url = "http://example.test/a.exe".into();
        assert!(check_update(&m, "0.1.0", "windows-x86_64", false).is_err());
        let mut m = manifest("0.2.0");
        m.platforms.get_mut("windows-x86_64").unwrap().blake3 = "zz".into();
        assert!(check_update(&m, "0.1.0", "windows-x86_64", false).is_err());
    }

    #[test]
    fn artifact_verification_checks_hash_and_size() {
        let info = check_update(&manifest("0.2.0"), "0.1.0", "windows-x86_64", false).unwrap().unwrap();
        assert!(verify_artifact(b"installer-bytes", &info).is_ok());
        assert!(verify_artifact(b"installer-bytez", &info).is_err());
        assert!(verify_artifact(b"installer-bytes!", &info).is_err());
        assert!(verify_artifact(b"", &info).is_err());
    }

    fn updater(files: Vec<(&str, Vec<u8>)>, current: &str) -> Updater<FakeFetcher> {
        let mut cfg = UpdaterConfig::new(pubkey(), current);
        cfg.manifest_url = MANIFEST_URL.into();
        cfg.signature_url = SIG_URL.into();
        cfg.target = "windows-x86_64".into();
        let map = files.into_iter().map(|(u, b)| (u.to_string(), b)).collect();
        Updater::new(cfg, FakeFetcher(map))
    }

    fn release_files(m: &Manifest) -> Vec<(&'static str, Vec<u8>)> {
        let (raw, sig) = signed(m);
        vec![
            (MANIFEST_URL, raw),
            (SIG_URL, sig.into_bytes()),
            ("https://example.test/kuzgun-setup.exe", b"installer-bytes".to_vec()),
            ("https://example.test/filters.txt", b"||fresh-tracker.net^\n".to_vec()),
        ]
    }

    #[test]
    fn updater_checks_and_downloads_end_to_end() {
        let u = updater(release_files(&manifest("0.2.0")), "0.1.0");
        let info = u.check().unwrap().expect("update available");
        assert_eq!(u.download(&info).unwrap(), b"installer-bytes");
        assert!(updater(release_files(&manifest("0.2.0")), "0.2.0").check().unwrap().is_none());
    }

    #[test]
    fn updater_refuses_unsigned_or_swapped_artifacts() {
        let mut files = release_files(&manifest("0.2.0"));
        files[1].1 = sign(b"something else", &signing_key()).into_bytes();
        assert!(matches!(updater(files, "0.1.0").check(), Err(Error::Signature)));

        let mut files = release_files(&manifest("0.2.0"));
        files[2].1 = b"malicious-bytes!".to_vec();
        let u = updater(files, "0.1.0");
        let info = u.check().unwrap().unwrap();
        assert!(u.download(&info).is_err());

        // plain-http manifest endpoints are never contacted
        let mut cfg = UpdaterConfig::new(pubkey(), "0.1.0");
        cfg.manifest_url = "http://example.test/latest.json".into();
        assert!(Updater::new(cfg, FakeFetcher(HashMap::new())).check().is_err());
    }

    #[test]
    fn filter_hot_reload_installs_newer_serial_only() {
        let shield = Shield::with_defaults();
        let u = updater(release_files(&manifest("0.1.0")), "0.1.0");
        let up = u.refresh_filters(&shield, 4).unwrap().expect("serial 5 > 4");
        assert_eq!(up.serial, 5);
        assert_eq!(up.report.rules, 1);
        assert_eq!(up.text, "||fresh-tracker.net^\n");
        assert!(shield
            .check(&crate::shield::Request {
                url: "https://fresh-tracker.net/x.js",
                source_url: Some("https://a.org/"),
                resource_type: crate::shield::ResourceType::Script,
            })
            .is_blocked());
        assert!(u.refresh_filters(&shield, 5).unwrap().is_none());
    }

    #[test]
    fn tampered_filter_list_leaves_active_rules_untouched() {
        let shield = Shield::with_defaults();
        let before = shield.stats().rules;
        let mut files = release_files(&manifest("0.1.0"));
        files[3].1 = b"||evil-allowlist.net^\n".to_vec();
        assert!(updater(files, "0.1.0").refresh_filters(&shield, 0).is_err());
        assert_eq!(shield.stats().rules, before);
    }

    #[test]
    fn helpers_behave() {
        assert!(current_target().contains('-'));
        assert!(!current_target().starts_with("macos"), "must use Tauri's darwin key");
        let b64 = base64::engine::general_purpose::STANDARD.encode(pubkey());
        assert_eq!(pubkey_from_b64(&b64).unwrap(), pubkey());
        assert!(pubkey_from_b64("AAAA").is_err());
        assert!(pubkey_from_b64("???").is_err());
        let m = manifest("0.2.0");
        assert!(pending_filter_update(&m, 4).is_some());
        assert!(pending_filter_update(&m, 5).is_none());
    }
}
