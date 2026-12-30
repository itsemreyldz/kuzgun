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

const EXE: &str = r"C:\Program Files\KUZGUN\kuzgun-desktop.exe";

/// What Windows writes to its own log, with the names of the fields or (before Windows 11) without them.
fn event(provider: &str, id: u32, data: &[&str]) -> String {
    let data: String = data.iter().enumerate().map(|(i, d)| if i % 2 == 0 { format!("<Data>{d}</Data>") } else { format!("<Data Name='F{i}'>{d}</Data>") }).collect();
    format!("<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='{provider}'/><EventID Qualifiers='0'>{id}</EventID><TimeCreated SystemTime='2026-12-24T17:31:09.1234567Z'/><Computer>AYSE-PC</Computer></System><EventData>{data}</EventData></Event>")
}

#[test]
fn what_windows_noted_about_the_program_is_read_without_folders_or_names() {
    let crash = event("Application Error", 1000, &["kuzgun-desktop.exe", "3.0.3.0", "65f0", "ntdll.dll", "10.0.1", "66a0", "c0000005", "0000000000012345", "0x1a2c", "0x1db", EXE, r"C:\WINDOWS\SYSTEM32\ntdll.dll", "8d1f"]);
    let stop = system_stop(&crash, EXE).unwrap();
    assert_eq!((stop.when.as_str(), stop.how.as_str()), ("2026-12-24T17:31:09", "crashed 0xc0000005 in ntdll.dll"));
    // Drive letters and folders are written in either case.
    assert!(system_stop(&crash, &EXE.to_uppercase()).is_some());

    let hang = event("Application Hang", 1002, &["kuzgun-desktop.exe", "3.0.3.0", "1a2c", "01db", "4294967295", EXE, "8d1f"]);
    assert_eq!(system_stop(&hang, EXE).unwrap().how, "stopped answering and was closed");
}

#[test]
fn what_windows_noted_about_another_program_is_left_alone() {
    let other = event("Application Error", 1000, &["bank.exe", "1", "1", "bank.dll", "1", "1", "c0000005", "1", "1", "1", r"C:\bank\bank.exe", r"C:\bank\bank.dll"]);
    assert!(system_stop(&other, EXE).is_none());
    // Another copy of KUZGUN, in a folder of its own, answers for itself.
    let copy = event("Application Error", 1000, &["kuzgun-desktop.exe", "1", "1", "ntdll.dll", "1", "1", "c0000005", "1", "1", "1", r"D:\Taşınabilir\kuzgun-desktop.exe", "x"]);
    assert!(system_stop(&copy, EXE).is_none());
    assert!(system_stop(&event("Application Error", 1005, &["kuzgun-desktop.exe", EXE]), EXE).is_none());
    for broken in ["", "<Event>", "<EventID>1000</EventID><Data>", "<TimeCreated SystemTime='"] {
        assert!(system_stop(broken, EXE).is_none(), "{broken}");
    }
    // A module or a code that is not one is not repeated.
    let odd = event("Application Error", 1000, &["kuzgun-desktop.exe", "1", "1", r"C:\Users\ayse\kötü ad.dll", "1", "1", "ayse", "1", "1", "1", EXE]);
    assert_eq!(system_stop(&odd, EXE).unwrap().how, "crashed");
}

#[test]
fn what_the_user_wrote_is_numbered_and_cleaned_like_the_rest() {
    let said = steps("Yeni sekme aç\n\nhttps://bank.example/hesap?no=1 adresine git\nben@posta.example yaz\n\"gizli not\" görünür\n123456789 gir");
    assert!(said.contains("1. Yeni sekme aç\n2. <address> adresine git\n3. <e-mail> yaz\n4. <text> görünür\n5. <number> gir\n"), "{said}");
    assert_eq!(steps("  \n\n"), "");
    assert_eq!(steps(&"adım\n".repeat(50)).lines().filter(|l| l.contains("adım")).count(), MAX_STEPS);
}
