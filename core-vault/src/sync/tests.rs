use super::*;
use crate::library::{add_bookmark, apply_settings, create_folder, remove_bookmark, remove_folder, set_site_shield, update_bookmark};
use crate::migrator::{Theme, VaultData};
use crate::passwords::{self, CredentialInput};
use std::net::{TcpListener, TcpStream};

fn login(title: &str, url: &str, user: &str, pass: &str) -> CredentialInput {
    CredentialInput { title: title.into(), url: url.into(), username: user.into(), password: pass.into(), ..Default::default() }
}

#[test]
fn open_pages_travel_and_only_the_new_ones_are_offered() {
    let page = |url: &str| crate::migrator::SessionTab { url: url.into(), title: "t".into(), pinned: false, tag: None, space: String::new(), container: String::new(), tunnel: String::new() };
    let mut here = VaultData { session: vec![page("https://ortak.example/")], ..Default::default() };
    let there = VaultData { session: vec![page("https://ortak.example/"), page("https://yeni.example/"), page("chrome://x")], ..Default::default() };
    let report = push(&there, &mut here);
    assert_eq!(report.tabs.iter().map(|t| t.url.as_str()).collect::<Vec<_>>(), ["https://yeni.example/"]);
    assert_eq!(here.session.len(), 1, "the interface opens them; the merge does not");
    assert!(snapshot(&there, 5, 1_000).tabs.is_empty(), "a changes-only package carries no pages");
}

#[test]
fn the_hybrid_sizes_are_the_ones_on_the_wire() {
    let kem = DecapsulationKey768::from_seed([7u8; 64].into());
    let public = kem.encapsulation_key().to_bytes();
    assert_eq!(public.len(), KEM_KEY_BYTES);
    let (ciphertext, secret) = kem.encapsulation_key().encapsulate();
    assert_eq!(ciphertext.len(), KEM_CT_BYTES);
    assert_eq!(kem.decapsulate_slice(&ciphertext).unwrap(), secret);
}

/// Send everything `from` has into `to`.
fn push(from: &VaultData, to: &mut VaultData) -> SyncReport {
    merge(to, snapshot(from, 0, 1_000), 1_000)
}

fn titles(d: &VaultData) -> Vec<String> {
    let mut t: Vec<String> = d.bookmarks.iter().map(|b| b.title.clone()).collect();
    t.sort();
    t
}

#[test]
fn two_vaults_exchange_what_the_other_is_missing() {
    let (mut a, mut b) = (VaultData::default(), VaultData::default());
    add_bookmark(&mut a, "A", "https://a.example/", "İş", 10).unwrap();
    passwords::add(&mut a, login("Posta", "https://mail.example/", "ada", "p1"), 11).unwrap();
    add_bookmark(&mut b, "B", "https://b.example/", "", 12).unwrap();
    set_site_shield(&mut b, "https://b.example/", false, 13).unwrap();

    let report = push(&a, &mut b);
    assert_eq!((report.bookmarks_added, report.passwords_added), (1, 1));
    push(&b, &mut a);
    for d in [&a, &b] {
        assert_eq!(titles(d), ["A", "B"]);
        assert_eq!(d.folders, ["İş"]);
        assert_eq!(d.passwords[0].password, "p1");
        assert_eq!(d.shield_exceptions, ["b.example"]);
    }
    assert!(!push(&a, &mut b).changed(), "a second round changes nothing");
}

#[test]
fn the_newer_edit_wins_on_both_sides() {
    let (mut a, mut b) = (VaultData::default(), VaultData::default());
    let id = add_bookmark(&mut a, "Eski", "https://a.example/", "", 10).unwrap();
    let pw = passwords::add(&mut a, login("P", "https://a.example/", "ada", "old"), 10).unwrap();
    push(&a, &mut b);
    update_bookmark(&mut a, &id, "A tarafı", "https://a.example/", "", 20).unwrap();
    update_bookmark(&mut b, &id, "B tarafı", "https://a.example/", "", 30).unwrap();
    passwords::update(&mut a, &pw, login("P", "https://a.example/", "ada", "newest"), 40).unwrap();
    passwords::update(&mut b, &pw, login("P", "https://a.example/", "ada", "middle"), 25).unwrap();
    push(&a, &mut b);
    push(&b, &mut a);
    for d in [&a, &b] {
        assert_eq!(titles(d), ["B tarafı"]);
        assert_eq!(d.passwords.len(), 1);
        assert_eq!(d.passwords[0].password, "newest");
    }
}

