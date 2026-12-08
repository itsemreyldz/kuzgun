use super::*;
use crate::storage::{VaultStore, SLOT_A_FILE};
use std::fs;
use tempfile::tempdir;

#[test]
fn the_version_that_ran_before_is_remembered() {
    let d = tempdir().unwrap();
    let file = d.path().join("versions.json");
    assert_eq!(note_run(&file, "2.0.0", 14, None).previous, None);
    assert_eq!(note_run(&file, "2.0.0", 14, None).previous, None);
    let after = note_run(&file, "2.1.0", 15, None);
    assert_eq!(after.previous, Some(Ran { version: "2.0.0".into(), schema: 14 }));
    // Starting the same version again keeps what is known.
    assert_eq!(note_run(&file, "2.1.0", 15, None).previous, after.previous);
    fs::write(&file, b"bozuk").unwrap();
    assert_eq!(note_run(&file, "2.1.0", 15, None).previous, None);
}

#[test]
fn an_installation_from_before_this_record_counts_as_the_last_release_without_one() {
    let d = tempdir().unwrap();
    let file = d.path().join("versions.json");
    let unrecorded = Ran { version: "1.0.1".into(), schema: 6 };
    assert_eq!(note_run(&file, "2.0.0", 14, Some(unrecorded.clone())).previous, Some(unrecorded.clone()));
    // Once recorded, the record decides.
    assert_eq!(note_run(&file, "2.0.0", 14, None).previous, Some(unrecorded));
}

#[test]
fn only_an_older_version_is_somewhere_to_go_back_to() {
    let ran = |v: &str| Some(Ran { version: v.into(), schema: 14 });
    assert!(is_older(&ran("2.0.0"), "2.1.0").is_some());
    assert!(is_older(&ran("2.1.0-beta.1"), "2.1.0").is_some());
    assert!(is_older(&ran("2.1.0"), "2.0.0").is_none(), "after going back there is nothing further back");
    assert!(is_older(&None, "2.1.0").is_none());
    assert!(is_older(&ran("çöp"), "2.1.0").is_none());
}

fn vault_with(dir: &Path, payload: &[u8]) {
    VaultStore::open(dir).unwrap().commit(payload).unwrap();
}

fn current(dir: &Path) -> Vec<u8> {
    VaultStore::open(dir).unwrap().load().unwrap().unwrap().payload
}

#[test]
fn the_copy_from_before_the_migration_takes_the_vaults_place() {
    let d = tempdir().unwrap();
    vault_with(d.path(), b"yeni bicim");
    fs::write(d.path().join("vault_pre_migration_v14.bin"), b"eski bicim").unwrap();

    assert!(!prepare(d.path(), 15, 15).unwrap(), "same format: nothing to change");
    assert_eq!(current(d.path()), b"yeni bicim");

    assert!(prepare(d.path(), 14, 15).unwrap());
    assert_eq!(current(d.path()), b"eski bicim");
    undo(d.path()).unwrap();
    assert_eq!(current(d.path()), b"yeni bicim", "a failed installation leaves everything as it was");
}

#[test]
fn without_that_copy_nothing_is_touched() {
    let d = tempdir().unwrap();
    vault_with(d.path(), b"yeni bicim");
    let before = fs::read(d.path().join(SLOT_A_FILE)).unwrap();
    assert!(prepare(d.path(), 14, 15).is_err());
    assert_eq!(fs::read(d.path().join(SLOT_A_FILE)).unwrap(), before);
    assert!(!d.path().join(BEFORE).exists());
}
