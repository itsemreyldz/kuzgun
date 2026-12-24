use super::*;

fn data() -> VaultData {
    VaultData::default()
}

#[test]
fn folding_is_turkish_aware() {
    assert_eq!(fold("İSTANBUL IŞIK"), "istanbul isik");
    assert!(matches_query("istanbul ışık", &["İstanbul", "Işık"]));
    assert!(matches_query("CAGRI", &["çağrı"]));
    assert!(matches_query("", &["anything"]));
    assert!(!matches_query("istanbul ankara", &["İstanbul"]));
}

#[test]
fn bookmarking_twice_updates_instead_of_duplicating() {
    let mut d = data();
    let a = add_bookmark(&mut d, "A", "https://a.example/", "", 1).unwrap();
    let b = add_bookmark(&mut d, "A2", "https://a.example/", "İş", 2).unwrap();
    assert_eq!(a, b);
    assert_eq!(d.bookmarks.len(), 1);
    assert_eq!((d.bookmarks[0].title.as_str(), d.bookmarks[0].folder.as_str()), ("A2", "İş"));
    assert_eq!(d.folders, ["İş"], "the folder is created on demand");
    assert!(add_bookmark(&mut d, "x", "javascript:1", "", 3).is_err());
}

#[test]
fn bookmarks_can_be_edited_searched_and_removed() {
    let mut d = data();
    let id = add_bookmark(&mut d, "Borsa", "https://borsa.example/", "Finans", 1).unwrap();
    add_bookmark(&mut d, "Haber", "https://haber.example/", "", 2).unwrap();
    assert_eq!(search_bookmarks(&d, "finans").len(), 1);
    assert_eq!(search_bookmarks(&d, "example").len(), 2);
    update_bookmark(&mut d, &id, "Piyasalar", "https://piyasa.example/", "", 3).unwrap();
    assert_eq!(search_bookmarks(&d, "piyasalar")[0].folder, "");
    assert!(update_bookmark(&mut d, "nope", "x", "https://x.example/", "", 3).is_err());
    assert!(update_bookmark(&mut d, &id, "x", "file:///c", "", 3).is_err());
    remove_bookmark(&mut d, &id, 4);
    assert_eq!(d.bookmarks.len(), 1);
}

#[test]
fn folders_rename_and_delete_without_losing_bookmarks() {
    let mut d = data();
    create_folder(&mut d, "  Araştırma ", 1).unwrap();
    assert_eq!(create_folder(&mut d, "ARAŞTIRMA", 1).unwrap(), "Araştırma", "no case duplicates");
    add_bookmark(&mut d, "A", "https://a.example/", "Araştırma", 1).unwrap();
    create_folder(&mut d, "Arşiv", 1).unwrap();
    assert!(rename_folder(&mut d, "Araştırma", "arşiv", 2).is_err());
    rename_folder(&mut d, "Araştırma", "Okuma", 2).unwrap();
    assert_eq!(d.bookmarks[0].folder, "Okuma");
    remove_folder(&mut d, "Okuma", 3);
    assert_eq!(d.folders, ["Arşiv"]);
    assert_eq!((d.bookmarks.len(), d.bookmarks[0].folder.as_str()), (1, ""));
    for bad in ["", "   ", "a\nb", &"x".repeat(61)] {
        assert!(create_folder(&mut d, bad, 1).is_err(), "{bad:?}");
    }
}

#[test]
fn history_is_deduplicated_newest_first_and_bounded() {
    let mut d = data();
    record_visit(&mut d, "https://a.example/", "A", 100_000).unwrap();
    record_visit(&mut d, "https://b.example/", "B", 200_000).unwrap();
    let again = record_visit(&mut d, "https://a.example/", "", 300_000).unwrap();
    assert_eq!((again.visits, again.title.as_str()), (2, "A"), "empty title keeps the old one");
    assert_eq!(d.history[0].url, "https://a.example/");
    assert_eq!(record_visit(&mut d, "https://a.example/", "A!", 301_000).unwrap().visits, 2, "same visit");
    assert_eq!(d.history.len(), 2);
    for bad in ["about:blank", "file:///x", "javascript:1", ""] {
        assert!(record_visit(&mut d, bad, "x", 1).is_none(), "{bad}");
    }
    remove_history(&mut d, "https://a.example/");
    assert_eq!(d.history.len(), 1);
    for i in 0..(MAX_HISTORY + 5) {
        record_visit(&mut d, &format!("https://h.example/{i}"), "h", i as u64);
    }
    assert_eq!(d.history.len(), MAX_HISTORY);

    d.settings.save_history = false;
    assert!(record_visit(&mut d, "https://off.example/", "x", 1).is_none());
}

#[test]
fn session_keeps_only_web_tabs_and_valid_tags() {
    let mut d = data();
    let tab = |url: &str, tag: Option<&str>| SessionTab {
        space: String::new(),
        container: String::new(),
        tunnel: String::new(),
        group: String::new(),
        url: url.into(),
        title: "t".repeat(500),
        pinned: true,
        tag: tag.map(String::from),
    };
    set_session(&mut d, vec![tab("https://a.example/", Some("work")), tab("", None), tab("https://b.example/", Some("<x>"))]);
    assert_eq!(d.session.len(), 2);
    assert_eq!(d.session[0].tag.as_deref(), Some("work"));
    assert_eq!(d.session[1].tag, None);
    assert_eq!(d.session[0].title.chars().count(), 200);
    set_session(&mut d, (0..400).map(|i| tab(&format!("https://x.example/{i}"), None)).collect());
    assert_eq!(d.session.len(), MAX_SESSION_TABS);
}