#[test]
fn the_same_page_saved_on_both_devices_stays_one_bookmark() {
    let (mut a, mut b) = (VaultData::default(), VaultData::default());
    add_bookmark(&mut a, "Haber", "https://news.example/", "", 10).unwrap();
    add_bookmark(&mut b, "Haberler", "https://news.example/", "", 20).unwrap();
    push(&a, &mut b);
    push(&b, &mut a);
    assert_eq!(a.bookmarks, b.bookmarks);
    assert_eq!(titles(&a), ["Haberler"]);
}

#[test]
fn identical_logins_are_not_duplicated_but_different_ones_are_kept() {
    let (mut a, mut b) = (VaultData::default(), VaultData::default());
    passwords::add(&mut a, login("X", "https://x.example/", "ada", "same"), 10).unwrap();
    passwords::add(&mut b, login("X", "https://x.example/", "ada", "same"), 20).unwrap();
    passwords::add(&mut b, login("X", "https://x.example/", "ada", "other"), 20).unwrap();
    push(&a, &mut b);
    push(&b, &mut a);
    assert_eq!((a.passwords.len(), b.passwords.len()), (2, 2), "no password is ever thrown away silently");
}

#[test]
fn deletions_travel_and_later_changes_survive_them() {
    let (mut a, mut b) = (VaultData::default(), VaultData::default());
    let gone = add_bookmark(&mut a, "Gone", "https://gone.example/", "Eski", 10).unwrap();
    let kept = add_bookmark(&mut a, "Kept", "https://kept.example/", "", 10).unwrap();
    let pw = passwords::add(&mut a, login("P", "", "u", "p"), 10).unwrap();
    set_site_shield(&mut a, "https://a.example/", false, 10).unwrap();
    push(&a, &mut b);

    remove_bookmark(&mut a, &gone, 20);
    remove_bookmark(&mut a, &kept, 20);
    remove_folder(&mut a, "Eski", 20);
    passwords::remove(&mut a, &pw, 20);
    set_site_shield(&mut a, "https://a.example/", true, 20).unwrap();
    update_bookmark(&mut b, &kept, "Kept again", "https://kept.example/", "", 30).unwrap();

    let report = push(&a, &mut b);
    assert_eq!((report.bookmarks_removed, report.passwords_removed), (1, 1));
    push(&b, &mut a);
    for d in [&a, &b] {
        assert_eq!(titles(d), ["Kept again"]);
        assert!(d.passwords.is_empty() && d.folders.is_empty() && d.shield_exceptions.is_empty());
    }
    // A folder made again after the deletion is a new folder, not a ghost.
    create_folder(&mut b, "Eski", 40).unwrap();
    push(&b, &mut a);
    assert_eq!(a.folders, ["Eski"]);
}

#[test]
fn settings_and_theme_follow_the_newer_change_but_device_switches_stay() {
    let (mut a, mut b) = (VaultData::default(), VaultData::default());
    let mut s = a.settings.clone();
    (s.cookie_banners, s.auto_update, s.dpi_optimize, s.extensions_enabled) = (false, false, true, true);
    apply_settings(&mut a, s, 50);
    crate::library::apply_theme(&mut a, Theme { accent: "#38BDF8".into(), ..Theme::default() }, 50);
    let report = push(&a, &mut b);
    assert!(report.settings_changed && report.theme_changed);
    assert!(!b.settings.cookie_banners);
    assert!(b.settings.auto_update && !b.settings.dpi_optimize && !b.settings.extensions_enabled);
    assert_eq!(b.theme.accent, "#38BDF8");
    assert!(!push(&VaultData::default(), &mut b).settings_changed, "factory settings never win");
    assert!(!b.settings.cookie_banners);
}

