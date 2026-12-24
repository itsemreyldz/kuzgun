use super::*;

#[test]
fn beta_looks_at_its_own_file_and_falls_back_to_stable() {
    assert_eq!(manifests(false), [core_vault::updater::DEFAULT_MANIFEST_URL]);
    let beta = manifests(true);
    assert!(beta[0].ends_with("/releases/download/beta/latest.json"));
    assert_eq!(beta[1], core_vault::updater::DEFAULT_MANIFEST_URL);
}
// Public test vectors from tauri-plugin-updater 2.14.1 offline_tests (Apache-2.0 or MIT).
const PUBLIC_KEY: &str = "untrusted comment: minisign public key: A49EF4746FA6E6D7\nRWTX5qZvdPSepDGWg2bz8n6ArQnBMwgQK1geVosorcbLzcunD+KJ+cYe";
const SIGNATURE: &str = "untrusted comment: signature from tauri secret key\nRUTX5qZvdPSepPF2zsjvP/L/TQtBLRnWRvaq+4omK1UEugtQp/USrGiI1v762sDy3id3aor7bRC9ETyeot6lMHHrWoZ5hjUM1Qc=\ntrusted comment: timestamp:1791649051\tfile:payload\tversion:2.0.0\nDDq2CLOEl5cQmC2eJRHlnZPVViOZsu1CjpPKQoei4A/XBfkDqGO0B+QMrcrHgEQ5qV3mne75tdFWhJpqUXh9AA==";
const UNVERSIONED_PUBLIC_KEY: &str = "untrusted comment: minisign public key E7620F1842B4E81F\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3";
const UNVERSIONED_SIGNATURE: &str = "untrusted comment: signature from minisign secret key\nRUQf6LRCGA9i559r3g7V1qNyJDApGip8MfqcadIgT9CuhV3EMhHoN1mGTkUidF/z7SrlQgXdy8ofjb7bNJJylDOocrCo8KLzZwo=\ntrusted comment: timestamp:1633700835\tfile:test\tprehashed\nwLMDjy9FLAuxZ3q4NlEvkgtyhrr0gtTu6KC4KBJdITbbOeAi1zBIYo0v4iTgt8jJpIidRJnp94ABQkJAgAooBQ==";

fn sample(version: &str, signature: &str) -> Offer {
    use core_vault::{crypto::blake3_hex, updater::PlatformAsset};
    let target = "windows-x86_64-nsis".to_string();
    let asset = PlatformAsset {
        url: "https://example.invalid/package.exe".into(),
        signature: Some(encode(signature)),
        size: 4,
        blake3: blake3_hex(b"test"),
    };
    let manifest = Manifest {
        version: version.into(), notes: "release".into(), pub_date: "2026-01-01T00:00:00Z".into(),
        platforms: [(target.clone(), asset.clone())].into(), filters: None,
    };
    let info = artifact_info(&manifest, &asset).unwrap();
    Offer { manifest, target, info, endpoint: "https://example.invalid/latest.json".into() }
}

fn encode(value: &str) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(value)
}

fn test_installer(offer: &Offer, key: &str) -> tauri_plugin_updater::Updater {
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    context.config_mut().plugins.0.insert("updater".into(), serde_json::json!({
        "pubkey": encode(key),
        "dangerousInsecureTransportProtocol": offer.endpoint.starts_with("http://127.0.0.1:")
    }));
    let app = tauri::test::mock_builder()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(context).unwrap();
    installer(app.updater_builder().no_proxy(), offer).unwrap()
}

#[tokio::test]
async fn native_verifier_accepts_only_the_signed_bytes_and_version() {
    for (version, signature, bytes, accepted) in [
        ("2.0.0", SIGNATURE, b"test".as_slice(), true),
        ("2.0.1", SIGNATURE, b"test", false),
        ("2.0.0", SIGNATURE, b"best", false),
        ("2.0.0", SIGNATURE, b"test!", false),
        ("2.0.0", "invalid", b"test", false),
    ] {
        let offer = sample(version, signature);
        let result = authenticate_package(test_installer(&offer, PUBLIC_KEY), offer, bytes.to_vec()).await;
        assert_eq!(result.is_ok(), accepted, "{version}: {:?}", result.err());
    }
}

