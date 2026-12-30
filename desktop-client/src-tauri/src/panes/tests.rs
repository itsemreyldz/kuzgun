use super::*;

const TOKEN: &str = "0123456789abcdef0123456789abcdef";

fn url(s: &str) -> Url {
    Url::parse(s).unwrap()
}

fn rect(x: f64) -> PaneRect {
    PaneRect { x, y: 100.0, w: 600.0, h: 400.0 }
}

fn spec(id: &str, u: &str, r: Option<PaneRect>) -> PaneSpec {
    PaneSpec { id: id.into(), url: u.into(), private: false, container: String::new(), tunnel: String::new(), space: None, rect: r, kept: 0, heard: false }
}

fn entry(u: &str, shown: bool, r: Option<PaneRect>) -> PaneEntry {
    PaneEntry { url: u.into(), committed: u.into(), blocked: None, private: false, container: String::new(), tunnel: String::new(), shown, rect: r, kept: 0, turn: 0 }
}

// ── validation ──

#[test]
fn failed_native_steps_are_replanned_and_a_clean_retry_is_idempotent() {
    let id = "a".to_string();
    for op in [
        Op::Navigate { id: id.clone(), url: "https://next.example/".into() },
        Op::Place { id: id.clone(), rect: rect(8.0) },
        Op::Hide { id: id.clone() },
        Op::Show { id: id.clone() },
        Op::Close { id: id.clone() },
    ] {
        let shown = !matches!(op, Op::Show { .. });
        let entries = Mutex::new(HashMap::from([(id.clone(), entry("https://old.example/", shown, Some(rect(0.0))))]));
        let mut target = entries.lock().clone();
        commit(&mut target, &op);
        let specs: Vec<_> = target.iter().map(|(k, e)| spec(k, &e.url, if e.shown { e.rect } else { None })).collect();
        assert!(apply_plan(&entries, std::slice::from_ref(&op), |_| Err("refused".into())).is_err());
        let retry = plan(&entries.lock(), &specs, FALLBACK);
        assert!(retry.contains(&op), "{op:?} must be retried");
        apply_plan(&entries, &retry, |_| Ok(())).unwrap();
        assert!(plan(&entries.lock(), &specs, FALLBACK).is_empty());
    }
}

#[test]
fn failed_close_prevents_replacement_but_other_closes_continue() {
    let original = entry("https://old.example/", true, Some(rect(0.0)));
    let entries = Mutex::new(HashMap::from([("a".into(), original.clone()), ("b".into(), original.clone())]));
    let mut replacement = spec("a", "https://new.example/", Some(rect(0.0)));
    replacement.private = true;
    let ops = plan(&entries.lock(), &[replacement], FALLBACK);
    let result = apply_plan(&entries, &ops, |op| match op {
        Op::Close { id } if id == "a" => Err("busy".into()),
        Op::Close { .. } => Ok(()),
        _ => panic!("must not create a replacement after failed close"),
    });
    assert!(result.is_err());
    assert_eq!(*entries.lock(), HashMap::from([("a".into(), original)]));
}

#[test]
fn navigation_failure_preserves_a_newer_document_callback() {
    let entries = Mutex::new(HashMap::from([("a".into(), entry("https://old.example/", true, None))]));
    let op = Op::Navigate { id: "a".into(), url: "https://next.example/".into() };
    let _ = apply_plan(&entries, &[op], |_| {
        let mut map = entries.lock();
        assert_eq!(map["a"].url, "https://next.example/");
        map.get_mut("a").unwrap().keep_document("https://kept.example/".into(), 2);
        Err("late response".into())
    });
    assert_eq!(entries.lock()["a"].url, "https://kept.example/");
}

#[test]
fn partially_created_pane_is_closed_before_retry() {
    let entries = Mutex::new(HashMap::new());
    let specs = [spec("a", "https://new.example/", Some(rect(0.0)))];
    let ops = plan(&entries.lock(), &specs, FALLBACK);
    let mut cleanup = false;
    let _ = apply_plan(&entries, &ops, |op| {
        cleanup |= matches!(op, Op::Close { .. });
        Err("failed".into())
    });
    assert!(cleanup);
    let retry = plan(&entries.lock(), &specs, FALLBACK);
    assert!(matches!(retry.as_slice(), [Op::Close { .. }, Op::Create { .. }]));
}

