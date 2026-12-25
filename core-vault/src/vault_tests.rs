use super::*;
use storage::{SLOT_A_FILE, SLOT_B_FILE};
use tempfile::tempdir;

#[test]
fn create_save_unlock_round_trip() {
    let d = tempdir().unwrap();
    assert!(!Vault::exists(d.path()));
    let mut v = Vault::create(d.path(), b"parola").unwrap();
    assert_eq!(v.generation(), 1);
    v.data_mut().bookmarks.push(migrator::Bookmark {
        id: "x".into(),
        title: "KUZGUN".into(),
        url: "https://kuzgun.example/".into(),
        created_ms: 1,
        folder: String::new(),
        updated_ms: 1,
        note: String::new(),
        cover: String::new(),
    });
    v.data_mut().settings.auto_update = false;
    assert_eq!(v.save().unwrap(), 2);
    drop(v);

    assert!(Vault::exists(d.path()));
    let v = Vault::unlock(d.path(), b"parola").unwrap();
    assert_eq!(v.data().bookmarks[0].title, "KUZGUN");
    assert!(!v.data().settings.auto_update);
    assert!(!v.recovered());
    assert!(v.migrated_from().is_none());
}

#[test]
fn vault_files_contain_no_plaintext() {
    let d = tempdir().unwrap();
    let mut v = Vault::create(d.path(), b"parola").unwrap();
    v.data_mut().bookmarks.push(migrator::Bookmark {
        id: "i".into(),
        title: "SUPER-SECRET-TITLE".into(),
        url: "https://secret.example/".into(),
        created_ms: 0,
        folder: String::new(),
        updated_ms: 0,
        note: String::new(),
        cover: String::new(),
    });
    v.save().unwrap();
    for f in [SLOT_A_FILE, SLOT_B_FILE] {
        let bytes = std::fs::read(d.path().join(f)).unwrap();
        let hay = String::from_utf8_lossy(&bytes);
        assert!(!hay.contains("SUPER-SECRET-TITLE") && !hay.contains("secret.example"));
    }
}

#[test]
fn wrong_password_empty_password_and_missing_vault() {
    let d = tempdir().unwrap();
    assert!(matches!(Vault::unlock(d.path(), b"x"), Err(Error::NoVault)));
    assert!(matches!(Vault::create(d.path(), b""), Err(Error::EmptyPassword)));
    assert!(!Vault::exists(d.path()), "failed create leaves nothing behind");
    Vault::create(d.path(), b"right").unwrap();
    assert!(matches!(Vault::unlock(d.path(), b"wrong"), Err(Error::Decrypt)));
    assert!(matches!(Vault::unlock(d.path(), b""), Err(Error::EmptyPassword)));
    assert!(matches!(Vault::create(d.path(), b"right"), Err(Error::AlreadyExists)));
}

#[test]
fn change_password_rekeys_the_vault() {
    let d = tempdir().unwrap();
    let mut v = Vault::create(d.path(), b"old").unwrap();
    v.change_password(b"new").unwrap();
    drop(v);
    assert!(matches!(Vault::unlock(d.path(), b"old"), Err(Error::Decrypt)));
    assert!(Vault::unlock(d.path(), b"new").is_ok());
}

#[test]
fn corrupt_slot_is_recovered_and_healed_on_unlock() {
    let d = tempdir().unwrap();
    let mut v = Vault::create(d.path(), b"pw").unwrap();
    v.data_mut().filter_serial = 42;
    v.save().unwrap();
    drop(v);
    std::fs::write(d.path().join(SLOT_A_FILE), b"garbage").unwrap();

    let v = Vault::unlock(d.path(), b"pw").unwrap();
    assert_eq!(v.data().filter_serial, 42);
    assert_eq!(v.generation(), 3, "unlock re-committed to heal the slot");
    assert!(!v.recovered());
    let store = VaultStore::open(d.path()).unwrap();
    assert!(store.status().iter().all(|(_, s)| matches!(s, storage::SlotStatus::Valid { .. })));
}

#[test]
fn both_slots_destroyed_is_a_typed_error() {
    let d = tempdir().unwrap();
    Vault::create(d.path(), b"pw").unwrap();
    std::fs::write(d.path().join(SLOT_A_FILE), b"").unwrap();
    std::fs::write(d.path().join(SLOT_B_FILE), b"x").unwrap();
    assert!(matches!(Vault::unlock(d.path(), b"pw"), Err(Error::Corrupted(_))));
}

fn write_raw_vault(dir: &Path, password: &[u8], json: &str) -> Vec<u8> {
    let sealed = crypto::seal(password, json.as_bytes()).unwrap();
    VaultStore::open(dir).unwrap().commit(&sealed).unwrap();
    sealed
}

#[test]
fn v1_vault_is_migrated_backed_up_and_saved_as_current() {
    let d = tempdir().unwrap();
    let sealed = write_raw_vault(
        d.path(),
        b"pw",
        r##"{"schema_version":1,"theme_accent":"#abcdef","bookmarks":[{"title":"A","url":"https://a.example/"}]}"##,
    );
    let v = Vault::unlock(d.path(), b"pw").unwrap();
    assert_eq!(v.migrated_from(), Some(1));
    assert_eq!(v.data().schema_version, CURRENT_SCHEMA);
    assert_eq!(v.data().theme.accent, "#abcdef");
    assert_eq!(v.data().bookmarks.len(), 1);
    let backup = std::fs::read(d.path().join("vault_pre_migration_v1.bin")).unwrap();
    assert_eq!(backup, sealed);
    drop(v);

    let again = Vault::unlock(d.path(), b"pw").unwrap();
    assert!(again.migrated_from().is_none(), "already current on disk");
    assert_eq!(again.data().bookmarks[0].url, "https://a.example/");
}

#[test]
fn going_back_hands_the_older_program_the_vault_it_last_saw() {
    let d = tempdir().unwrap();
    let sealed = write_raw_vault(d.path(), b"pw", r#"{"schema_version":6}"#);
    drop(Vault::unlock(d.path(), b"pw").unwrap());
    assert!(rollback::prepare(d.path(), 6, CURRENT_SCHEMA).unwrap());
    // Byte for byte what the older program saved, in the newest slot.
    assert_eq!(VaultStore::open(d.path()).unwrap().load().unwrap().unwrap().payload, sealed);
}

#[test]
fn newer_schema_is_refused_and_left_untouched() {
    let d = tempdir().unwrap();
    let newer = CURRENT_SCHEMA + 1;
    write_raw_vault(d.path(), b"pw", &format!(r#"{{"schema_version":{newer}}}"#));
    let before = std::fs::read(d.path().join(SLOT_A_FILE)).unwrap();
    assert!(matches!(Vault::unlock(d.path(), b"pw"), Err(Error::UnsupportedVersion(v)) if v == newer));
    assert_eq!(std::fs::read(d.path().join(SLOT_A_FILE)).unwrap(), before);
}

#[test]
fn non_json_payload_is_an_error_not_a_panic() {
    let d = tempdir().unwrap();
    write_raw_vault(d.path(), b"pw", "this is not json");
    assert!(matches!(Vault::unlock(d.path(), b"pw"), Err(Error::Json(_))));
}

#[test]
fn debug_output_hides_secrets() {
    let d = tempdir().unwrap();
    let v = Vault::create(d.path(), b"hunter2hunter2").unwrap();
    let s = format!("{v:?}");
    assert!(!s.contains("hunter2") && !s.contains("key"));
}