#[test]
fn bundle_selection_preserves_msi_and_allows_the_signed_generic_fallback() {
    let mut m = sample("2.0.0", SIGNATURE).manifest;
    let platform = "windows-x86_64";
    let asset = m.platforms["windows-x86_64-nsis"].clone();
    m.platforms.insert(platform.into(), asset.clone());
    assert_eq!(select_target(&m, platform.into(), Some(BundleType::Msi)), platform);
    m.platforms.insert("windows-x86_64-msi".into(), asset);
    assert_eq!(select_target(&m, platform.into(), Some(BundleType::Msi)), "windows-x86_64-msi");
    assert_eq!(select_target(&m, platform.into(), Some(BundleType::Nsis)), "windows-x86_64-nsis");
    let foreign = select_target(&m, "windows-aarch64".into(), Some(BundleType::Msi));
    assert!(!m.platforms.contains_key(&foreign));
}

#[tokio::test]
async fn legacy_minisign_requires_matching_live_installer_metadata() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    for changed_url in [false, true] {
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let mut offer = sample("2.0.0", UNVERSIONED_SIGNATURE);
        offer.endpoint = format!("http://{}/latest.json", listener.local_addr().unwrap());
        let mut metadata = serde_json::to_value(&offer.manifest).unwrap();
        if changed_url {
            metadata["platforms"][&offer.target]["url"] = "https://example.invalid/other.exe".into();
        }
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = [0; 8192];
            assert!(socket.read(&mut request).await.unwrap() > 0);
            let body = metadata.to_string();
            let response = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
            socket.write_all(response.as_bytes()).await.unwrap();
        });
        let result = authenticate_package(test_installer(&offer, UNVERSIONED_PUBLIC_KEY), offer, b"test".to_vec()).await;
        assert_eq!(result.is_ok(), !changed_url, "{:?}", result.err());
        tokio::time::timeout(std::time::Duration::from_secs(5), server).await.unwrap().unwrap();
    }
}


#[test]
fn beta_fallback_requires_a_verified_stable_release() {
    for (stable_version, expected) in [("3.0.0", true), ("3.0.0-beta.1", false)] {
        let mut calls = Vec::new();
        let offer = resolve_offer(true, None, "2.0.0", |url| {
            calls.push(url.to_owned());
            if calls.len() == 1 {
                return Err(CoreError::Net("missing beta assets".into()));
            }
            let mut m = sample(stable_version, SIGNATURE).manifest;
            let asset = m.platforms.values().next().unwrap().clone();
            m.platforms.insert(current_target(), asset);
            Ok(m)
        }).unwrap();
        assert_eq!(calls, manifests(true));
        assert_eq!(offer.is_some(), expected);
    }
    let mut calls = 0;
    assert!(resolve_offer(true, None, "2.0.0", |_| {
        calls += 1;
        Err(CoreError::Signature)
    }).is_err());
    assert_eq!(calls, 1);
}

#[test]
fn pending_offer_follows_channel_changes_without_allowing_downgrades() {
    let dir = tempfile::tempdir().unwrap();
    let allowed = |v, current| still_allowed(v, current, dir.path()).unwrap();
    let marker = dir.path().join(BETA_MARKER);
    assert!(!allowed("3.0.0-beta.1", "2.0.0"));
    std::fs::write(&marker, []).unwrap();
    assert!(allowed("3.0.0-beta.1", "2.0.0"));
    assert!(allowed("3.0.0", "3.0.0-beta.1"));
    assert!(!allowed("2.0.0", "3.0.0-beta.1"));
    std::fs::remove_file(marker).unwrap();
    assert!(!allowed("3.0.0-beta.1", "2.0.0"));
    assert!(allowed("3.0.0", "3.0.0-beta.1"));
    assert!(!allowed("2.0.0", "3.0.0-beta.1"));
}