#[test]
fn validate_normalises_and_rejects() {
    let mut odd = spec("c", "https://c.example/", None);
    odd.container = "..".into();
    assert!(validate(vec![odd], false).is_err());
    let ok = validate(vec![spec("t1", "https://example.com", Some(rect(0.0))), spec("t2", "", None)], false).unwrap();
    assert_eq!(ok[0].url, "https://example.com/");
    assert_eq!(ok[1].url, "");

    for bad in ["javascript:alert(1)", "file:///C:/x", "tauri://localhost/", "data:text/html,x", "https://tauri.localhost/", "http://ipc.localhost/"] {
        assert!(validate(vec![spec("t", bad, None)], false).is_err(), "{bad}");
    }
    assert!(validate(vec![spec("a b", "https://x.com", None)], false).is_err());
    assert!(validate(vec![spec("a", "https://x.com", None), spec("a", "", None)], false).is_err());
    assert!(validate(vec![spec("a", "https://x.com", Some(PaneRect { x: 0.0, y: 0.0, w: f64::NAN, h: 5.0 }))], false).is_err());
    assert!(validate(vec![spec("a", "https://x.com", Some(PaneRect { x: 0.0, y: 0.0, w: 0.0, h: 5.0 }))], false).is_err());
    let many: Vec<_> = (0..40).map(|i| spec(&format!("t{i}"), "", None)).collect();
    assert!(validate(many, false).is_err());
}

#[test]
fn dev_server_is_app_origin_only_in_debug() {
    assert!(validate(vec![spec("a", "http://localhost:5173/", None)], true).is_err());
    assert!(validate(vec![spec("a", "http://localhost:5173/", None)], false).is_ok());
    // other local dev servers are ordinary websites
    assert!(validate(vec![spec("a", "http://localhost:3000/", None)], true).is_ok());
}

// ── navigation gate ──

#[test]
fn gate_allows_sites_and_blocks_everything_else() {
    let shield = Shield::new_empty();
    shield.hot_reload("||bad.example^$document").unwrap();
    let d = |s: &str, dev| decide_navigation(&url(s), TOKEN, dev, &shield);
    assert_eq!(d("https://www.youtube.com/watch?v=x", false), NavDecision::Allow);
    assert_eq!(d("about:blank", false), NavDecision::Allow);
    assert_eq!(d("about:config", false), NavDecision::Block);
    assert_eq!(d("https://bad.example/x", false), NavDecision::Block);
    assert_eq!(d("https://tauri.localhost/index.html", false), NavDecision::Block);
    assert_eq!(d("http://localhost:5173/", true), NavDecision::Block);
    assert_eq!(d("file:///C:/Windows/win.ini", false), NavDecision::Block);
    assert_eq!(d("tauri://localhost/", false), NavDecision::Block);
    assert_eq!(d("data:text/html,<script>1</script>", false), NavDecision::Block);
    assert_eq!(d("javascript:alert(1)", false), NavDecision::Block);
    assert_eq!(d("ms-settings:", false), NavDecision::Block);
}

#[test]
fn page_commands_need_the_secret_token() {
    let shield = Shield::new_empty();
    let d = |s: &str| decide_navigation(&url(s), TOKEN, false, &shield);
    assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/key?k=ghost")), NavDecision::Command(PaneCommand::Key(Shortcut::Ghost)));
    assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/key?k=palette")), NavDecision::Command(PaneCommand::Key(Shortcut::Palette)));
    assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/key?k=rm-rf")), NavDecision::Block);
    assert_eq!(
        d(&format!("kuzgun-cmd://{TOKEN}/ring?x=12.5&y=40")),
        NavDecision::Command(PaneCommand::Ring { x: 12.5, y: 40.0 })
    );
    // wrong token, missing token, unknown command, malformed numbers: all refused (and never navigated)
    assert_eq!(d("kuzgun-cmd://deadbeef/key?k=ghost"), NavDecision::Block);
    assert_eq!(d("kuzgun-cmd:///key?k=ghost"), NavDecision::Block);
    assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/format-disk")), NavDecision::Block);
    assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/behind")), NavDecision::Command(PaneCommand::Behind));
    assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/film?u=https%3A%2F%2Fa.example%2F")), NavDecision::Command(PaneCommand::Film("https://a.example/".into())));
    assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/film?u=file%3A%2F%2F%2Fc")), NavDecision::Block);
    assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/home?")), NavDecision::Command(PaneCommand::PlayerHome));
    assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/ring?x=NaN&y=1")), NavDecision::Block);
    assert_eq!(d(&format!("kuzgun-cmd://{TOKEN}/ring?x=1")), NavDecision::Block);
}

