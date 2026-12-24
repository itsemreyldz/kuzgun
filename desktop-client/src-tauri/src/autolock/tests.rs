use super::*;

#[test]
fn an_idle_user_is_locked_out_and_an_active_one_gets_the_rest_of_the_time() {
    assert_eq!(verdict(300_000, 300_000), Verdict::Lock);
    assert_eq!(verdict(300_000, 900_000), Verdict::Lock);
    assert_eq!(verdict(300_000, 0), Verdict::Wait(300_000));
    assert_eq!(verdict(300_000, 120_000), Verdict::Wait(180_000), "only what is left, not another whole period");
}

#[test]
fn only_the_timed_choices_have_a_limit() {
    assert_eq!(limit_ms(AutoLock::Minutes5), Some(300_000));
    assert_eq!(limit_ms(AutoLock::Hour1), Some(3_600_000));
    assert_eq!(limit_ms(AutoLock::Session), None);
    assert_eq!(limit_ms(AutoLock::OnClose), None);
}

#[cfg(windows)]
#[test]
fn the_sealed_password_comes_back_only_as_it_was_and_not_from_another_file() {
    let sealed = dpapi::protect(b"correct horse battery").expect("this account can seal");
    assert!(!sealed.windows(7).any(|w| w == b"correct"), "the password is not in the file");
    assert!(dpapi::unprotect(&sealed).is_some_and(|v| v.as_slice() == b"correct horse battery"));
    let mut broken = sealed.clone();
    let last = broken.len() - 1;
    broken[last] ^= 0xff;
    assert!(dpapi::unprotect(&broken).is_none(), "a damaged file opens nothing");
    assert!(dpapi::unprotect(b"not sealed at all").is_none());
}

#[cfg(windows)]
#[test]
fn device_record_is_not_the_password_and_cannot_cross_vaults() {
    let dir = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    let password = b"synthetic-test-secret";
    let mut v = Vault::create(dir.path(), password).unwrap();
    let _other = Vault::create(other.path(), password).unwrap();
    seal(&v).unwrap();
    let record = unseal(dir.path()).unwrap();
    assert!(record.starts_with(b"\xffKZ2") && record.len() == 36);
    assert!(!record.windows(password.len()).any(|part| part == password));
    assert!(Vault::unlock_device(dir.path(), &record, true).is_err());
    v.data_mut().settings.auto_lock = AutoLock::Session;
    v.save().unwrap();
    assert!(Vault::unlock_device(dir.path(), &record, true).is_ok());
    assert!(Vault::unlock_device(other.path(), &record, false).is_err());
    assert!(Vault::unlock_device(dir.path(), &record[..35], true).is_err());
    v.change_password(b"synthetic-new-secret").unwrap();
    assert!(Vault::unlock_device(dir.path(), &record, true).is_err());
    forget(dir.path());
    assert!(unseal(dir.path()).is_none());
}

#[cfg(windows)]
#[test]
fn legacy_session_migrates_without_rewriting_vault_data() {
    let dir = tempfile::tempdir().unwrap();
    let password = b"legacy-synthetic";
    let mut v = Vault::create(dir.path(), password).unwrap();
    v.data_mut().settings.auto_lock = AutoLock::Session;
    let generation = v.save().unwrap();
    let path = dir.path().join(FILE);
    fs::write(&path, dpapi::protect(password).unwrap()).unwrap();
    let old = unseal(dir.path()).unwrap();
    let opened = Vault::unlock_device(dir.path(), &old, true).unwrap();
    seal(&opened).unwrap();
    let new = unseal(dir.path()).unwrap();
    assert!(!new.as_slice().eq(password));
    assert_eq!(Vault::unlock_device(dir.path(), &new, true).unwrap().generation(), generation);
    fs::write(&path, vec![0; 65537]).unwrap();
    assert!(unseal(dir.path()).is_none());
    assert!(Vault::unlock(dir.path(), password).is_ok());
}

#[cfg(windows)]
#[test]
fn a_sharing_violation_cannot_revive_a_locked_session() {
    use std::os::windows::fs::OpenOptionsExt;
    let root = tempfile::tempdir().unwrap();
    let v = Vault::create(root.path(), b"synthetic-test").unwrap();
    seal(&v).unwrap();
    let held = fs::OpenOptions::new().read(true).share_mode(1).open(root.path().join(FILE)).unwrap();
    forget(root.path());
    drop(held);
    assert!(root.path().join(FILE).exists());
    assert!(unseal(root.path()).is_none());
    seal(&v).unwrap();
    assert!(unseal(root.path()).is_some());
}
