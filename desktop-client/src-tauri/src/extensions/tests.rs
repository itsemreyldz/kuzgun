use super::*;
use std::io::Write;

const MANIFEST: &str = r#"{
        "manifest_version": 3, "name": "Not Defteri", "version": "1.2.0", "description": "d",
        "permissions": ["storage", "scripting"],
        "host_permissions": ["https://*.example.com/*"],
        "content_scripts": [{ "matches": ["<all_urls>"], "js": ["c.js"] }],
        "action": { "default_popup": "popup.html" },
        "options_ui": { "page": "../outside.html" }
    }"#;

fn folder(manifest: &str) -> tempfile::TempDir {
    let d = tempfile::tempdir().unwrap();
    fs::write(d.path().join("manifest.json"), manifest).unwrap();
    fs::write(d.path().join("popup.html"), "<p>hi</p>").unwrap();
    fs::write(d.path().join("c.js"), "1").unwrap();
    d
}

fn zip_of(path: &Path, entries: &[(&str, &[u8])], prefix: &[u8]) {
    let mut buffer = std::io::Cursor::new(Vec::new());
    let mut zip = zip::ZipWriter::new(&mut buffer);
    for (name, body) in entries {
        zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(body).unwrap();
    }
    zip.finish().unwrap();
    let mut bytes = prefix.to_vec();
    bytes.extend(buffer.into_inner());
    fs::write(path, bytes).unwrap();
}

fn code<T: std::fmt::Debug>(r: CmdResult<T>) -> &'static str {
    r.unwrap_err().code
}