#[test]
fn popups_need_a_gesture_and_obey_the_shield() {
    let shield = Shield::new_empty();
    shield.hot_reload("||ads.example^").unwrap();
    let top = "https://site.example/";
    let d = |u: &str, user| popup_decision(u, top, user, false, &shield);
    assert_eq!(d("https://other.example/x", true), Popup::OpenTab("https://other.example/x".into()));
    assert_eq!(d("https://other.example/x", false), Popup::Unsolicited);
    assert_eq!(d("https://ads.example/pop", true), Popup::Refused);
    for bad in ["about:blank", "javascript:1", "file:///c", "https://tauri.localhost/", "nope"] {
        assert_eq!(d(bad, true), Popup::Refused, "{bad}");
    }
    shield.set_exceptions(["site.example".to_string()]);
    assert!(matches!(d("https://other.example/x", false), Popup::OpenTab(_)), "user switched the shield off");
}

#[test]
fn page_script_names_every_shortcut_the_shell_accepts() {
    let script = pane_script(TOKEN, &ToolsConfig::default());
    for name in ["new_tab", "new_private_tab", "close_tab", "next_tab", "prev_tab", "focus_address", "reload", "bookmark", "bookmarks", "history", "downloads", "palette", "ghost", "force_dark", "read_area", "qr_code", "reading"] {
        assert!(Shortcut::parse(name).is_some() && script.contains(&format!("'{name}'")), "{name}");
    }
    assert!(script.contains("isTrusted"), "pages must not synthesise shortcuts");
}

#[test]
fn fingerprint_batches_are_bounded() {
    let shield = Shield::new_empty();
    let many: Vec<(String, String)> = (0..80).map(|i| (format!("api{i}{}", "x".repeat(200)), "h".repeat(400))).collect();
    let json = serde_json::to_string(&many).unwrap();
    let mut u = url(&format!("kuzgun-cmd://{TOKEN}/fp"));
    u.query_pairs_mut().append_pair("d", &json);
    match decide_navigation(&u, TOKEN, false, &shield) {
        NavDecision::Command(PaneCommand::Fingerprint(list)) => {
            assert_eq!(list.len(), MAX_FP_BATCH);
            assert!(list.iter().all(|(a, h)| a.chars().count() <= 64 && h.chars().count() <= 512));
        }
        other => panic!("unexpected {other:?}"),
    }
    let junk = url(&format!("kuzgun-cmd://{TOKEN}/fp?d=not-json"));
    assert_eq!(decide_navigation(&junk, TOKEN, false, &shield), NavDecision::Block);
}

// ── planning ──

#[test]
fn first_sync_creates_visible_and_hidden_panes() {
    let specs = [spec("a", "https://a.example/", Some(rect(0.0))), spec("b", "https://b.example/", None), spec("c", "", None)];
    let ops = plan(&HashMap::new(), &specs, rect(7.0));
    assert_eq!(
        ops,
        vec![
            Op::Create { id: "a".into(), url: "https://a.example/".into(), private: false, container: String::new(), tunnel: String::new(), rect: rect(0.0), show: true },
            // hidden tabs are created at the last known content rect, then hidden
            Op::Create { id: "b".into(), url: "https://b.example/".into(), private: false, container: String::new(), tunnel: String::new(), rect: rect(7.0), show: false },
        ]
    );
}

#[test]
fn tab_switch_hides_one_and_shows_the_other() {
    let mut live = HashMap::new();
    live.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
    live.insert("b".to_string(), entry("https://b.example/", false, Some(rect(0.0))));
    let specs = [spec("a", "https://a.example/", None), spec("b", "https://b.example/", Some(rect(0.0)))];
    assert_eq!(plan(&live, &specs, FALLBACK), vec![Op::Hide { id: "a".into() }, Op::Show { id: "b".into() }]);
}

#[test]
fn overlay_open_hides_everything_and_closing_it_restores() {
    let mut live = HashMap::new();
    live.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
    let hidden = [spec("a", "https://a.example/", None)];
    assert_eq!(plan(&live, &hidden, FALLBACK), vec![Op::Hide { id: "a".into() }]);
    commit(&mut live, &Op::Hide { id: "a".into() });
    assert!(plan(&live, &hidden, FALLBACK).is_empty(), "idempotent");
    let back = [spec("a", "https://a.example/", Some(rect(0.0)))];
    assert_eq!(plan(&live, &back, FALLBACK), vec![Op::Show { id: "a".into() }]);
}

