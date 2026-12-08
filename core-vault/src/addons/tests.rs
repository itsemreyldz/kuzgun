use super::*;

#[test]
fn only_known_add_ons_switch_and_off_ones_are_refused() {
    let mut data = VaultData::default();
    assert!(require(&data, "cite").is_err(), "everything starts off");
    set_on(&mut data, "cite", true).unwrap();
    set_on(&mut data, "cite", true).unwrap();
    assert_eq!(data.addons.on, ["cite"]);
    assert!(require(&data, "cite").is_ok());
    set_on(&mut data, "cite", false).unwrap();
    assert!(require(&data, "cite").is_err());
    assert!(set_on(&mut data, "nope", true).is_err());
}

#[test]
fn read_marks_keep_the_latest_and_forget_the_oldest() {
    let mut data = VaultData::default();
    mark_read(&mut data, (0..1600).map(|n| format!("https://a.example/{n}")).collect());
    mark_read(&mut data, vec!["https://a.example/100".into(), "javascript:x".into()]);
    assert_eq!(data.addons.read.len(), 1500);
    assert_eq!(data.addons.read.last().unwrap(), "https://a.example/100");
    assert_eq!(data.addons.read.first().unwrap(), "https://a.example/101");
}

#[test]
fn the_bibliography_keeps_one_entry_for_an_address() {
    let mut data = VaultData::default();
    let source = Source { url: "https://a.example".into(), title: " Bir ".into(), authors: vec!["".into(), "Ada Er".into()], ..Source::default() };
    save_source(&mut data, source.clone()).unwrap();
    save_source(&mut data, Source { title: "İki".into(), ..source.clone() }).unwrap();
    assert_eq!((data.addons.sources.len(), data.addons.sources[0].title.as_str()), (1, "İki"));
    assert_eq!(data.addons.sources[0].authors, ["Ada Er"]);
    assert!(save_source(&mut data, Source { title: " ".into(), ..source }).is_err());
    remove_source(&mut data, "https://a.example");
    assert!(data.addons.sources.is_empty());
}

#[test]
fn cards_are_not_added_twice() {
    let mut data = VaultData::default();
    let card = Flashcard { front: "Soru".into(), back: "Yanıt".into(), url: String::new() };
    let empty = Flashcard { front: " ".into(), ..card.clone() };
    assert_eq!(add_cards(&mut data, vec![card.clone(), card.clone(), empty]).unwrap(), 1);
    remove_card(&mut data, "Soru", "Yanıt");
    assert!(data.addons.cards.is_empty());
}

#[test]
fn a_script_exists_only_for_page_add_ons() {
    for id in ["prices", "design", "cite", "traps", "cards"] {
        assert!(page_script(id).is_some(), "{id}");
    }
    assert!(page_script("nope").is_none());
}

fn seen(data: &mut VaultData, day: u32, price: f64, claimed: f64) -> Verdict {
    judge(&observe(data, "https://a.example/urun#x", "Kulaklık", "TRY", price, claimed, day).unwrap())
}

#[test]
fn says_nothing_before_it_has_watched_long_enough() {
    let mut data = VaultData::default();
    assert_eq!(seen(&mut data, 100, 900.0, 1500.0), Verdict::Learning { days: 0 });
    assert_eq!(seen(&mut data, 106, 900.0, 1500.0), Verdict::Learning { days: 6 });
}

#[test]
fn tells_an_invented_old_price_from_a_real_discount() {
    let mut data = VaultData::default();
    seen(&mut data, 100, 1000.0, 0.0);
    assert_eq!(seen(&mut data, 110, 900.0, 1500.0), Verdict::Inflated { highest: 1000.0, days: 10 });
    assert_eq!(seen(&mut data, 111, 950.0, 1000.0), Verdict::NotLowest { lowest: 900.0 });
    assert_eq!(seen(&mut data, 112, 850.0, 1000.0), Verdict::Real);
    assert_eq!(seen(&mut data, 113, 1000.0, 0.0), Verdict::NoClaim);
    assert_eq!(data.addons.prices.len(), 1);
}

#[test]
fn a_day_keeps_its_lowest_price_and_a_new_currency_starts_over() {
    let mut data = VaultData::default();
    seen(&mut data, 100, 100.0, 0.0);
    seen(&mut data, 100, 120.0, 0.0);
    seen(&mut data, 99, 5.0, 0.0);
    assert_eq!(data.addons.prices[0].seen, [Observation { day: 100, price: 100.0, claimed: 0.0 }]);
    let other = observe(&mut data, "https://a.example/urun", "Kulaklık", "EUR", 3.0, 0.0, 101).unwrap();
    assert_eq!(other.seen.len(), 1);
    assert!(observe(&mut data, "https://a.example/y", "x", "TRY", f64::NAN, 0.0, 1).is_none());
    forget(&mut data, "https://a.example/urun#baska");
    assert!(data.addons.prices.is_empty());
}

#[test]
fn a_listed_site_closes_its_subdomains_and_nothing_that_only_looks_like_it() {
    let mut data = VaultData::default();
    set_blocked(&mut data, &["https://www.YouTube.com/watch?v=1".into(), "youtube.com".into(), "yok".into(), " x.com ".into()]);
    assert_eq!(data.addons.blocked, ["youtube.com", "x.com"]);
    let list = &data.addons.blocked;
    for url in ["https://youtube.com/", "https://m.youtube.com/a", "http://www.youtube.com./", "https://X.com"] {
        assert!(blocks(list, url), "{url}");
    }
    for url in ["https://notyoutube.com/", "https://youtube.com.tr/", "https://a.example/?u=youtube.com", "kuzgun://settings", "nonsense"] {
        assert!(!blocks(list, url), "{url}");
    }
}
