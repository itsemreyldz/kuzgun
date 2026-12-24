//! Release helper for the serverless update channel. It runs on the release
//! machine (see `.github/workflows/release.yml`) and is never shipped to users.
//!
//! ```text
//! cargo run -p core-vault --example release_tool -- keygen
//! cargo run -p core-vault --example release_tool -- hash <file>
//! cargo run -p core-vault --example release_tool -- publish \
//!     --tag v0.1.0 --repo owner/name --date 2026-01-31T12:00:00Z --notes-file notes.md \
//!     --nsis <setup.exe> --msi <package.msi> \
//!     --filters core-vault/src/default_filters.txt --filter-serial <n> --out <dir>
//! ```
//!
//! `keygen` prints a base64 secret seed (keep it private, e.g. as a GitHub
//! Actions secret) and the base64 public key to embed in the client.
//!
//! `publish` writes `latest.json`, `latest.json.sig` and `filters.txt` into
//! `--out`. The signing seed comes from `KUZGUN_MANIFEST_KEY`, and the result is
//! checked against the public key built into the client before anything is kept.
//! CI uses `prepare` with the same arguments plus --source and --config.
//! It verifies the signed installers without access to the manifest key.

use base64::Engine;
use core_vault::crypto::blake3_hex;
use core_vault::updater::{
    pubkey_from_b64, verify_manifest, FilterRef, Manifest, PlatformAsset, CORE_UPDATE_PUBKEY_B64,
};
use ed25519_dalek::{Signer, SigningKey};
use std::collections::BTreeMap;
use std::path::Path;

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/// One installer as it is uploaded to the release.
struct Package {
    name: String,
    bytes: Vec<u8>,
    /// Contents of the Tauri `.sig` file.
    signature: String,
}

struct Release {
    tag: String,
    repo: String,
    date: String,
    notes: String,
    nsis: Package,
    /// Pre-releases have none: MSI versions must be numbers only.
    msi: Option<Package>,
    filters: Vec<u8>,
    filter_serial: u64,
}

impl Release {
    fn asset_url(&self, name: &str) -> String {
        format!("https://github.com/{}/releases/download/{}/{name}", self.repo, self.tag)
    }

    fn asset(&self, p: &Package) -> PlatformAsset {
        PlatformAsset {
            url: self.asset_url(&p.name),
            signature: Some(p.signature.trim().to_string()),
            blake3: blake3_hex(&p.bytes),
            size: p.bytes.len() as u64,
        }
    }

    /// One manifest for both updaters. The Tauri updater tries
    /// `windows-x86_64-<bundle>` first, so an MSI install stays an MSI install.
    fn manifest(&self) -> Manifest {
        let version = self.tag.trim_start_matches('v').to_string();
        let mut platforms = BTreeMap::from([
            ("windows-x86_64".to_string(), self.asset(&self.nsis)),
            ("windows-x86_64-nsis".to_string(), self.asset(&self.nsis)),
        ]);
        if let Some(msi) = &self.msi {
            platforms.insert("windows-x86_64-msi".to_string(), self.asset(msi));
        }
        Manifest {
            notes: self.notes.trim().to_string(),
            pub_date: self.date.clone(),
            platforms,
            filters: Some(FilterRef {
                serial: self.filter_serial,
                url: self.asset_url("filters.txt"),
                blake3: blake3_hex(&self.filters),
                version: Some(version.clone()),
            }),
            version,
        }
    }
}

/// Serialise and sign `manifest`, then verify it the way a client will.
fn sign_manifest(manifest: &Manifest, seed_b64: &str, public: &[u8; 32]) -> Result<(Vec<u8>, String), String> {
    let raw = serde_json::to_vec_pretty(manifest).map_err(|e| e.to_string())?;
    let signature = sign(&raw, seed_b64)?;
    verify_manifest(&raw, &signature, public)
        .map_err(|e| format!("the client would reject this manifest ({e}); is KUZGUN_MANIFEST_KEY the right key?"))?;
    Ok((raw, signature))
}

