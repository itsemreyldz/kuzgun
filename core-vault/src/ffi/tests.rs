use super::*;
use tempfile::tempdir;

const PW: &str = "mavi kuzgun gece yarisi";

fn core() -> (tempfile::TempDir, Arc<KuzgunCore>) {
    let d = tempdir().unwrap();
    let c = KuzgunCore::new(d.path().to_string_lossy().into_owned());
    (d, c)
}

fn code<T: std::fmt::Debug>(r: FfiResult<T>) -> String {
    match r.unwrap_err() {
        KuzgunError::Failed { code, .. } => code,
    }
}

#[test]
fn full_vault_lifecycle_over_the_ffi_surface() {
    let (d, c) = core();
    assert!(!c.vault_exists() && !c.is_unlocked() && c.snapshot().is_none());
    let created = c.create_vault(PW.into()).unwrap();
    assert!(c.vault_exists() && c.is_unlocked());
    let data: serde_json::Value = serde_json::from_str(&created.data_json).unwrap();
    assert_eq!(data["schema_version"], crate::CURRENT_SCHEMA);
    assert_eq!(data["settings"]["auto_update"], true, "auto-update is on by default");

    c.add_bookmark("Örnek".into(), "https://example.com/".into()).unwrap();
    c.lock();
    assert!(!c.is_unlocked());
    assert_eq!(code(c.add_bookmark("x".into(), "https://x.org/".into())), "locked");

    // a fresh process sees the same vault
    let again = KuzgunCore::new(d.path().to_string_lossy().into_owned());
    assert_eq!(code(again.unlock("yanlis parola".into())), "wrong_password");
    let snap = again.unlock(PW.into()).unwrap();
    let data: serde_json::Value = serde_json::from_str(&snap.data_json).unwrap();
    assert_eq!(data["bookmarks"][0]["title"], "Örnek");
    assert!(snap.generation >= 2);
    assert_eq!(code(again.create_vault(PW.into())), "already_exists");
}

#[test]
fn saved_logins_never_reach_the_host_app() {
    let (d, c) = core();
    c.create_vault(PW.into()).unwrap();
    c.lock();
    let mut vault = crate::Vault::unlock(d.path(), PW.as_bytes()).unwrap();
    let input = crate::passwords::CredentialInput { title: "x".into(), password: "HUNTER-PASS".into(), ..Default::default() };
    crate::passwords::add(vault.data_mut(), input, 1).unwrap();
    vault.save().unwrap();
    drop(vault);
    let snap = c.unlock(PW.into()).unwrap();
    assert!(!snap.data_json.contains("HUNTER"), "{}", snap.data_json);
}

