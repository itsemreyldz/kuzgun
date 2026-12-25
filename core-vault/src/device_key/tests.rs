use super::*;
use crate::storage::{SLOT_A_FILE, SLOT_B_FILE};
use tempfile::tempdir;

fn record(v: &Vault) -> Zeroizing<Vec<u8>> {
    v.wrap_device_key(|r| Zeroizing::new(r.to_vec()))
}

/// Stands in for the shell, which seals with Windows.
fn keep(v: &Vault) {
    std::fs::write(v.dir().join(FILE), v.frame(&record(v))).unwrap();
}

#[test]
fn a_vault_without_a_password_opens_only_with_its_own_key() {
    let (dir, other) = (tempdir().unwrap(), tempdir().unwrap());
    let mut v = Vault::create_without_password(dir.path(), |_| Ok(())).unwrap();
    v.data_mut().folders.push("iş".into());
    v.save().unwrap();
    keep(&v);
    assert!(!v.has_password() && !v.matches(b"").unwrap_or(false) && !v.matches(b"parola").unwrap());
    let key = record(&v);
    drop(v);
    for guess in [b"".as_slice(), b"parola", &NO_PASSWORD] {
        assert!(matches!(Vault::unlock(dir.path(), guess), Err(Error::NoPassword)));
    }
    assert_eq!(has_password(dir.path()), Some(false));
    let opened = Vault::unlock_owner(dir.path(), &current(dir.path(), FILE).unwrap()).unwrap();
    assert_eq!(opened.data().folders, ["iş"]);

    // Two such vaults share nothing: the key is random, not built in.
    let second = Vault::create_without_password(other.path(), |_| Ok(())).unwrap();
    assert!(*record(&second) != *key);
    assert!(Vault::unlock_owner(other.path(), &key).is_err());
    assert!(Vault::unlock_owner(dir.path(), b"parola").is_err());
}

#[test]
fn a_password_ends_the_device_key_even_if_its_file_is_left_behind() {
    let dir = tempdir().unwrap();
    let mut v = Vault::create_without_password(dir.path(), |_| Ok(())).unwrap();
    keep(&v);
    let old = record(&v);
    let (file, code) = v.recovery_code().unwrap();
    std::fs::write(dir.path().join(CODE_FILE), file).unwrap();
    v.change_password(b"yeni parola").unwrap();
    // As after a power cut: nothing was tidied away.
    assert!(dir.path().join(FILE).exists());
    assert!(current(dir.path(), FILE).is_none() && current(dir.path(), CODE_FILE).is_none());
    drop(v);
    assert!(Vault::unlock_owner(dir.path(), &old).is_err());
    assert!(unlock_with_code(dir.path(), &code).is_err());
    assert!(Vault::unlock(dir.path(), b"yeni parola").unwrap().has_password());
}

#[test]
fn choosing_the_same_password_again_still_changes_the_key() {
    let dir = tempdir().unwrap();
    let mut v = Vault::create(dir.path(), b"parola").unwrap();
    keep(&v);
    let old = record(&v);
    assert!(current(dir.path(), FILE).is_some());
    v.change_password(b"parola").unwrap();
    assert!(current(dir.path(), FILE).is_none());
    assert!(Vault::unlock_owner(dir.path(), &old).is_err());
}

#[test]
fn an_interrupted_change_leaves_the_vault_openable_as_before() {
    let dir = tempdir().unwrap();
    let mut v = Vault::create_without_password(dir.path(), |_| Ok(())).unwrap();
    keep(&v);
    let obstacle = dir.path().join(crate::storage::TMP_FILE);
    std::fs::create_dir(&obstacle).unwrap();
    assert!(v.change_password(b"yeni").is_err());
    std::fs::remove_dir(&obstacle).unwrap();
    assert!(!v.has_password());
    drop(v);
    assert!(Vault::unlock_owner(dir.path(), &current(dir.path(), FILE).unwrap()).is_ok());
}

#[test]
fn the_recovery_code_opens_it_and_typing_mistakes_are_told_apart() {
    let dir = tempdir().unwrap();
    let v = Vault::create_without_password(dir.path(), |_| Ok(())).unwrap();
    let (file, code) = v.recovery_code().unwrap();
    assert!(!file.windows(8).any(|w| w == &code.as_bytes()[..8]));
    std::fs::write(dir.path().join(CODE_FILE), file).unwrap();
    let (_, other) = v.recovery_code().unwrap();
    drop(v);
    assert_eq!(code.len(), 39);
    assert!(unlock_with_code(dir.path(), &code).is_ok());
    assert!(unlock_with_code(dir.path(), &code.to_lowercase().replace('-', " ")).is_ok());
    let mut wrong = code.to_string();
    let last = if wrong.ends_with('7') { "8" } else { "7" };
    wrong.replace_range(38.., last);
    for text in [wrong.as_str(), "", "şifre", &code[..30], &format!("{}0", *code)] {
        assert!(matches!(unlock_with_code(dir.path(), text), Err(Error::InvalidInput(MISTYPED))), "{text}");
    }
    assert!(matches!(unlock_with_code(dir.path(), &other), Err(Error::Decrypt)));
}

#[test]
fn a_damaged_vault_without_a_password_comes_back_from_its_snapshot() {
    let dir = tempdir().unwrap();
    let mut v = Vault::create_without_password(dir.path(), |_| Ok(())).unwrap();
    v.data_mut().folders.push("kalan".into());
    v.forget_older_copies().unwrap();
    keep(&v);
    drop(v);
    std::fs::write(dir.path().join(SLOT_A_FILE), b"broken").unwrap();
    std::fs::write(dir.path().join(SLOT_B_FILE), b"broken").unwrap();
    let back = Vault::unlock_owner(dir.path(), &current(dir.path(), FILE).unwrap()).unwrap();
    assert!(back.restored_from().is_some());
    assert_eq!(back.data().folders, ["kalan"]);
}

#[test]
fn looking_at_a_vault_changes_nothing_in_its_folder() {
    let dir = tempdir().unwrap();
    drop(Vault::create(dir.path(), b"parola").unwrap());
    let tmp = dir.path().join(crate::storage::TMP_FILE);
    std::fs::write(&tmp, b"a commit in progress").unwrap();
    assert_eq!(has_password(dir.path()), Some(true));
    assert!(current(dir.path(), FILE).is_none() && tmp.exists());
    assert_eq!(has_password(&dir.path().join("yok")), None);
    assert!(!dir.path().join("yok").exists());
}

#[test]
fn without_a_kept_key_no_vault_is_made() {
    let dir = tempdir().unwrap();
    assert!(Vault::create_without_password(dir.path(), |_| Err(Error::InvalidInput("cannot be sealed"))).is_err());
    assert!(!Vault::exists(dir.path()));
    let v = Vault::create_without_password(dir.path(), |v| {
        assert!(!Vault::exists(v.dir()), "the key comes first");
        keep(v);
        Ok(())
    });
    drop(v.unwrap());
    assert!(Vault::unlock_owner(dir.path(), &current(dir.path(), FILE).unwrap()).is_ok());
}
