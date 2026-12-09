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
    assert_eq!(&**dpapi::unprotect(&sealed).expect("and open it again"), b"correct horse battery");
    let mut broken = sealed.clone();
    let last = broken.len() - 1;
    broken[last] ^= 0xff;
    assert!(dpapi::unprotect(&broken).is_none(), "a damaged file opens nothing");
    assert!(dpapi::unprotect(b"not sealed at all").is_none());
}

#[cfg(windows)]
#[test]
fn a_seal_is_written_beside_the_vault_and_forgotten_on_request() {
    let dir = std::env::temp_dir().join(format!("kuzgun-autolock-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    seal(&dir, b"pw").unwrap();
    assert_eq!(&**unseal(&dir).unwrap(), b"pw");
    forget(&dir);
    assert!(unseal(&dir).is_none());
    let _ = fs::remove_dir_all(&dir);
}