#[test]
fn history_session_and_identity_are_not_sent() {
    let mut a = VaultData::default();
    crate::library::record_visit(&mut a, "https://secret-history.example/", "HIST", 5);
    a.hardware_seed = 424242;
    let json = serde_json::to_string(&snapshot(&a, 0, 10)).unwrap();
    assert!(!json.contains("secret-history") && !json.contains("424242"), "{json}");
}

#[test]
fn a_changes_only_snapshot_carries_just_the_recent_part() {
    let mut a = VaultData::default();
    add_bookmark(&mut a, "Old", "https://old.example/", "", 10).unwrap();
    let gone = add_bookmark(&mut a, "Del", "https://del.example/", "", 10).unwrap();
    let mut b = VaultData::default();
    push(&a, &mut b);
    add_bookmark(&mut a, "New", "https://new.example/", "Yeni", 30).unwrap();
    remove_bookmark(&mut a, &gone, 35);
    let delta = snapshot(&a, 20, 40);
    assert_eq!(delta.bookmarks.len(), 1);
    assert!(delta.settings.is_none() && delta.theme.is_none());
    merge(&mut b, delta, 40);
    assert_eq!(titles(&b), ["New", "Old"]);
    assert_eq!(b.folders, ["Yeni"]);
}

#[test]
fn hostile_input_is_filtered_and_future_times_are_clamped() {
    let mut bad = snapshot(&VaultData::default(), 0, 1);
    bad.bookmarks.push(crate::migrator::Bookmark {
        id: "x".into(),
        title: "js".into(),
        url: "javascript:alert(1)".into(),
        created_ms: 1,
        folder: String::new(),
        updated_ms: u64::MAX,
        note: String::new(),
        cover: String::new(),
    });
    bad.bookmarks.push(crate::migrator::Bookmark {
        id: "y".into(),
        title: "ok".into(),
        url: "https://ok.example/".into(),
        created_ms: 1,
        folder: "a\nb".into(),
        updated_ms: u64::MAX,
        note: String::new(),
        cover: String::new(),
    });
    bad.shield_exceptions = vec!["not a domain".into(), "https://x/".into(), "fine.example".into()];
    bad.theme = Some(Theme { accent: "red;}".into(), ..Theme::default() });
    bad.theme_updated_ms = 5;
    let mut d = VaultData::default();
    merge(&mut d, bad, 1_000);
    assert_eq!(titles(&d), ["ok"]);
    assert_eq!((d.bookmarks[0].updated_ms, d.bookmarks[0].folder.as_str()), (1_000, ""));
    assert_eq!(d.shield_exceptions, ["fine.example"]);
    assert_eq!(d.theme, Theme::default());
}

#[test]
fn codes_are_long_random_and_forgiving_to_type() {
    let a = new_code().unwrap();
    assert_eq!(a.len(), 23);
    assert_ne!(*a, *new_code().unwrap());
    assert_eq!(*normalize_code(&a.to_lowercase().replace('-', " ")).unwrap(), *normalize_code(&a).unwrap());
    assert_eq!(*normalize_code("oooo0-iiii1-llll1-00000").unwrap(), "00000111111111100000");
    for bad in ["", "ABCDE", "UUUUU-UUUUU-UUUUU-UUUUU", &"A".repeat(21)] {
        assert!(normalize_code(bad).is_err(), "{bad}");
    }
}

#[test]
fn packages_open_only_with_their_code() {
    let mut a = VaultData::default();
    passwords::add(&mut a, login("T", "", "u", "HUNTER-PASS"), 1).unwrap();
    let code = new_code().unwrap();
    let bytes = write_package(&snapshot(&a, 0, 2), &code).unwrap();
    assert!(!String::from_utf8_lossy(&bytes).contains("HUNTER"));
    assert_eq!(read_package(&bytes, &code.to_lowercase()).unwrap().passwords.len(), 1);
    assert!(matches!(read_package(&bytes, &new_code().unwrap()), Err(Error::Decrypt)));
    assert!(matches!(read_package(b"PK\x03\x04 not ours", &code), Err(Error::Corrupted(_))));
    let mut flipped = bytes.clone();
    let middle = flipped.len() / 2;
    flipped[middle] ^= 1;
    assert!(read_package(&flipped, &code).is_err());
}

