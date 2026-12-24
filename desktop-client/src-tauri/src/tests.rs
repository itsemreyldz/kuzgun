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
    let app = if cfg!(windows) { "http://tauri.localhost/" } else { "tauri://localhost/" };
    assert!(navigation_allowed(&url(app), false));
    assert!(navigation_allowed(&url(&format!("{app}index.html#settings")), false));
    assert!(!navigation_allowed(&url(app), true));
    assert!(navigation_allowed(&url("http://localhost:5173/"), true));
    assert!(!navigation_allowed(&url("http://localhost:5173/"), false));
    for raw in [
        "https://example.org/", "file:///C:/Windows/win.ini", "javascript:alert(1)", "about:blank",
        "http://tauri.localhost.evil.test/", "http://ipc.localhost/", "http://tauri.localhost:81/",
        "http://user@tauri.localhost/", "http://localhost:5174/", "http://tauri.localhost/other",
        "blob:http://tauri.localhost/id", "data:text/html,hello", "https://tauri.localhost/",
    ] {
        for dev in [true, false] {
            assert!(!navigation_allowed(&url(raw), dev), "{raw}");
        }
    }
}

#[test]
fn command_scopes() {
    assert!(shell_command("main", "vault_lock"));
    assert!(shell_command(launcher::LABEL, "spotlight_context"));
    assert!(shell_command(popup::LABEL, "popup_context"));
    for label in ["pane-1", "extension", "main-other", launcher::LABEL, popup::LABEL] {
        assert!(!shell_command(label, "vault_lock"));
        assert!(!shell_command(label, "spotlight_unregistered"));
    }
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

#[test]
fn malformed_vault_data_is_not_echoed_in_ipc_errors() {
    let private = "synthetic-private-field";
    let bad = serde_json::from_str::<u32>(&format!("\"{private}\"")).unwrap_err();
    for error in [CoreError::Json(bad), CoreError::Migration(private.into()),
                  CoreError::Io(std::io::Error::other(private))] {
        let wire = serde_json::to_string(&CmdError::from(error)).unwrap();
        assert!(!wire.contains(private));
    }
}