fn sign(bytes: &[u8], seed_b64: &str) -> Result<String, String> {
    let seed: [u8; 32] = B64
        .decode(seed_b64.trim())
        .map_err(|_| "the signing key is not base64")?
        .try_into()
        .map_err(|_| "the signing key must be 32 bytes")?;
    Ok(B64.encode(SigningKey::from_bytes(&seed).sign(bytes).to_bytes()))
}

fn package(path: &str) -> Result<Package, String> {
    let name = Path::new(path).file_name().and_then(|n| n.to_str()).ok_or("bad package path")?.to_string();
    let signature = std::fs::read_to_string(format!("{path}.sig"))
        .map_err(|e| format!("{path}.sig: {e} (was TAURI_SIGNING_PRIVATE_KEY set for the build?)"))?;
    let bytes = std::fs::read(path).map_err(|e| format!("{path}: {e}"))?;
    Ok(Package { name, bytes, signature })
}

fn verify_installer(p: &Package, version: &str, public: &str) -> Result<(), String> {
    use minisign_verify::{PublicKey, Signature};
    let decode = |s: &str| {
        String::from_utf8(B64.decode(s.trim()).map_err(|_| "bad base64")?)
            .map_err(|_| "bad text")
    };
    let key = PublicKey::decode(&decode(public)?).map_err(|_| "bad updater public key")?;
    let sig = Signature::decode(&decode(&p.signature)?).map_err(|_| "bad installer signature")?;
    key.verify(&p.bytes, &sig, false).map_err(|_| "installer verification failed")?;
    let versions: Vec<_> = sig.trusted_comment().split('\t')
        .filter_map(|f| f.strip_prefix("version:")).collect();
    if versions != [version] {
        return Err("installer version mismatch".into());
    }
    let names: Vec<_> = sig.trusted_comment().split('\t')
        .filter_map(|f| f.strip_prefix("file:")).collect();
    if names != [p.name.as_str()] {
        return Err("installer file mismatch".into());
    }
    Ok(())
}