#[test]
fn resize_moves_the_pane_without_reloading() {
    let mut live = HashMap::new();
    live.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
    let specs = [spec("a", "https://a.example/", Some(rect(300.0)))];
    assert_eq!(plan(&live, &specs, FALLBACK), vec![Op::Place { id: "a".into(), rect: rect(300.0) }]);
}

#[test]
fn address_bar_navigation_navigates_but_in_page_links_do_not_echo() {
    let mut live = HashMap::new();
    live.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
    let go = [spec("a", "https://other.example/", Some(rect(0.0)))];
    assert_eq!(plan(&live, &go, FALLBACK), vec![Op::Navigate { id: "a".into(), url: "https://other.example/".into() }]);

    // the page followed a link; the UI echoes the new location back: nothing to do
    live.get_mut("a").unwrap().url = "https://a.example/next".into();
    let echo = [spec("a", "https://a.example/next", Some(rect(0.0)))];
    assert!(plan(&live, &echo, FALLBACK).is_empty());
}

#[test]
fn a_navigation_that_became_a_download_does_not_reload_the_page() {
    // The engine announced "/file", then turned it into a download.
    let mut live = HashMap::new();
    live.insert("a".to_string(), entry("https://a.example/file", true, Some(rect(0.0))));
    live.get_mut("a").unwrap().keep_document("https://a.example/".into(), 7);
    let ui = [spec("a", "https://a.example/", Some(rect(0.0)))];
    assert!(plan(&live, &ui, FALLBACK).is_empty());
}

#[test]
fn a_late_echo_of_a_download_address_does_not_start_it_again() {
    let mut live = HashMap::new();
    live.insert("a".to_string(), entry("https://a.example/file", true, Some(rect(0.0))));
    live.get_mut("a").unwrap().keep_document("https://a.example/".into(), 7);
    // Sent before the interface had heard that the address became a download,
    // also when the address was a redirect on the way there.
    for stale in ["https://a.example/file", "https://a.example/link"] {
        assert!(plan(&live, &[spec("a", stale, Some(rect(0.0)))], FALLBACK).is_empty(), "{stale}");
    }
    // Asked for again on purpose, after hearing of it.
    let again = PaneSpec { kept: 7, ..spec("a", "https://a.example/file", Some(rect(0.0))) };
    assert_eq!(plan(&live, &[again], FALLBACK), vec![Op::Navigate { id: "a".into(), url: "https://a.example/file".into() }]);
}

#[test]
fn an_address_the_page_only_passed_through_is_not_opened_again() {
    // Over "/donus?kod=1", which the interface has just heard of, the page has already come to "/hesap".
    let live = HashMap::from([("a".to_string(), entry("https://a.example/hesap", true, Some(rect(0.0))))]);
    let echo = PaneSpec { heard: true, ..spec("a", "https://a.example/donus?kod=1", Some(rect(0.0))) };
    assert!(plan(&live, &[echo], FALLBACK).is_empty());
    let wish = spec("a", "https://a.example/donus?kod=1", Some(rect(0.0)));
    assert_eq!(plan(&live, &[wish], FALLBACK).len(), 1, "typed by the user it is opened");
}

#[test]
fn a_blocked_url_is_not_retried_until_the_user_asks_for_something_else() {
    let mut live = HashMap::new();
    let mut e = entry("https://a.example/", true, Some(rect(0.0)));
    e.blocked = Some("https://bad.example/".into());
    live.insert("a".to_string(), e);
    let stale = [spec("a", "https://bad.example/", Some(rect(0.0)))];
    assert!(plan(&live, &stale, FALLBACK).is_empty());
    let other = [spec("a", "https://good.example/", Some(rect(0.0)))];
    assert_eq!(plan(&live, &other, FALLBACK).len(), 1);
}