#[test]
fn settings_theme_and_bookmarks_are_validated_and_persisted() {
    let (_d, c) = core();
    c.create_vault(PW.into()).unwrap();

    let off = r#"{"auto_update":true,"shield_enabled":false,"block_third_party_cookies":true,"fingerprint_guard":true,"ghost_decoy":"weather"}"#;
    let snap = c.update_settings(off.into()).unwrap();
    assert!(snap.data_json.contains("\"weather\""));
    assert!(!c.shield_stats().enabled, "settings drive the shield");
    assert_eq!(code(c.update_settings("{not json".into())), "migration");
    assert_eq!(code(c.update_settings(r#"{"clipboard_clear_secs":45}"#.into())), "invalid_input");
    assert_eq!(code(c.update_settings(r##"{"workspaces":{"work":{"accent":"red"}}}"##.into())), "invalid_input");

    assert_eq!(code(c.update_theme(r##"{"accent":"red","ghost_accent":"#FF2A5F","glass_opacity":0.7}"##.into())), "invalid_input");
    let ok = c.update_theme(r##"{"accent":"#4CC9FF","ghost_accent":"#FF2A5F","glass_opacity":9}"##.into()).unwrap();
    assert!(ok.data_json.contains("0.95"), "opacity clamped: {}", ok.data_json);

    assert_eq!(code(c.add_bookmark("x".into(), "javascript:alert(1)".into())), "invalid_input");
    let with = c.add_bookmark("A".into(), "https://a.example/".into()).unwrap();
    let data: serde_json::Value = serde_json::from_str(&with.data_json).unwrap();
    let id = data["bookmarks"][0]["id"].as_str().unwrap().to_string();
    let without = c.remove_bookmark(id).unwrap();
    assert!(serde_json::from_str::<serde_json::Value>(&without.data_json).unwrap()["bookmarks"].as_array().unwrap().is_empty());
}

#[test]
fn password_change_takes_effect() {
    let (d, c) = core();
    c.create_vault(PW.into()).unwrap();
    c.change_password("zupelnie nowe haslo 42".into()).unwrap();
    c.lock();
    let other = KuzgunCore::new(d.path().to_string_lossy().into_owned());
    assert_eq!(code(other.unlock(PW.into())), "wrong_password");
    other.unlock("zupelnie nowe haslo 42".into()).unwrap();
}

#[test]
fn shield_blocks_reports_and_burns() {
    let (_d, c) = core();
    let allow = c.shield_check("https://example.org/".into(), None, "document".into());
    assert!(!allow.blocked && allow.category.is_none());

    let blocked = c.shield_check(
        "https://doubleclick.net/ads/x.js".into(),
        Some("https://news.example/".into()),
        "script".into(),
    );
    assert!(blocked.blocked, "baseline list must stop doubleclick");
    assert!(blocked.category.is_some() && blocked.rule.is_some());
    // unknown resource types degrade to `other` instead of failing
    assert!(c.shield_check("https://doubleclick.net/ads/x.js".into(), None, "bogus".into()).blocked);

    c.shield_report_fingerprint("https://news.example/".into(), "canvas.toDataURL".into());
    let events = c.shield_events_since(0);
    assert!(events.len() >= 2 && events.windows(2).all(|w| w[0].seq < w[1].seq));
    assert!(events.iter().any(|e| e.kind == "fingerprint" && e.target == "canvas.toDataURL"));
    let stats = c.shield_stats();
    assert!(stats.blocked_total >= 2 && stats.rules > 0);
    assert!(c.fingerprint_guard_script().contains("__KUZGUN_FP__"));

    c.shield_report_block("tracker".into(), "https://t.example/p".into(), None, "gecko: etp".into()).unwrap();
    assert!(c.shield_events_since(0).iter().any(|e| e.rule == "gecko: etp" && e.kind == "tracker"));
    assert_eq!(code(c.shield_report_block("nope".into(), "x".into(), None, "r".into())), "invalid_input");

    c.ghost_burn(false);
    assert!(c.shield_events_since(0).is_empty());
    assert_eq!(c.shield_stats().blocked_total, 0);
}

#[test]
fn ghost_burn_can_lock_the_vault() {
    let (_d, c) = core();
    c.create_vault(PW.into()).unwrap();
    c.ghost_burn(true);
    assert!(!c.is_unlocked());
}

#[test]
fn disabled_shield_allows_everything() {
    let (_d, c) = core();
    c.shield_set_enabled(false);
    assert!(!c.shield_check("https://doubleclick.net/ads/x.js".into(), None, "script".into()).blocked);
}

#[test]
fn summaries_work_offline_and_refuse_bad_urls() {
    let html = "<html><head><title>T</title></head><body><p>Kuzgun tarayıcısı cihazda çalışan bir kalkan sunar. \
                    Kalkan izleyicileri engeller ve kullanıcı gizliliğini korur. Hiçbir sunucu kullanılmaz.</p></body></html>";
    let s = summarize_html_text(html.into(), 2);
    assert_eq!(s.title.as_deref(), Some("T"));
    assert!(s.word_count > 10 && s.sentences.len() <= 2);

    let d = tempdir().unwrap();
    persist_filters(d.path(), "||evil.example^$document
", 1).unwrap();
    let c = KuzgunCore::new(d.path().to_string_lossy().into_owned());
    assert_eq!(code(c.summarize_url("http://insecure.example/".into())), "invalid_input");
    assert_eq!(code(c.summarize_url("https://evil.example/".into())), "blocked");
}

#[test]
fn cached_filter_list_is_loaded_at_construction() {
    let d = tempdir().unwrap();
    persist_filters(d.path(), "||fresh-tracker.example^\n", 9).unwrap();
    let c = KuzgunCore::new(d.path().to_string_lossy().into_owned());
    assert_eq!(c.filter_serial.load(Ordering::SeqCst), 9);
    assert!(c.shield_check("https://fresh-tracker.example/p.js".into(), None, "script".into()).blocked);
}

#[test]
fn version_is_exposed() {
    assert_eq!(core_version(), env!("CARGO_PKG_VERSION"));
}
