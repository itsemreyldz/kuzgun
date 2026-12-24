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

/// Every step an installed copy may be asked to take: (running, offered, Beta on, taken).
#[test]
fn each_channel_goes_forward_only() {
    for (running, offered, beta, taken) in [
        ("2.0.1", "3.0.0", false, true),
        ("3.0.0", "3.0.1", false, true),
        ("3.0.1", "3.1.0", false, true),
        ("3.1.0-beta.1", "3.1.0-beta.2", true, true),
        ("3.1.0-beta.2", "3.1.0-rc.1", true, true),
        ("3.1.0-rc.1", "3.1.0", true, true),
        // Somebody who left the Beta channel stays put until a finished version passes theirs.
        ("3.1.0-beta.2", "3.0.1", false, false),
        ("3.1.0-beta.2", "3.1.0", false, true),
        // Stable is never offered what is not finished, and nobody goes back or round in circles.
        ("3.0.1", "3.1.0-beta.1", false, false),
        ("3.0.1", "3.1.0-rc.1", false, false),
        ("3.0.1", "3.0.1", false, false),
        ("3.0.1", "3.0.0", false, false),
        ("3.0.1", "3.0.1-beta.9", true, false),
    ] {
        assert_eq!(release_allowed(offered, running, beta, None).unwrap(), taken, "{running} → {offered} (beta {beta})");
    }
}

#[test]
fn rollback_requires_the_exact_older_version_and_build_labels_do_not_grant_precedence() {
    let allowed = |remote, wanted| release_allowed(remote, "2.0.0", false, wanted).unwrap();
    assert!(allowed("1.9.0-beta.2", Some("1.9.0-beta.2")));
    assert!(!allowed("1.8.0", Some("1.9.0")));
    assert!(!allowed("1.9.0", None));
    assert!(!allowed("2.1.0", Some("2.1.0")));
    assert!(!allowed("2.0.0+1", None));
    assert!(!release_allowed("2.0.0", "2.0.0+1", true, Some("2.0.0")).unwrap());

    // A pre-release reaches only the channel that asked for one, and leads on to the finished version.
    assert!(!release_allowed("3.0.0-alpha.1", "2.0.1", false, None).unwrap());
    assert!(release_allowed("3.0.0-alpha.1", "2.0.1", true, None).unwrap());
    assert!(release_allowed("3.0.0", "3.0.0-alpha.1", false, None).unwrap());
    assert!(!release_allowed("2.0.1", "3.0.0-alpha.1", true, None).unwrap());
}

#[test]
fn insecure_or_malformed_assets_are_rejected() {
    for size in [0, MAX_ARTIFACT_BYTES + 1] {
        let mut m = manifest("0.2.0");
        m.platforms.get_mut("windows-x86_64").unwrap().size = size;
        assert!(check_update(&m, "0.1.0", "windows-x86_64", false).is_err());
    }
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

#[test]
fn detached_signature_binds_each_installer_field_and_the_platform_key() {
    let original = manifest("2.1.0");
    let (_, signature) = signed(&original);
    let json = serde_json::to_value(&original).unwrap();
    for (field, replacement) in [
        ("version", serde_json::json!("2.1.0-beta.1")),
        ("notes", serde_json::json!("changed")),
        ("url", serde_json::json!("https://example.test/other.exe")),
        ("signature", serde_json::json!("other")),
        ("blake3", serde_json::json!(blake3_hex(b"other"))),
        ("size", serde_json::json!(1)),
        ("platform", serde_json::json!("windows-aarch64")),
    ] {
        let mut altered = json.clone();
        match field {
            "version" | "notes" => altered[field] = replacement,
            "platform" => {
                let platforms = altered["platforms"].as_object_mut().unwrap();
                let asset = platforms.remove("windows-x86_64").unwrap();
                platforms.insert(replacement.as_str().unwrap().into(), asset);
            }
            _ => altered["platforms"]["windows-x86_64"][field] = replacement,
        }
        let raw = serde_json::to_vec(&serde_json::from_value::<Manifest>(altered).unwrap()).unwrap();
        assert!(matches!(verify_manifest(&raw, &signature, &pubkey()), Err(Error::Signature)), "{field}");
    }
}