#[test]
fn closed_tabs_and_start_pages_close_their_webview_first() {
    let mut live = HashMap::new();
    live.insert("gone".to_string(), entry("https://g.example/", true, Some(rect(0.0))));
    live.insert("home".to_string(), entry("https://h.example/", true, Some(rect(0.0))));
    let specs = [spec("home", "", Some(rect(0.0))), spec("new", "https://n.example/", Some(rect(0.0)))];
    let ops = plan(&live, &specs, FALLBACK);
    assert!(matches!(ops[0], Op::Close { .. }) && matches!(ops[1], Op::Close { .. }));
    assert!(matches!(ops[2], Op::Create { .. }));
    assert_eq!(ops.len(), 3);
}

#[test]
fn switching_a_tab_between_private_and_normal_recreates_it() {
    let mut live = HashMap::new();
    live.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
    let mut s = spec("a", "https://a.example/", Some(rect(0.0)));
    s.private = true;
    let ops = plan(&live, &[s], FALLBACK);
    assert!(matches!(ops[0], Op::Close { .. }));
    assert!(matches!(&ops[1], Op::Create { private: true, .. }));
}

#[test]
fn history_actions_map_to_fixed_scripts() {
    assert_eq!(history_script("back"), Some("history.back()"));
    assert_eq!(history_script("forward"), Some("history.forward()"));
    assert_eq!(history_script("reload"), Some("location.reload()"));
    assert_eq!(history_script("alert(1)"), None);
    assert_eq!(history_script(""), None);
}

#[test]
fn commit_tracks_state() {
    let mut m = HashMap::new();
    let create = Op::Create { id: "a".into(), url: "https://a.example/".into(), private: true, container: String::new(), tunnel: String::new(), rect: rect(0.0), show: false };
    commit(&mut m, &create);
    assert!(m["a"].private && !m["a"].shown && m["a"].committed.is_empty());
    commit(&mut m, &Op::Show { id: "a".into() });
    commit(&mut m, &Op::Place { id: "a".into(), rect: rect(5.0) });
    assert!(m["a"].shown && m["a"].rect == Some(rect(5.0)));
    commit(&mut m, &Op::Close { id: "a".into() });
    assert!(m.is_empty());
}

#[test]
fn pane_script_embeds_the_token_and_guards_against_page_tampering() {
    let s = pane_script(TOKEN, &ToolsConfig::default());
    assert!(s.contains(TOKEN) && !s.contains("__TOKEN__"));
    assert!(s.contains("Document.prototype.createElement") && s.contains("__KUZGUN_FP__"));
}

