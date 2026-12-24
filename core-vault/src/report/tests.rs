use super::*;

#[test]
fn nothing_that_names_a_person_or_a_place_survives() {
    for (raw, clean) in [
        ("failed to load https://banka.example/hesap?no=1 now", "failed to load <address> now"),
        ("kuzgun://settings yok", "<address> yok"),
        ("cannot open C:\\Users\\ayse\\Belgeler\\maas.pdf", "cannot open <path>"),
        ("cannot open /home/ayse/.ssh/id", "cannot open <path>"),
        ("mail ayse.yilmaz@posta.example bounced", "mail <e-mail> bounced"),
        ("no field \"Anneannemin adı\" here", "no field <text> here"),
        ("value 'gizli şey' rejected", "value <text> rejected"),
        ("card 4111111111111111 and 10.0.0.12", "card <number> and <address>"),
        ("site banka.example.com refused", "site <address> refused"),
        ("router 1.1.1.1 gave up", "router <address> gave up"),
        // A path may hold spaces: nothing after its start can be trusted.
        ("cannot open C:\\Users\\Ayse Yilmaz", "cannot open <path>"),
    ] {
        assert_eq!(scrub(raw), clean, "{raw}");
    }
}

#[test]
fn ordinary_error_text_stays_readable() {
    let text = "TypeError: Cannot read properties of undefined (reading map)";
    assert_eq!(scrub(text), text);
    assert_eq!(scrub("s.tabs.filter is not a function"), "s.tabs.filter is not a function");
    assert_eq!(scrub("can't read tab.id here"), "can't read tab.id here");
    assert!(scrub(&"x".repeat(5000)).chars().count() <= MAX_LINE);
}

#[test]
fn the_report_holds_what_was_given_and_scrubs_it() {
    let facts = [("Version", "2.0.0"), ("Tabs", "3")];
    let faults = [Fault { place: "drawer".into(), kind: "TypeError".into(), message: "at https://a.example/x".into() }];
    let text = compose(&facts, &faults, Some("src\\panes.rs:12"));
    assert!(text.contains("Version: 2.0.0") && text.contains("Tabs: 3"));
    assert!(text.contains("drawer · TypeError · at <address>"));
    assert!(text.contains("src\\panes.rs:12") && !text.contains("a.example"));
    let none = compose(&facts, &[], None);
    assert!(none.contains("no errors") && !none.contains("Unexpected stops"));
    assert!(text.contains("panes.rs:12 (no date"), "a line of an older version is not taken for a new one");
}

#[test]
fn a_stop_is_noted_with_its_time_and_version_and_only_the_last_ones_are_kept() {
    let first = note("2026-12-24 20:31", "3.0.1", "engine", "crashed 0xc0000005");
    assert_eq!(first, "2026-12-24 20:31 | 3.0.1 | engine | crashed 0xc0000005");
    assert_eq!(note("t", "v", "a|b\nc", &"x".repeat(200)).lines().count(), 1);
    // The same thing again in the same minute is one note.
    assert_eq!(with_note(&with_note("", &first), &first), format!("{first}\n"));
    let mut kept = String::from("src/panes.rs:12");
    for i in 0..20 {
        kept = with_note(&kept, &note(&format!("20:{i:02}"), "3.0.1", "page", "crashed"));
    }
    assert_eq!(kept.lines().count(), MAX_NOTES);
    assert!(kept.contains("20:19") && !kept.contains("panes.rs"));
    assert!(!compose(&[], &[], Some(&kept)).contains("no date"));
}

#[test]
fn a_source_location_loses_the_folders_of_the_build_machine() {
    let long = "C:\\Users\\ayse\\.cargo\\registry\\src\\index.crates.io-1\\tokio-1.0.0\\src\\io.rs";
    assert_eq!(short_location(long, 7), "tokio-1.0.0/src/io.rs:7");
    assert_eq!(short_location("src/panes.rs", 3), "src/panes.rs:3");
}