#[test]
fn pairing_links_only_point_at_the_local_network() {
    let code = new_code().unwrap();
    let link = pairing_link("192.168.1.20:5123".parse().unwrap(), &code);
    let (addr, parsed) = parse_target(&link, "").unwrap();
    assert_eq!((addr.to_string().as_str(), parsed.len()), ("192.168.1.20:5123", 20));
    assert!(parse_target(" 10.0.0.2:80 ", &code).is_ok());
    for ok in ["127.0.0.1:1", "172.31.0.9:2", "169.254.3.3:3", "100.101.1.1:4", "[::1]:5", "[fe80::1]:6", "[fd00::2]:7"] {
        assert!(parse_target(ok, &code).is_ok(), "{ok}");
    }
    for bad in ["8.8.8.8:53", "172.32.0.1:2", "100.128.0.1:4", "[2001:db8::1]:5", "example.org:80", "192.168.1.1", ""] {
        assert!(parse_target(bad, &code).is_err(), "{bad}");
    }
    assert!(parse_target("192.168.1.2:9", "").is_err(), "an address alone is not enough");
}

/// Run a real exchange over loopback; returns both vaults and both results.
fn exchange(
    mut host: VaultData,
    client: &mut VaultData,
    host_code: &str,
    client_code: &str,
) -> (VaultData, Result<SyncReport>, Result<SyncReport>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let code = host_code.to_string();
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let result = serve(&mut stream, &code, |incoming| {
            let report = merge(&mut host, incoming, 1_000);
            Ok((snapshot(&host, 0, 1_000), report))
        });
        (host, result)
    });
    let mut stream = TcpStream::connect(addr).unwrap();
    let mine = request(&mut stream, client_code, &snapshot(client, 0, 1_000)).map(|theirs| merge(client, theirs, 1_000));
    drop(stream);
    let (host, theirs) = server.join().unwrap();
    (host, theirs, mine)
}

#[test]
fn a_network_session_leaves_both_sides_equal() {
    let (mut host, mut client) = (VaultData::default(), VaultData::default());
    add_bookmark(&mut host, "H", "https://h.example/", "", 10).unwrap();
    add_bookmark(&mut client, "C", "https://c.example/", "", 10).unwrap();
    let code = new_code().unwrap();
    let (host, theirs, mine) = exchange(host, &mut client, &code, &code);
    assert_eq!(theirs.unwrap().bookmarks_added, 1);
    assert_eq!(mine.unwrap().bookmarks_added, 1);
    assert_eq!(titles(&host), titles(&client));
}

#[test]
fn a_wrong_code_gets_nothing_from_either_side() {
    let mut host = VaultData::default();
    passwords::add(&mut host, login("T", "", "u", "p"), 1).unwrap();
    let mut client = VaultData::default();
    add_bookmark(&mut client, "C", "https://c.example/", "", 10).unwrap();
    let (host, theirs, mine) = exchange(host, &mut client, &new_code().unwrap(), &new_code().unwrap());
    assert!(matches!(theirs, Err(Error::Decrypt)));
    assert!(mine.is_err());
    assert!(host.bookmarks.is_empty() && client.passwords.is_empty());
}

#[test]
fn strangers_cannot_make_the_host_allocate_or_answer_with_data() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        serve(&mut stream, &new_code().unwrap(), |_| panic!("never reached"))
    });
    let mut stream = TcpStream::connect(addr).unwrap();
    use std::io::{Read, Write};
    // A well-formed hello from someone without the code, then a huge message.
    let kem = DecapsulationKey768::from_seed([9u8; 64].into());
    stream.write_all(WIRE_MAGIC).unwrap();
    stream.write_all(&[7u8; 64]).unwrap();
    stream.write_all(&kem.encapsulation_key().to_bytes()).unwrap();
    let mut reply = [0u8; 64 + KEM_CT_BYTES];
    stream.read_exact(&mut reply).unwrap();
    stream.write_all(&u32::MAX.to_be_bytes()).unwrap();
    assert!(matches!(server.join().unwrap(), Err(Error::Corrupted(_))));
}
