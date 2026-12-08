use super::*;
use sha2::{Digest, Sha256};

fn tool() -> serde_json::Value {
    serde_json::json!({
        "id": "kdv", "name": "KDV", "version": "1.0.0", "author": "a", "description": "d", "kind": "tool",
        "fields": [{ "id": "net", "label": "Tutar", "kind": "number" }],
        "code": "function run(i) { return i.net }"
    })
}

fn theme(accent: &str, background: &str) -> serde_json::Value {
    serde_json::json!({
        "id": "gece", "name": "Gece", "version": "1.0.0", "author": "a", "description": "d", "kind": "theme",
        "colors": { "accent": accent, "background": background, "surface": "#101826", "raised": "#182234" }
    })
}

fn read(value: &serde_json::Value) -> Result<Package> {
    parse(value.to_string().as_bytes())
}

#[test]
fn a_tool_and_a_theme_are_read() {
    assert_eq!(read(&tool()).unwrap().kind, Kind::Tool);
    assert_eq!(read(&theme("#38BDF8", "#0B1018")).unwrap().kind, Kind::Theme);
}

#[test]
fn what_a_package_may_not_say() {
    let broken = |change: fn(&mut serde_json::Value)| {
        let mut value = tool();
        change(&mut value);
        read(&value)
    };
    assert!(broken(|v| v["id"] = "../x".into()).is_err());
    assert!(broken(|v| v["name"] = "".into()).is_err());
    assert!(broken(|v| v["version"] = "yeni".into()).is_err());
    assert!(broken(|v| v["reads"] = serde_json::json!(["passwords"])).is_err());
    assert!(broken(|v| v["network"] = true.into()).is_err(), "an unknown wish is refused, not ignored");
    assert!(broken(|v| v["code"] = "".into()).is_err());
    assert!(broken(|v| v["wasm"] = "AGFzbQ==".into()).is_err(), "one of code and wasm");
    assert!(broken(|v| v["fields"] = serde_json::json!([{ "id": "page", "label": "x", "kind": "text" }])).is_err());
    assert!(broken(|v| v["fields"] = serde_json::json!([{ "id": "a", "label": "x", "kind": "choice" }])).is_err());
    assert!(broken(|v| v["colors"] = serde_json::json!({})).is_err());
    assert!(parse(&vec![b' '; MAX_PACKAGE_BYTES + 1]).is_err());
}

#[test]
fn a_theme_must_stay_readable() {
    assert!(read(&theme("#38BDF8", "#FFFFFF")).is_err(), "grey text on white");
    assert!(read(&theme("#1E293B", "#0B1018")).is_err(), "an accent that disappears");
    assert!(read(&theme("red", "#0B1018")).is_err());
}

#[test]
fn only_the_listed_bytes_are_accepted_from_the_store() {
    let bytes = tool().to_string().into_bytes();
    let hex: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    let index = serde_json::json!({ "packages": [{
        "id": "kdv", "name": "KDV", "version": "1.0.0", "author": "a", "description": "d", "kind": "tool",
        "file": "kdv.json", "sha256": hex, "size": bytes.len()
    }] });
    let entries = parse_index(index.to_string().as_bytes()).unwrap();
    assert_eq!(check_download(&entries[0], &bytes).unwrap().id, "kdv");
    let mut other = bytes.clone();
    other.push(b' ');
    assert!(check_download(&entries[0], &other).is_err());

    for file in ["../kdv.json", "https://example.com/x.json", "a/b.json", "kdv.js", ".json"] {
        let mut bad = index.clone();
        bad["packages"][0]["file"] = file.into();
        assert!(parse_index(bad.to_string().as_bytes()).is_err(), "{file}");
    }
}

#[test]
fn installed_packages_replace_and_leave() {
    let mut data = VaultData::default();
    install(&mut data, read(&tool()).unwrap()).unwrap();
    let mut newer = tool();
    newer["version"] = "1.1.0".into();
    install(&mut data, read(&newer).unwrap()).unwrap();
    assert_eq!(data.addons.packages.len(), 1);
    assert_eq!(data.addons.packages[0].version, "1.1.0");

    install(&mut data, read(&theme("#38BDF8", "#0B1018")).unwrap()).unwrap();
    assert!(use_theme(&mut data, "kdv").is_err(), "a tool is not a theme");
    use_theme(&mut data, "gece").unwrap();
    assert_eq!(data.addons.look.as_ref().unwrap().colors.background, "#0B1018");
    remove(&mut data, "gece");
    assert!(data.addons.look.is_none(), "removing the theme takes its look away");
    assert_eq!(data.addons.packages.len(), 1);
    assert!(data.public_view().addons.packages.is_empty(), "the code stays in the shell");
}
