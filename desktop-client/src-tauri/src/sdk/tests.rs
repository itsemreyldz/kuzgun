use super::*;
use std::{fs, path::PathBuf};

fn store() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../store")
}

fn listed_here() -> Vec<(Entry, Package)> {
    let entries = sdk::parse_index(&fs::read(store().join(sdk::INDEX_FILE)).unwrap()).unwrap();
    entries
        .into_iter()
        .map(|e| {
            // The same bytes the store serves: size and SHA-256 must match the list.
            let package = sdk::check_download(&e, &fs::read(store().join(&e.file)).unwrap()).unwrap_or_else(|err| panic!("{}: {err}", e.file));
            (e, package)
        })
        .collect()
}

fn tool(id: &str, values: &[(&str, &str)], page: Option<serde_json::Value>) -> String {
    let package = listed_here().into_iter().find(|(e, _)| e.id == id).unwrap().1;
    let values = values.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
    run(&package, &input(&package, &values, page)).unwrap_or_else(|e| panic!("{id}: {e:?}"))
}

#[test]
fn every_package_in_the_store_is_listed_correctly() {
    let listed = listed_here();
    assert!(listed.len() >= 5);
    for file in fs::read_dir(store()).unwrap().flatten() {
        let name = file.file_name().to_string_lossy().into_owned();
        if name.ends_with(".json") && name != sdk::INDEX_FILE {
            assert!(listed.iter().any(|(e, _)| e.file == name), "{name} is not in the list");
        }
    }
}

#[test]
fn the_sample_tools_work() {
    let vat = tool("kdv", &[("amount", "1000"), ("rate", "20"), ("direction", "KDV hariç tutardan")], None);
    assert!(vat.contains("200,00") && vat.contains("1.200,00"), "{vat}");
    let back = tool("kdv", &[("amount", "1.200,00"), ("rate", "20"), ("direction", "KDV dahil tutardan")], None);
    assert!(back.contains("1.000,00"), "{back}");

    let text = tool("metin", &[("text", "İstanbul Şişli ığdır"), ("how", "Adres için (slug)")], None);
    assert_eq!(text, "istanbul-sisli-igdir");
    assert_eq!(tool("metin", &[("text", "ışık ili"), ("how", "BÜYÜK HARF")], None), "IŞIK İLİ");

    let page = serde_json::json!({ "title": "Başlık", "url": "https://a.example/", "text": "kuzgun kuzgun uçar. ".repeat(100) });
    let reading = tool("okuma", &[], Some(page));
    assert!(reading.contains("300 sözcük") && reading.contains("kuzgun"), "{reading}");
}
