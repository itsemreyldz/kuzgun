use super::*;
use storage::{SLOT_A_FILE, SLOT_B_FILE, TMP_FILE};

#[test]
fn failed_rekey_keeps_the_open_key_and_the_previous_generation() {
    let dir = tempfile::tempdir().unwrap();
    let mut v = Vault::create(dir.path(), b"test-old").unwrap();
    let generation = v.generation();
    let obstacle = dir.path().join(TMP_FILE);
    std::fs::create_dir(&obstacle).unwrap();
    assert!(v.change_password(b"test-new").is_err());
    assert!(v.matches(b"test-old").unwrap());
    assert_eq!(v.generation(), generation);
    std::fs::remove_dir(obstacle).unwrap();
    assert!(Vault::unlock(dir.path(), b"test-old").is_ok());
}

#[cfg(windows)]
#[test]
fn a_denied_second_rename_rolls_back_the_first() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = tempfile::tempdir().unwrap();
    let mut v = Vault::create(dir.path(), b"test-old").unwrap();
    let path = dir.path().join(SLOT_B_FILE);
    let guard = std::fs::OpenOptions::new().read(true).share_mode(1).open(&path).unwrap();
    assert!(v.change_password(b"test-new").is_err());
    drop(guard);
    assert!(Vault::unlock(dir.path(), b"test-old").is_ok());
    assert!(Vault::unlock(dir.path(), b"test-new").is_err());
}

#[test]
fn device_record_never_restores_a_snapshot_or_ignores_an_io_failure() {
    let dir = tempfile::tempdir().unwrap();
    let v = Vault::create(dir.path(), b"test-pass").unwrap();
    let record = v.wrap_device_key(|r| Zeroizing::new(r.to_vec()));
    let a = dir.path().join(SLOT_A_FILE);
    let b = dir.path().join(SLOT_B_FILE);
    let original = std::fs::read(&a).unwrap();
    std::fs::remove_file(&b).unwrap();
    std::fs::create_dir(&b).unwrap();
    assert!(Vault::unlock(dir.path(), b"test-pass").is_err());
    assert!(std::fs::read(&a).unwrap() == original);
    std::fs::remove_dir(&b).unwrap();
    std::fs::write(&a, b"broken").unwrap();
    std::fs::write(&b, b"broken").unwrap();
    assert!(Vault::unlock_device(dir.path(), &record, false).is_err());
    assert!(std::fs::read(&a).unwrap() == b"broken");
}

#[test]
fn argon2_output_matches_pre_upgrade_implementation() {
    let salt = [12; crypto::SALT_LEN];
    let params = argon2::Params::new(65536, 3, 4, Some(32)).unwrap();
    let previous = argon2::Argon2::new(argon2::Algorithm::Argon2id, argon2::Version::V0x13, params);
    let mut expected = Zeroizing::new([0; 32]);
    previous.hash_password_into(b"test-legacy", &salt, &mut expected[..]).unwrap();
    let current = crypto::derive_key(b"test-legacy", &salt).unwrap();
    assert!(current.ct_eq(&SecureKey::from_slice(&expected[..]).unwrap()));
}
