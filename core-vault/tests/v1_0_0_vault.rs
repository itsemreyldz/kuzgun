//! A vault written by KUZGUN 1.0.0's own code (schema 6, see `fixtures/v1_0_0_vault`) must still open in this
//! version, keep everything the user stored, and be written back in the current format.
//!
//! The fixture holds only made-up data and a throw-away password. It was produced by building the `v1.0.0` tag and
//! running `Vault::create` with a folder, a bookmark and a saved login.
use std::fs;
use std::path::Path;

use core_vault::{Vault, CURRENT_SCHEMA};

const PASSWORD: &[u8] = b"Zq7!mTr-4Vx#Lw9pRb2";

fn copy_fixture(to: &Path) {
    let from = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests").join("fixtures").join("v1_0_0_vault");
    for entry in fs::read_dir(from).expect("fixture folder") {
        let entry = entry.expect("entry");
        fs::copy(entry.path(), to.join(entry.file_name())).expect("copy");
    }
}

#[test]
fn a_1_0_0_vault_opens_with_everything_it_held() {
    let dir = tempfile::tempdir().expect("temp dir");
    copy_fixture(dir.path());

    let vault = Vault::unlock(dir.path(), PASSWORD).expect("the 1.0.0 vault opens with its password");
    assert_eq!(vault.migrated_from(), Some(6), "it was written at schema 6");
    assert_eq!(vault.data().schema_version, CURRENT_SCHEMA, "and is now in memory at the current schema");
    assert!(!vault.recovered(), "both copies are healthy");

    let data = vault.data();
    assert_eq!(data.folders, vec!["Okuma".to_string()]);
    assert_eq!(data.bookmarks.len(), 1);
    assert_eq!(data.bookmarks[0].title, "Kuzgun Haber");
    assert_eq!(data.bookmarks[0].url, "https://haber.example/kuzgunlar");
    assert_eq!(data.bookmarks[0].folder, "Okuma");
    assert_eq!(data.passwords.len(), 1);
    assert_eq!(data.passwords[0].title, "Çay Evi");
    assert_eq!(data.passwords[0].username, "demlik");
    assert_eq!(data.passwords[0].password, "k3l-bir-parola-Ç9");

    // 2.0's switches that ship off stay off for someone who never chose them.
    let settings = serde_json::to_value(&data.settings).expect("settings");
    assert_eq!(settings["recall"], false, "local memory stays off");
}

#[test]
fn a_1_0_0_vault_is_written_back_in_the_current_format_and_reopens() {
    let dir = tempfile::tempdir().expect("temp dir");
    copy_fixture(dir.path());

    let mut vault = Vault::unlock(dir.path(), PASSWORD).expect("open");
    vault.save().expect("save");
    drop(vault);

    let again = Vault::unlock(dir.path(), PASSWORD).expect("open again");
    assert_eq!(again.migrated_from(), None, "nothing left to migrate");
    assert_eq!(again.data().schema_version, CURRENT_SCHEMA);
    assert_eq!(again.data().bookmarks.len(), 1);
    assert_eq!(again.data().passwords[0].password, "k3l-bir-parola-Ç9");
}

#[test]
fn a_wrong_password_still_opens_nothing() {
    let dir = tempfile::tempdir().expect("temp dir");
    copy_fixture(dir.path());
    assert!(Vault::unlock(dir.path(), b"not-the-password-1234").is_err());
}