fn publish(args: &[String], prepare: bool) -> Result<(), String> {
    let get = |flag: &str| -> Result<&str, String> {
        let i = args.iter().position(|a| a == flag).ok_or_else(|| format!("missing {flag}"))?;
        args.get(i + 1).map(String::as_str).ok_or_else(|| format!("{flag} needs a value"))
    };
    let read = |path: &str| std::fs::read(path).map_err(|e| format!("{path}: {e}"));
    let release = Release {
        tag: get("--tag")?.to_string(),
        repo: get("--repo")?.to_string(),
        date: get("--date")?.to_string(),
        notes: String::from_utf8_lossy(&read(get("--notes-file")?)?).into_owned(),
        nsis: package(get("--nsis")?)?,
        msi: get("--msi").ok().map(package).transpose()?,
        filters: read(get("--filters")?)?,
        filter_serial: get("--filter-serial")?.parse().map_err(|_| "--filter-serial must be a number")?,
    };
    let out = Path::new(get("--out")?);
    let config_path = if prepare { get("--config")? } else { "desktop-client/src-tauri/tauri.conf.json" };
    let config: serde_json::Value = serde_json::from_slice(&read(config_path)?)
        .map_err(|_| "invalid app configuration")?;
    let key = config["plugins"]["updater"]["pubkey"].as_str().ok_or("missing updater key")?;
    let version = release.tag.strip_prefix('v').ok_or("invalid release tag")?;
    if config["version"].as_str() != Some(version) || release.msi.is_some() == version.contains('-')
        || release.repo != "itsemreyldz/kuzgun" || release.nsis.name != format!("KUZGUN_{version}_x64-setup.exe")
        || release.msi.as_ref().is_some_and(|p| p.name != format!("KUZGUN_{version}_x64_tr-TR.msi"))
    {
        return Err("unexpected release version, repository or bundle set".into());
    }
    for p in std::iter::once(&release.nsis).chain(release.msi.iter()) {
        verify_installer(p, version, key)?;
    }
    if prepare {
        let source = get("--source")?;
        if source.len() != 40 || !source.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("invalid source commit".into());
        }
        let mut manifest = serde_json::to_value(release.manifest()).map_err(|e| e.to_string())?;
        manifest["source_commit"] = source.into();
        let raw = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(out).map_err(|e| e.to_string())?;
        std::fs::write(out.join("latest.json"), raw).map_err(|e| e.to_string())?;
        return std::fs::write(out.join("filters.txt"), release.filters).map_err(|e| e.to_string());
    }
    let seed = std::env::var("KUZGUN_MANIFEST_KEY").map_err(|_| "KUZGUN_MANIFEST_KEY is not set")?;
    let public = pubkey_from_b64(CORE_UPDATE_PUBKEY_B64).map_err(|e| e.to_string())?;
    let (raw, signature) = sign_manifest(&release.manifest(), &seed, &public)?;

    std::fs::create_dir_all(out).map_err(|e| e.to_string())?;
    let write = |name: &str, data: &[u8]| std::fs::write(out.join(name), data).map_err(|e| format!("{name}: {e}"));
    write("latest.json", &raw)?;
    write("latest.json.sig", signature.as_bytes())?;
    write("filters.txt", &release.filters)?;
    println!("signed latest.json for {} in {}", release.tag, out.display());
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        ["keygen"] => core_vault::crypto::random_bytes::<32>().map_err(|e| e.to_string()).map(|seed| {
            let key = SigningKey::from_bytes(&seed);
            println!("secret: {}", B64.encode(seed));
            println!("public: {}", B64.encode(key.verifying_key().to_bytes()));
        }),
        ["hash", path] => std::fs::read(path)
            .map_err(|e| format!("{path}: {e}"))
            .map(|bytes| println!("{}  {}", blake3_hex(&bytes), bytes.len())),
        ["publish", ..] => publish(&args[1..], false),
        ["prepare", ..] => publish(&args[1..], true),
        _ => Err("usage: release_tool keygen | hash <file> | publish --tag … (see the file header)".into()),
    };
    if let Err(message) = result {
        eprintln!("release_tool: {message}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core_vault::updater::{check_update, pending_filter_update, verify_filter_list};

    #[test]
    fn new_releases_require_a_valid_versioned_installer() {
        // Public tauri-plugin-updater 2.14.1 test vectors (MIT or Apache-2.0).
        const PUBLIC_KEY: &str = "untrusted comment: minisign public key: A49EF4746FA6E6D7\nRWTX5qZvdPSepDGWg2bz8n6ArQnBMwgQK1geVosorcbLzcunD+KJ+cYe";
        const SIGNATURE: &str = "untrusted comment: signature from tauri secret key\nRUTX5qZvdPSepPF2zsjvP/L/TQtBLRnWRvaq+4omK1UEugtQp/USrGiI1v762sDy3id3aor7bRC9ETyeot6lMHHrWoZ5hjUM1Qc=\ntrusted comment: timestamp:1791649051\tfile:payload\tversion:2.0.0\nDDq2CLOEl5cQmC2eJRHlnZPVViOZsu1CjpPKQoei4A/XBfkDqGO0B+QMrcrHgEQ5qV3mne75tdFWhJpqUXh9AA==";
        const UNVERSIONED_PUBLIC_KEY: &str = "untrusted comment: minisign public key E7620F1842B4E81F\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3";
        const UNVERSIONED_SIGNATURE: &str = "untrusted comment: signature from minisign secret key\nRUQf6LRCGA9i559r3g7V1qNyJDApGip8MfqcadIgT9CuhV3EMhHoN1mGTkUidF/z7SrlQgXdy8ofjb7bNJJylDOocrCo8KLzZwo=\ntrusted comment: timestamp:1633700835\tfile:test\tprehashed\nwLMDjy9FLAuxZ3q4NlEvkgtyhrr0gtTu6KC4KBJdITbbOeAi1zBIYo0v4iTgt8jJpIidRJnp94ABQkJAgAooBQ==";
        let mut p = Package { name: "payload".into(), bytes: b"test".to_vec(), signature: B64.encode(SIGNATURE) };
        let public = B64.encode(PUBLIC_KEY);
        verify_installer(&p, "2.0.0", &public).unwrap();
        p.name = "different.msi".into();
        assert!(verify_installer(&p, "2.0.0", &public).is_err());
        p.name = "payload".into();
        assert!(verify_installer(&p, "2.0.1", &public).is_err());
        p.bytes[0] ^= 1;
        assert!(verify_installer(&p, "2.0.0", &public).is_err());
        p.bytes[0] ^= 1;
        p.signature = B64.encode(UNVERSIONED_SIGNATURE);
        assert!(verify_installer(&p, "2.0.0", &B64.encode(UNVERSIONED_PUBLIC_KEY)).is_err());
    }

    fn release() -> Release {
        let package = |name: &str, body: &[u8]| Package {
            name: name.into(),
            bytes: body.to_vec(),
            signature: format!("sig-of-{name}\n"),
        };
        Release {
            tag: "v0.2.0".into(),
            repo: "owner/name".into(),
            date: "2026-01-31T12:00:00Z".into(),
            notes: "Yenilikler\n".into(),
            nsis: package("KUZGUN_0.2.0_x64-setup.exe", b"nsis"),
            msi: Some(package("KUZGUN_0.2.0_x64_tr-TR.msi", b"msi-package")),
            filters: b"||tracker.example^\n".to_vec(),
            filter_serial: 7,
        }
    }

    #[test]
    fn a_pre_release_is_published_without_an_msi() {
        let beta = Release { tag: "v0.3.0-beta.1".into(), msi: None, ..release() };
        let manifest = beta.manifest();
        assert_eq!(manifest.version, "0.3.0-beta.1");
        assert!(!manifest.platforms.contains_key("windows-x86_64-msi") && manifest.platforms.contains_key("windows-x86_64"));
    }

    #[test]
    fn a_client_accepts_the_signed_manifest() {
        let seed = [9u8; 32];
        let public = SigningKey::from_bytes(&seed).verifying_key().to_bytes();
        let (raw, signature) = sign_manifest(&release().manifest(), &B64.encode(seed), &public).unwrap();
        let manifest = verify_manifest(&raw, &signature, &public).unwrap();

        let offer = check_update(&manifest, "0.1.0", "windows-x86_64", false).unwrap().unwrap();
        assert_eq!(offer.url, "https://github.com/owner/name/releases/download/v0.2.0/KUZGUN_0.2.0_x64-setup.exe");
        assert_eq!((offer.size, offer.blake3), (4, blake3_hex(b"nsis")));

        let msi = &manifest.platforms["windows-x86_64-msi"];
        assert!(msi.url.ends_with(".msi"));
        assert_eq!(msi.signature.as_deref(), Some("sig-of-KUZGUN_0.2.0_x64_tr-TR.msi"));

        let filters = pending_filter_update(&manifest, 6).unwrap();
        verify_filter_list(b"||tracker.example^\n", filters).unwrap();
        assert!(pending_filter_update(&manifest, 7).is_none());
    }

    #[test]
    fn the_wrong_key_stops_the_release() {
        let client = SigningKey::from_bytes(&[1u8; 32]).verifying_key().to_bytes();
        let error = sign_manifest(&release().manifest(), &B64.encode([2u8; 32]), &client).unwrap_err();
        assert!(error.contains("right key"), "{error}");
    }
}
