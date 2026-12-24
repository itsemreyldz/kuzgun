use super::*;

fn picture(width: u32, height: u32) -> Vec<u8> {
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    let rgb: Vec<u8> = (0..width * height * 3).map(|i| (i % 251) as u8).collect();
    encoder.write_header().unwrap().write_image_data(&rgb).unwrap();
    out
}

fn sample() -> VaultData {
    let mut data = VaultData::default();
    data.folders.push("Banka".into());
    data.history.push(crate::migrator::HistoryEntry { url: "https://a.example/".into(), title: "a".into(), last_visit_ms: 1, visits: 1 });
    data
}

#[test]
fn a_picture_carries_the_package_and_looks_the_same() {
    let password = b"uzun bir parola";
    let original = picture(200, 120);
    let hidden = hide(&original, &compact(&sample(), password).unwrap()).unwrap();
    let (_, _, before) = pixels(&original).unwrap();
    let (_, _, after) = pixels(&hidden).unwrap();
    assert!(before.iter().zip(&after).all(|(a, b)| a.abs_diff(*b) <= 1));

    let restored = open(&hidden, password).unwrap();
    assert_eq!(restored.data.folders, ["Banka"]);
    assert!(restored.data.history.is_empty());
    assert!(open(&hidden, b"yanlis parola 1").is_err());
    assert!(open(&original, password).is_err());
    assert!(hide(&picture(10, 10), &[0; 4096]).is_err());
}

#[test]
fn a_full_package_brings_back_history() {
    let dir = std::env::temp_dir();
    let sealed = full(&sample(), &dir, b"uzun bir parola").unwrap();
    assert_eq!(open(&sealed, b"uzun bir parola").unwrap().data.history.len(), 1);
    assert!(full(&sample(), &dir, b"kisa").is_err());
}

#[test]
fn one_file_moves_the_vault_with_its_local_memory() {
    use crate::recall::{Page, Store};
    use crate::{Error, Vault};
    let (old, new) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let mut vault = Vault::create(old.path(), b"uzun bir parola").unwrap();
    vault.data_mut().recall_key = crate::recall::new_key().unwrap();
    let own = crate::blobs::seal(&old.path().join(BLOBS), b"resim").unwrap();
    vault.data_mut().own_wallpaper = Some(own.clone());
    vault.save().unwrap();
    let key = vault.data().recall_key.clone();
    let page = Page { url: "https://a.example/".into(), title: "Kuzgun".into(), text: "kuzgunlar".into(), seen_ms: 5, vector: Vec::new(), model: String::new() };
    Store::new(&old.path().join(MEMORY), &key).unwrap().put(&page).unwrap();

    let package = full(vault.data(), old.path(), b"uzun bir parola").unwrap();
    let target = new.path().join("kasa");
    assert!(restore_into(&target, &package, b"yanlis parola 1").is_err());
    assert!(!Vault::exists(&target), "a wrong password creates nothing");
    restore_into(&target, &package, b"uzun bir parola").unwrap();
    assert_eq!(Store::new(&target.join(MEMORY), &key).unwrap().get(&page.url).unwrap().title, "Kuzgun");
    assert_eq!(crate::blobs::open(&target.join(BLOBS), &own).unwrap().as_slice(), b"resim", "the user's own picture comes along");
    assert!(matches!(restore_into(&target, &package, b"uzun bir parola"), Err(Error::AlreadyExists)));
}

#[test]
fn a_package_cannot_choose_where_it_writes() {
    let memory = vec![("../vault_slot_a.bin".to_string(), "eA==".to_string())];
    let package = seal(VaultData::default(), Vec::new(), memory, b"uzun bir parola").unwrap();
    assert!(open(&package, b"uzun bir parola").is_err());
}