#[test]
fn events_serialise_with_a_kind_tag() {
    let j = serde_json::to_string(&PaneEvent::Blocked { id: "a".into(), url: "u".into(), current: "c".into() }).unwrap();
    assert_eq!(j, r#"{"kind":"blocked","id":"a","url":"u","current":"c"}"#);
    assert_eq!(serde_json::to_string(&PaneEvent::Ghost).unwrap(), r#"{"kind":"ghost"}"#);
    let key = PaneEvent::Shortcut { id: "a".into(), action: Shortcut::NextTab };
    assert_eq!(serde_json::to_string(&key).unwrap(), r#"{"kind":"shortcut","id":"a","action":"next_tab"}"#);
    let open = PaneEvent::OpenTab { id: "a".into(), url: "u".into(), behind: true, window: None };
    assert_eq!(serde_json::to_string(&open).unwrap(), r#"{"kind":"open_tab","id":"a","url":"u","behind":true}"#);
    // One press speaks for one window of its own page.
    middle_pressed("a");
    assert!(!take_middle("b"));
    assert!(take_middle("a"));
    assert!(!take_middle("a"));
    let failed = PaneEvent::LoadError { id: "a".into(), url: "u".into(), code: "dns".into(), form: false };
    assert_eq!(serde_json::to_string(&failed).unwrap(), r#"{"kind":"load_error","id":"a","url":"u","code":"dns","form":false}"#);
    let full = PaneEvent::Fullscreen { id: "a".into(), on: true };
    assert_eq!(serde_json::to_string(&full).unwrap(), r#"{"kind":"fullscreen","id":"a","on":true}"#);
    let gone = PaneEvent::Crashed { id: "a".into(), frozen: false, gone: false, form: false };
    assert_eq!(serde_json::to_string(&gone).unwrap(), r#"{"kind":"crashed","id":"a","frozen":false,"gone":false,"form":false}"#);
}

#[test]
fn a_page_whose_tunnel_changes_is_made_anew() {
    let mut have = HashMap::new();
    have.insert("a".to_string(), entry("https://a.example/", true, Some(rect(0.0))));
    let mut through = spec("a", "https://a.example/", Some(rect(0.0)));
    through.tunnel = "t1".into();
    let ops = plan(&have, &[through.clone()], rect(0.0));
    assert!(matches!(&ops[..], [Op::Close { .. }, Op::Create { tunnel, .. }] if tunnel == "t1"), "{ops:?}");
    through.tunnel = "../x".into();
    assert!(validate(vec![through], false).is_err());
}

#[test]
fn a_tab_may_be_made_louder_than_the_page_but_only_up_to_three_times() {
    assert_eq!(volume_script(300), "window.__kzVolume && window.__kzVolume(3)");
    assert_eq!(volume_script(150), "window.__kzVolume && window.__kzVolume(1.5)");
    assert_eq!(volume_script(0), "window.__kzVolume && window.__kzVolume(0)");
    // Nothing a caller passes can go past 3.
    assert_eq!(volume_script(u16::MAX), "window.__kzVolume && window.__kzVolume(3)");
    let panes = Panes::default();
    assert!(panes.set_audio("tab1", AudioLevel { muted: false, volume: 300 }).is_ok());
    assert!(panes.set_audio("tab1", AudioLevel { muted: false, volume: 301 }).is_err());
}

#[test]
#[ignore = "local planning benchmark"]
fn measure_sync_planning() {
    use std::{hint::black_box, time::Instant};
    for count in [1, 24] {
        let address = format!("https://example.test/{}", "a".repeat(512));
        let specs: Vec<_> = (0..count).map(|n| spec(&format!("t{n}"), &address, None)).collect();
        let entries = Mutex::new(specs.iter().map(|s| (s.id.clone(), entry(&address, false, None))).collect::<HashMap<_, _>>());
        for (name, wanted) in [("unchanged", specs.as_slice()), ("close", &[][..])] {
            let mut times = [0; 5];
            for elapsed in &mut times {
                let start = Instant::now();
                for _ in 0..1000 {
                    let snapshot = entries.lock();
                    black_box(plan(&snapshot, black_box(wanted), rect(0.0)));
                }
                *elapsed = start.elapsed().as_micros();
            }
            times.sort_unstable();
            println!("{name} {count} panes: {} us per 1000", times[2]);
        }
    }
}

#[cfg(windows)]
#[test]
fn continuity_only_for_the_last_ordinary_controller() {
    let mut entries = HashMap::new();
    let close = [Op::Close { id: "a".into() }];
    let ordinary = entry("https://example.test/", true, None);
    for (private, container, tunnel) in [(true, "", ""), (false, "work", ""), (false, "", "route")] {
        entries.insert("a".into(), PaneEntry {
            private, container: container.into(), tunnel: tunnel.into(), ..ordinary.clone()
        });
        assert!(!session::closes_last_normal(&entries, &close, false));
    }
    entries.insert("a".into(), ordinary.clone());
    assert!(!session::closes_last_normal(&entries, &close, true));
    assert!(!session::closes_last_normal(&entries, &[], false));
    assert!(session::closes_last_normal(&entries, &close, false));
    entries.insert("b".into(), ordinary);
    assert!(!session::closes_last_normal(&entries, &close, false));
}

#[test]
fn direct_dns_respects_native_pane_privacy() {
    let panes = Panes::default();
    assert!(!panes.allows_direct_dns(""));
    assert!(panes.allows_direct_dns("new"));
    let mut page = entry("https://example.org", true, None);
    page.private = true;
    panes.entries.lock().insert("private".into(), page);
    let mut routed = entry("https://example.org", true, None);
    routed.tunnel = "route".into();
    panes.entries.lock().insert("routed".into(), routed);
    assert!(!panes.allows_direct_dns("private"));
    assert!(!panes.allows_direct_dns("routed"));
}

#[test]
fn a_navigation_that_brought_no_page_is_told_from_one_that_did() {
    let mut e = entry("https://a.example/new", true, None);
    assert!(e.strayed_from("https://a.example/old"));
    assert!(!e.strayed_from("https://a.example/new") && !e.strayed_from("about:blank"));
    // The interface already wants to go somewhere else, or a warning about the address is shown.
    e.url = "https://b.example/".into();
    assert!(!e.strayed_from("https://a.example/old"));
    e.url = e.committed.clone();
    e.blocked = Some("https://c.example/".into());
    assert!(!e.strayed_from("https://a.example/old"));
}