#[test]
fn session_remembers_which_work_space_a_tab_was_in() {
    let mut d = data();
    let tab = |space: &str| SessionTab {
        space: space.into(),
        container: String::new(),
        tunnel: String::new(),
        group: String::new(),
        url: "https://a.example/".into(),
        title: "A".into(),
        pinned: false,
        tag: None,
    };
    set_session(&mut d, ["work", "school", "research", "game", "daily", "x"].map(tab).to_vec());
    let kept: Vec<&str> = d.session.iter().map(|t| t.space.as_str()).collect();
    assert_eq!(kept, ["work", "school", "research", "game", "", ""]);
}

#[test]
fn changes_are_timestamped_and_deletions_marked() {
    let mut d = data();
    let id = add_bookmark(&mut d, "A", "https://a.example/", "İş", 10).unwrap();
    assert_eq!(d.bookmarks[0].updated_ms, 10);
    add_bookmark(&mut d, "A", "https://a.example/", "İş", 20).unwrap();
    assert_eq!(d.bookmarks[0].updated_ms, 10, "saving the same thing again is not a change");
    update_bookmark(&mut d, &id, "B", "https://a.example/", "İş", 30).unwrap();
    assert_eq!(d.bookmarks[0].updated_ms, 30);
    remove_folder(&mut d, "İş", 40);
    assert_eq!(d.bookmarks[0].updated_ms, 40, "moving out of a folder is a change");
    remove_bookmark(&mut d, &id, 50);
    remove_bookmark(&mut d, "nope", 51);
    set_site_shield(&mut d, "https://a.example/", false, 60).unwrap();
    set_site_shield(&mut d, "https://a.example/", true, 70).unwrap();
    let marks: Vec<(MarkKind, &str, u64, bool)> = d.sync_marks.iter().map(|m| (m.kind, m.key.as_str(), m.at, m.deleted)).collect();
    assert_eq!(
        marks,
        [
            (MarkKind::Folder, "is", 40, true),
            (MarkKind::Bookmark, id.as_str(), 50, true),
            (MarkKind::ShieldException, "a.example", 70, true),
        ]
    );
}

#[test]
fn only_portable_settings_count_as_a_change_to_sync() {
    let mut d = data();
    let mut s = d.settings.clone();
    s.auto_update = false;
    s.dpi_optimize = true;
    s.extensions_enabled = true;
    apply_settings(&mut d, s.clone(), 10);
    assert_eq!(d.settings_updated_ms, 0, "device-only switches stay on the device");
    s.cookie_banners = false;
    apply_settings(&mut d, s, 20);
    assert_eq!(d.settings_updated_ms, 20);
    let same = d.theme.clone();
    apply_theme(&mut d, same, 30);
    assert_eq!(d.theme_updated_ms, 0);
    apply_theme(&mut d, Theme { accent: "#38BDF8".into(), ..Theme::default() }, 40);
    assert_eq!(d.theme_updated_ms, 40);
}

#[test]
fn site_exceptions_use_the_registrable_domain() {
    let mut d = data();
    assert_eq!(set_site_shield(&mut d, "https://www.shop.com.tr/x", false, 1).unwrap(), "shop.com.tr");
    set_site_shield(&mut d, "https://cdn.shop.com.tr/y", false, 2).unwrap();
    assert_eq!(d.shield_exceptions, ["shop.com.tr"]);
    set_site_shield(&mut d, "https://shop.com.tr/", true, 3).unwrap();
    assert!(d.shield_exceptions.is_empty());
    assert!(set_site_shield(&mut d, "about:blank", false, 4).is_err());
}

#[test]
fn only_what_was_added_to_a_known_page_is_worth_marking() {
    let mut d = VaultData::default();
    let url = "https://a.example/news";
    assert_eq!(remember_page(&mut d, url, vec![1, 2, 3]), None, "first visit");
    assert_eq!(remember_page(&mut d, url, vec![1, 2, 3]), None, "nothing new");
    assert_eq!(remember_page(&mut d, url, vec![4, 1, 2, 3]), Some(vec![1, 2, 3]));
    assert_eq!(remember_page(&mut d, url, vec![7, 8, 9]), None, "a different page altogether");
    for i in 0..MAX_SEEN_PAGES + 3 {
        remember_page(&mut d, &format!("https://{i}.example/"), vec![1]);
    }
    assert_eq!(d.seen.len(), MAX_SEEN_PAGES);
    let newest = d.seen[0].url.clone();
    remove_history(&mut d, &newest);
    assert!(d.seen.iter().all(|p| p.url != newest));
    assert!(d.public_view().seen.is_empty());
}

#[test]
fn a_work_space_has_favourites_of_its_own() {
    let mut d = VaultData::default();
    let pin = |n: usize, space: &str| DockApp { url: format!("https://p{n}.example/"), title: String::new(), space: space.into() };
    set_pins(&mut d, &[pin(1, ""), pin(1, "work"), pin(1, "work"), pin(2, "ghost")]).unwrap();
    assert_eq!(d.pins.iter().map(|p| p.space.as_str()).collect::<Vec<_>>(), ["", "work", ""], "the same page may be in two places; an unknown place is everywhere");
    let many = |space: &str| (0..MAX_PINS).map(|n| pin(n, space)).collect::<Vec<_>>();
    set_pins(&mut d, &[many(""), many("work")].concat()).unwrap();
    assert!(set_pins(&mut d, &[many("work"), vec![pin(99, "work")]].concat()).is_err(), "each place has its own limit");
}