#[test]
fn selected_channel_and_rollback_pin_endpoint_and_release() {
    for (beta, previous, remote, expected) in [
        (false, None, "3.0.0-beta.1", false),
        (true, None, "3.0.0-beta.1", true),
        (true, None, "3.0.0", true),
        (false, None, "1.9.0", false),
        (true, None, "2.0.0+2", false),
        (false, Some("1.9.0"), "1.9.0", true),
        (false, Some("1.9.0"), "1.8.0", false),
        (false, Some("1.9.0"), "3.0.0", false),
    ] {
        let mut calls = Vec::new();
        let result = resolve_offer(beta, previous, "2.0.0", |url| {
            calls.push(url.to_owned());
            let mut manifest = sample(remote, SIGNATURE).manifest;
            let asset = manifest.platforms.values().next().unwrap().clone();
            manifest.platforms.insert(current_target(), asset);
            Ok(manifest)
        }).unwrap();
        let endpoint = match previous {
            Some(v) => format!("{RELEASES}/v{v}/latest.json"),
            None => manifests(beta).remove(0),
        };
        assert_eq!(calls, [endpoint]);
        assert_eq!(result.is_some(), expected, "{beta} {previous:?} {remote}");
    }
}

#[test]
fn missing_platform_or_package_signature_cannot_be_offered() {
    for signature in [None, Some("  ")] {
        let mut m = sample("3.0.0", SIGNATURE).manifest;
        let mut asset = m.platforms.pop_first().unwrap().1;
        assert!(resolve_offer(false, None, "2.0.0", |_| Ok(m.clone())).is_err());
        asset.signature = signature.map(str::to_string);
        m.platforms.insert(current_target(), asset);
        assert!(resolve_offer(false, None, "2.0.0", |_| Ok(m.clone())).is_err());
    }
}

#[tokio::test]
async fn missing_beta_signature_uses_only_the_independently_signed_stable_installer() {
    use base64::Engine;
    use core_vault::updater::Fetcher;
    use ed25519_dalek::{Signer, SigningKey};
    use std::collections::HashMap;

    struct Files(HashMap<String, Vec<u8>>);
    impl Fetcher for &Files {
        fn get(&self, url: &str, limit: usize) -> Result<Vec<u8>, CoreError> {
            let data = self.0.get(url).ok_or_else(|| CoreError::Net("missing asset".into()))?;
            assert!(data.len() <= limit);
            Ok(data.clone())
        }
    }

    let endpoints = manifests(true);
    let key = SigningKey::from_bytes(&[17; 32]);
    let mut stable = sample("2.0.0", SIGNATURE).manifest;
    let asset = stable.platforms.values().next().unwrap().clone();
    stable.platforms.insert(current_target(), asset);
    let raw = serde_json::to_vec_pretty(&stable).unwrap();
    let sig = base64::engine::general_purpose::STANDARD.encode(key.sign(&raw).to_bytes());
    let mut beta = stable.clone();
    beta.version = "2.1.0-beta.1".into();
    let mut files = Files(HashMap::from([
        (endpoints[0].clone(), serde_json::to_vec(&beta).unwrap()),
        (endpoints[1].clone(), raw),
        (format!("{}.sig", endpoints[1]), sig.clone().into_bytes()),
    ]));
    let resolve = |files: &Files| {
        resolve_offer(true, None, "1.9.0", |url| {
            let mut cfg = UpdaterConfig::new(key.verifying_key().to_bytes(), "1.9.0");
            cfg.manifest_url = url.into();
            cfg.signature_url = format!("{url}.sig");
            Updater::new(cfg, files).fetch_manifest()
        })
    };
    let offer = resolve(&files).unwrap().unwrap();
    assert_eq!(offer.endpoint, endpoints[1]);
    let package = authenticate_package(test_installer(&offer, PUBLIC_KEY), offer, b"test".to_vec())
        .await.unwrap();
    assert_eq!(package.update.version, "2.0.0");

    // A signature from a different release is an integrity error, not a missing asset.
    files.0.insert(format!("{}.sig", endpoints[0]), sig.into_bytes());
    assert!(resolve(&files).is_err());
    files.0.remove(&format!("{}.sig", endpoints[0]));
    files.0.remove(&format!("{}.sig", endpoints[1]));
    assert!(resolve(&files).is_err());
}
