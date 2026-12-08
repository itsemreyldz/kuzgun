use super::*;
use crate::storage::{SLOT_A_FILE, SLOT_B_FILE};
use crate::{migrator::HistoryEntry, Error, Vault};
use std::fs;
use tempfile::tempdir;

const PASSWORD: &[u8] = b"parola-uzun-1";

fn visit(vault: &mut Vault, url: &str) {
    vault.data_mut().history.push(HistoryEntry { url: url.into(), title: "t".into(), last_visit_ms: 1, visits: 1 });
    vault.save().unwrap();
}

fn damage(dir: &Path) {
    fs::write(dir.join(SLOT_A_FILE), b"bozuk").unwrap();
    fs::write(dir.join(SLOT_B_FILE), b"bozuk").unwrap();
}

/// A vault with one old snapshot holding `https://a.example/`.
fn with_a_snapshot(dir: &Path) {
    let mut vault = Vault::create(dir, PASSWORD).unwrap();
    visit(&mut vault, "https://a.example/");
    drop(vault);
    forget(dir);
    drop(Vault::unlock(dir, PASSWORD).unwrap());
}

#[test]
fn an_unlock_keeps_a_snapshot_and_busy_saving_does_not_pile_them_up() {
    let d = tempdir().unwrap();
    with_a_snapshot(d.path());
    assert_eq!(list(d.path()).len(), 1);
    let mut vault = Vault::unlock(d.path(), PASSWORD).unwrap();
    for i in 0..5 {
        visit(&mut vault, &format!("https://{i}.example/"));
    }
    assert_eq!(list(d.path()).len(), 1);
}

#[test]
fn only_the_five_newest_stay() {
    let d = tempdir().unwrap();
    for at in 1..=8u64 {
        keep(d.path(), b"icerik", at * GAP_MS).unwrap();
    }
    let kept: Vec<u64> = list(d.path()).iter().map(|(at, _)| at / GAP_MS).collect();
    assert_eq!(kept, [8, 7, 6, 5, 4]);
}

#[test]
fn damaged_slots_are_rebuilt_from_the_newest_snapshot() {
    let d = tempdir().unwrap();
    with_a_snapshot(d.path());
    damage(d.path());
    let vault = Vault::unlock(d.path(), PASSWORD).unwrap();
    assert_eq!(vault.data().history.len(), 1);
    assert!(vault.restored_from().is_some());
    drop(vault);
    assert!(Vault::unlock(d.path(), PASSWORD).unwrap().restored_from().is_none(), "the slots are whole again");

    // Even with the slots gone, there is still a vault, not a first run.
    fs::remove_file(d.path().join(SLOT_A_FILE)).unwrap();
    fs::remove_file(d.path().join(SLOT_B_FILE)).unwrap();
    assert!(Vault::exists(d.path()));
    assert_eq!(Vault::unlock(d.path(), PASSWORD).unwrap().data().history.len(), 1);
}

#[test]
fn a_wrong_password_changes_nothing() {
    let d = tempdir().unwrap();
    with_a_snapshot(d.path());
    damage(d.path());
    assert!(matches!(Vault::unlock(d.path(), b"yanlis parola"), Err(Error::Decrypt)));
    assert_eq!(fs::read(d.path().join(SLOT_A_FILE)).unwrap(), b"bozuk");
    assert_eq!(list(d.path()).len(), 1);
}

#[test]
fn a_damaged_snapshot_is_passed_over() {
    let d = tempdir().unwrap();
    with_a_snapshot(d.path());
    let newer = d.path().join(DIR).join(format!("vault-{:013}.bin", u64::MAX / 2_000_000_000));
    fs::write(newer, b"yarim").unwrap();
    damage(d.path());
    assert_eq!(Vault::unlock(d.path(), PASSWORD).unwrap().data().history.len(), 1);

    forget(d.path());
    damage(d.path());
    assert!(matches!(Vault::unlock(d.path(), PASSWORD), Err(Error::Corrupted(_))));
}

#[test]
fn no_older_copy_survives_a_new_password_or_a_cleared_history() {
    let d = tempdir().unwrap();
    with_a_snapshot(d.path());
    fs::write(d.path().join("vault_pre_migration_v9.bin"), b"eski").unwrap();
    let mut vault = Vault::unlock(d.path(), PASSWORD).unwrap();
    vault.change_password(b"yepyeni-parola-2").unwrap();
    drop(vault);
    assert!(!d.path().join("vault_pre_migration_v9.bin").exists());
    damage(d.path());
    assert!(matches!(Vault::unlock(d.path(), PASSWORD), Err(Error::Decrypt)), "the old password opens no snapshot");

    let mut vault = Vault::unlock(d.path(), b"yepyeni-parola-2").unwrap();
    vault.data_mut().history.clear();
    vault.forget_older_copies().unwrap();
    drop(vault);
    damage(d.path());
    assert!(Vault::unlock(d.path(), b"yepyeni-parola-2").unwrap().data().history.is_empty());
}