#[test]
fn the_manifest_says_what_the_extension_may_do() {
    let m = read_manifest(folder(MANIFEST).path()).unwrap();
    assert_eq!((m.name.as_str(), m.version.as_str()), ("Not Defteri", "1.2.0"));
    assert_eq!(m.permissions, ["storage", "scripting"]);
    assert_eq!(m.hosts, ["<all_urls>", "https://*.example.com/*"]);
    assert!(m.all_sites);
    assert_eq!(m.popup.as_deref(), Some("popup.html"));
    assert_eq!(m.options, None, "a page outside the folder is not a page");
    let narrow = r#"{"manifest_version":3,"name":"n","version":"1","host_permissions":["https://a.example/*"]}"#;
    assert!(!read_manifest(folder(narrow).path()).unwrap().all_sites);
    for wide in ["*://*/*", "https://*/*", "http://*/*"] {
        let m = format!(r#"{{"manifest_version":3,"name":"n","version":"1","host_permissions":["{wide}"]}}"#);
        assert!(read_manifest(folder(&m).path()).unwrap().all_sites, "{wide}");
    }
}

#[test]
fn unsupported_or_dangerous_manifests_are_refused() {
    let check = |manifest: &str| code(read_manifest(folder(manifest).path()));
    assert_eq!(check(r#"{"manifest_version":2,"name":"n","version":"1"}"#), "ext_version");
    for permission in ["nativeMessaging", "debugger"] {
        let m = format!(r#"{{"manifest_version":3,"name":"n","version":"1","permissions":["{permission}"]}}"#);
        assert_eq!(check(&m), "ext_forbidden");
        let optional = format!(r#"{{"manifest_version":3,"name":"n","version":"1","optional_permissions":["{permission}"]}}"#);
        assert_eq!(check(&optional), "ext_forbidden");
    }
    for bad in ["{", r#"{"manifest_version":3,"version":"1"}"#, r#"{"manifest_version":3,"name":" ","version":"1"}"#, r#"{"manifest_version":3,"name":"n","version":"x"}"#] {
        assert_eq!(check(bad), "ext_manifest", "{bad}");
    }
    assert_eq!(code(read_manifest(tempfile::tempdir().unwrap().path())), "ext_manifest");
}

#[test]
fn translated_names_are_looked_up() {
    let d = folder(r#"{"manifest_version":3,"name":"__MSG_appName__","version":"1","default_locale":"en"}"#);
    let put = |locale: &str, text: &str| {
        let dir = d.path().join("_locales").join(locale);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("messages.json"), format!(r#"{{"APPNAME":{{"message":"{text}"}}}}"#)).unwrap();
    };
    put("en", "Notes");
    assert_eq!(read_manifest(d.path()).unwrap().name, "Notes");
    put("tr", "Notlar");
    assert_eq!(read_manifest(d.path()).unwrap().name, "Notlar", "Turkish is preferred");
}

#[test]
fn nothing_is_installed_until_confirmed_and_the_copy_is_our_own() {
    let data = tempfile::tempdir().unwrap();
    let store = Store::new(data.path());
    let source = folder(MANIFEST);
    let staged = store.stage(source.path()).unwrap();
    assert!(store.list().is_empty());
    let installed = store.install(&staged.id).unwrap();
    assert!(installed.enabled && installed.engine_id.is_none());
    fs::write(source.path().join("c.js"), "changed").unwrap();
    assert_eq!(fs::read_to_string(store.files(&staged.id).join("c.js")).unwrap(), "1");

    store.set_enabled(&staged.id, false).unwrap();
    store.set_engine_id(&staged.id, "abcdef");
    let again = Store::new(data.path()).list();
    assert_eq!((again.len(), again[0].enabled, again[0].engine_id.as_deref()), (1, false, Some("abcdef")));

    store.remove(&staged.id).unwrap();
    assert!(store.list().is_empty() && !store.files(&staged.id).exists());
    assert!(store.install(&staged.id).is_err(), "a staged copy is used once");
    for id in ["..", "a/b", "", "../registry.json"] {
        assert!(store.remove(id).is_err(), "{id}");
    }
}

#[test]
fn removed_extensions_are_retired_until_the_engine_forgets_them() {
    let data = tempfile::tempdir().unwrap();
    let store = Store::new(data.path());
    let staged = store.stage(folder(MANIFEST).path()).unwrap();
    store.install(&staged.id).unwrap();
    store.engine_synced(&Synced { loaded: vec![(staged.id.clone(), "engine-1".into())], removed: vec![] });
    assert_eq!(store.engine_set().wanted[0].engine_id.as_deref(), Some("engine-1"));
    store.remove(&staged.id).unwrap();
    assert_eq!(store.engine_set().retired, ["engine-1"]);
    store.engine_synced(&Synced { loaded: vec![], removed: vec!["engine-1".into()] });
    assert!(store.engine_set().retired.is_empty());
}

#[test]
fn archives_are_unpacked_including_crx_and_one_wrapping_folder() {
    let data = tempfile::tempdir().unwrap();
    let store = Store::new(data.path());
    let d = tempfile::tempdir().unwrap();
    let manifest = br#"{"manifest_version":3,"name":"Zipli","version":"1"}"#;
    let plain = d.path().join("a.zip");
    zip_of(&plain, &[("manifest.json", manifest), ("js/c.js", b"1")], b"");
    assert_eq!(store.stage(&plain).unwrap().name, "Zipli");
    // CRX3: "Cr24", version 3, header length, header, then the zip.
    let crx = d.path().join("b.crx");
    zip_of(&crx, &[("pkg/manifest.json", manifest), ("pkg/c.js", b"1")], b"Cr24\x03\x00\x00\x00\x04\x00\x00\x00HEAD");
    assert_eq!(code(store.stage(&crx)), "ext_archive");
    fs::copy(&plain, &crx).unwrap();
    assert_eq!(code(store.stage(&crx)), "ext_archive");
    let wrapped = d.path().join("wrapped.zip");
    zip_of(&wrapped, &[("pkg/manifest.json", manifest), ("pkg/c.js", b"1")], b"");
    let staged = store.stage(&wrapped).unwrap();
    store.install(&staged.id).unwrap();
    assert!(store.files(&staged.id).join("c.js").exists());
    assert_eq!(code(store.stage(&d.path().join("missing.zip"))), "ext_archive");
    fs::write(d.path().join("junk.zip"), b"not a zip").unwrap();
    assert_eq!(code(store.stage(&d.path().join("junk.zip"))), "ext_archive");
}

#[test]
fn archives_cannot_write_outside_or_fill_the_disk() {
    let data = tempfile::tempdir().unwrap();
    let store = Store::new(data.path());
    let d = tempfile::tempdir().unwrap();
    let manifest = br#"{"manifest_version":3,"name":"x","version":"1"}"#;
    for evil in ["../evil.txt", "a/../../evil.txt", "/abs.txt"] {
        let path = d.path().join("evil.zip");
        zip_of(&path, &[("manifest.json", manifest), (evil, b"x")], b"");
        assert_eq!(code(store.stage(&path)), "ext_archive", "{evil}");
    }
    assert!(!data.path().join("evil.txt").exists() && !data.path().join("extensions/evil.txt").exists());
    let big = d.path().join("big.zip");
    zip_of(&big, &[("manifest.json", manifest), ("big.bin", &vec![0u8; MAX_FILE_BYTES as usize + 1])], b"");
    assert_eq!(code(store.stage(&big)), "ext_too_large");
}
