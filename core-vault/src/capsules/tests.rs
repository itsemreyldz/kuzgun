use super::*;

fn tab(url: &str) -> SessionTab {
    SessionTab { url: url.into(), title: url.into(), ..Default::default() }
}

fn of(urls: &[&str]) -> Version {
    Version { tabs: urls.iter().map(|u| tab(u)).collect(), ..Default::default() }
}

#[test]
fn a_name_keeps_its_earlier_versions_up_to_a_limit() {
    let mut data = VaultData::default();
    let id = save(&mut data, "  Tez  ", of(&["https://a.example/"]), 1).unwrap();
    for i in 2..=8 {
        assert_eq!(save(&mut data, "Tez", of(&["https://a.example/", &format!("https://b.example/{i}")]), i).unwrap(), id);
    }
    let card = &cards(&data)[0];
    assert_eq!((card.name.as_str(), card.versions.len(), card.versions[0]), ("Tez", MAX_VERSIONS, (8, 2)));
    assert_eq!(version(&data, &id, 1).unwrap().tabs[1].url, "https://b.example/7");
    assert!(version(&data, &id, MAX_VERSIONS).is_err() && version(&data, "x", 0).is_err());
    remove(&mut data, &id);
    assert!(data.capsules.is_empty());
}

#[test]
fn order_pins_groups_and_the_layout_come_back() {
    let mut data = VaultData::default();
    let mut v = of(&["https://a.example/", "https://b.example/", "https://c.example/"]);
    v.tabs[0].pinned = true;
    v.tabs[2].group = "Kaynaklar".into();
    v.active = 2;
    v.split = Some(Pair { left: 1, right: 2 });
    let id = save(&mut data, "Düzen", v.clone(), 5).unwrap();
    assert_eq!(version(&data, &id, 0).unwrap(), Version { saved_ms: 5, ..v.clone() });
    // A page that may not be kept takes the layout with it: places would point at other tabs.
    v.tabs.insert(0, tab("file:///C:/gizli.txt"));
    let id = save(&mut data, "Eksik", v, 6).unwrap();
    let kept = version(&data, &id, 0).unwrap();
    assert_eq!((kept.tabs.len(), kept.active, kept.split), (3, 0, None));
}

#[test]
fn refuses_what_is_empty_nameless_or_too_much() {
    let mut data = VaultData::default();
    assert!(save(&mut data, " ", of(&["https://a.example/"]), 1).is_err());
    assert!(save(&mut data, "x", of(&["about:blank"]), 1).is_err());
    let mut pair = of(&["https://a.example/"]);
    pair.split = Some(Pair { left: 0, right: 9 });
    let id = save(&mut data, "tek", pair, 1).unwrap();
    assert_eq!(version(&data, &id, 0).unwrap().split, None);
    for i in 1..MAX_NAMED {
        save(&mut data, &format!("n{i}"), of(&["https://a.example/"]), i as u64).unwrap();
    }
    assert!(save(&mut data, "bir fazla", of(&["https://a.example/"]), 99).is_err());
}

#[test]
fn the_last_sessions_are_kept_once_each_and_go_with_the_history() {
    let mut data = VaultData::default();
    assert!(!keep_last(&mut data, 1), "nothing was open");
    save(&mut data, "Benim", of(&["https://a.example/"]), 1).unwrap();
    for i in 0..15u64 {
        data.session = vec![tab(&format!("https://s.example/{i}"))];
        assert!(keep_last(&mut data, i + 2));
        assert!(!keep_last(&mut data, i + 2), "the same pages are not kept twice");
    }
    let automatic: Vec<_> = data.capsules.iter().filter(|c| c.automatic).collect();
    assert_eq!(automatic.len(), MAX_AUTOMATIC);
    assert_eq!(automatic[0].versions[0].tabs[0].url, "https://s.example/14");
    assert!(data.capsules.iter().any(|c| c.name == "Benim"));
    forget_automatic(&mut data);
    assert_eq!(cards(&data).len(), 1);
    data.settings.save_history = false;
    assert!(!keep_last(&mut data, 99), "no history, no trace of the session");
}
