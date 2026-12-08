use super::*;

#[test]
fn only_new_blocks_are_added_to_the_day() {
    assert_eq!(unwritten(10, 4), 6);
    assert_eq!(unwritten(4, 4), 0);
    // The counters were cleared in between.
    assert_eq!(unwritten(3, 40), 3);
}

fn url(s: &str) -> Url {
    Url::parse(s).unwrap()
}

#[test]
fn portable_mode_is_chosen_by_flag_file_or_env() {
    let exe = Path::new("/apps/kuzgun");
    let appdata = PathBuf::from("/home/u/.local/share/com.kuzgun.browser");
    let (dir, p) = choose_data_dir(Some(exe), false, true, appdata.clone());
    assert!(p && dir == exe.join("KuzgunData"));
    let (dir, p) = choose_data_dir(Some(exe), true, false, appdata.clone());
    assert!(p && dir == exe.join("KuzgunData"));
    let (dir, p) = choose_data_dir(Some(exe), false, false, appdata.clone());
    assert!(!p && dir == appdata);
    let (dir, p) = choose_data_dir(None, true, true, appdata.clone());
    assert!(!p && dir == appdata, "no exe dir: cannot be portable");
}

#[test]
fn navigation_policy() {
    let shield = Shield::with_defaults();
    assert!(navigation_allowed(&url("tauri://localhost/index.html"), false, &shield));
    assert!(navigation_allowed(&url("http://tauri.localhost/"), false, &shield));
    assert!(navigation_allowed(&url("https://example.org/"), false, &shield));
    assert!(!navigation_allowed(&url("file:///C:/Windows/win.ini"), false, &shield));
    assert!(!navigation_allowed(&url("javascript:alert(1)"), false, &shield));
    // the dev server is exempt from blocking rules in debug builds only
    let block_localhost = Shield::new_empty();
    block_localhost.hot_reload(":5173/$document").unwrap();
    assert!(!navigation_allowed(&url("http://localhost:5173/"), false, &block_localhost));
    assert!(navigation_allowed(&url("http://localhost:5173/"), true, &block_localhost));
    let strict = Shield::new_empty();
    strict.hot_reload("||bad.example^$document").unwrap();
    assert!(!navigation_allowed(&url("https://www.bad.example/x"), false, &strict));
    assert!(navigation_allowed(&url("https://good.example/x"), false, &strict));
}

#[test]
fn core_errors_map_to_stable_codes() {
    let code = |e: CoreError| CmdError::from(e).code;
    assert_eq!(code(CoreError::Decrypt), "wrong_password");
    assert_eq!(code(CoreError::NoVault), "no_vault");
    assert_eq!(code(CoreError::AlreadyExists), "already_exists");
    assert_eq!(code(CoreError::EmptyPassword), "empty_password");
    assert_eq!(code(CoreError::Corrupted("x")), "corrupted");
    assert_eq!(code(CoreError::Signature), "signature");
    assert_eq!(code(CoreError::Net("x".into())), "network");
    let json = serde_json::to_string(&CmdError::locked()).unwrap();
    assert_eq!(json, r#"{"code":"locked","message":"vault is locked"}"#);
}

#[test]
fn prefetch_only_resolves_public_domain_names() {
    assert_eq!(prefetch_target("https://www.example.org/a?b"), Some(("www.example.org".into(), 443)));
    assert_eq!(prefetch_target("http://example.org:8080/"), Some(("example.org".into(), 8080)));
    for bad in ["https://localhost/", "https://127.0.0.1/", "https://[::1]/", "https://intranet/", "https://nas.local/", "file:///x", "ftp://a.com/", "nope"] {
        assert_eq!(prefetch_target(bad), None, "{bad}");
    }
}

#[test]
fn third_party_cookies_are_blocked_unless_the_user_allowed_them() {
    let dir = std::env::temp_dir().join(format!("kuzgun-args-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    set_marker(&dir.join("cookies.allow"), false);
    assert!(browser_args(&dir, None).contains(BLOCK_3P_COOKIES_ARG));
    set_marker(&dir.join("cookies.allow"), true);
    assert!(!browser_args(&dir, None).contains(BLOCK_3P_COOKIES_ARG));
    assert!(browser_args(&dir, None).starts_with(BASE_BROWSER_ARGS));
    assert!(!browser_args(&dir, None).contains("proxy"), "no proxy unless switched on");
    let proxied = browser_args(&dir, Some(5151));
    assert!(proxied.contains("--proxy-server=http://127.0.0.1:5151") && proxied.contains("--disable-quic"));
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn default_core_pubkey_is_well_formed() {
    assert!(pubkey_from_b64(CORE_UPDATE_PUBKEY_B64).is_ok());
}
