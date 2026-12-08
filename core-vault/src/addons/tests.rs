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

#[test]
fn only_five_characters_of_a_password_hash_are_sent() {
    // SHA-1("password") is 5BAA6 1E4C9B93F3F0682250B6CF8331B7EE68FD8.
    let (prefix, suffix) = range_of("password");
    assert_eq!((prefix.as_str(), suffix.as_str()), ("5BAA6", "1E4C9B93F3F0682250B6CF8331B7EE68FD8"));
    let answer = "0000000000000000000000000000000000A:0\r\n1e4c9b93f3f0682250b6cf8331b7ee68fd8:52256179\r\n";
    assert_eq!(count_in(answer, &suffix), 52_256_179);
    assert_eq!(count_in(answer, "FFFF"), 0);
}

#[test]
fn holdings_are_checked_and_valued_in_lira() {
    let mut data = VaultData::default();
    let held = |asset, symbol: &str, amount, cost| Holding { asset, symbol: symbol.into(), amount, cost };
    set_holdings(&mut data, vec![held(Asset::Fx, "usd", 100.0, 3000.0), held(Asset::Crypto, "BTC", 0.5, 0.0), held(Asset::Gold, "gram", 2.0, 0.0), held(Asset::Stock, "thyao.is", 1.0, 0.0)]).unwrap();
    let symbols: Vec<&str> = data.addons.holdings.iter().map(|h| h.symbol.as_str()).collect();
    assert_eq!(symbols, ["USD", "bitcoin", "XAU", "THYAO.IS"]);
    for bad in [held(Asset::Fx, "dolar", 1.0, 0.0), held(Asset::Stock, "a/../b", 1.0, 0.0), held(Asset::Crypto, "x&y", 1.0, 0.0), held(Asset::Fx, "EUR", -1.0, 0.0), held(Asset::Fx, "EUR", f64::NAN, 0.0)] {
        assert!(set_holdings(&mut data, vec![bad.clone()]).is_err(), "{bad:?}");
    }
    let quotes = [Quote { asset: Asset::Fx, symbol: "USD".into(), lira: 40.0, change: None }, Quote { asset: Asset::Gold, symbol: "XAU".into(), lira: 5000.0, change: None }];
    assert_eq!(totals(&data.addons.holdings, &quotes), (14_000.0, 3000.0, 4000.0));
}

#[test]
fn reads_the_public_price_answers() {
    let rates = crate::rates::Rates { date: String::new(), lira_per: [("TRY".to_string(), 1.0), ("USD".to_string(), 40.0), ("GBP".to_string(), 50.0)].into() };
    assert_eq!(parse_coin(r#"{"bitcoin":{"try":2400000,"try_24h_change":-0.5}}"#, "bitcoin"), Some((2_400_000.0, Some(-0.5))));
    assert_eq!(parse_coin("{}", "bitcoin"), None);
    assert_eq!(parse_gold(r#"{"price":3110.34768}"#, &rates).map(f64::round), Some(4000.0));
    let stock = |currency: &str| format!(r#"{{"chart":{{"result":[{{"meta":{{"currency":"{currency}","regularMarketPrice":200,"chartPreviousClose":160}}}}]}}}}"#);
    assert_eq!(parse_stock(&stock("TRY"), &rates), Some((200.0, Some(25.0))));
    assert_eq!(parse_stock(&stock("GBp"), &rates).map(|(lira, _)| lira), Some(100.0));
    assert_eq!(parse_stock(&stock("XXX"), &rates), None);
}

#[test]
fn a_proxy_address_cannot_smuggle_engine_switches() {
    for (given, kept) in [("socks5://127.0.0.1:9050", "socks5://127.0.0.1:9050"), (" SOCKS5://Tor.Local:9150/ ", "socks5://tor.local:9150"), ("http://10.0.0.2:8080", "http://10.0.0.2:8080"), ("https://[::1]:443", "https://[::1]:443")] {
        assert_eq!(proxy_address(given).as_deref(), Some(kept), "{given}");
    }
    for bad in ["127.0.0.1:9050", "ftp://a:1", "socks4://a:1", "http://user:pass@a:1", "http://a:1/path", "http://a:0", "http://a:70000", "http://a", "http://a b:1", "http://a:1 --remote-debugging-port=1", "http://a\":1", "http://-a:1", "direct://", "http://[zz]:1"] {
        assert_eq!(proxy_address(bad), None, "{bad}");
    }
}

#[test]
fn a_lost_tunnel_never_becomes_a_direct_connection() {
    let mut data = VaultData::default();
    let tor = Tunnel { id: "t1".into(), name: " Tor ".into(), address: "socks5://127.0.0.1:9050".into() };
    set_tunnels(&mut data, vec![tor.clone()]).unwrap();
    assert!(set_tunnels(&mut data, vec![tor.clone(), tor.clone()]).is_err());
    assert!(set_tunnels(&mut data, vec![Tunnel { id: "../x".into(), ..tor.clone() }]).is_err());
    assert_eq!(data.addons.tunnels[0].name, "Tor");
    assert_eq!(tunnel_address(&data, "t1"), None, "the add-on is off");
    set_on(&mut data, "tunnel", true).unwrap();
    assert_eq!(tunnel_address(&data, "t1").as_deref(), Some("socks5://127.0.0.1:9050"));

    assert!(set_space_tunnel(&mut data, "work", "nope").is_err());
    assert!(set_space_tunnel(&mut data, "attic", "t1").is_err());
    set_space_tunnel(&mut data, "work", "t1").unwrap();
    set_tunnels(&mut data, vec![]).unwrap();
    // The assignment stays, and stands for "do not load".
    assert_eq!(data.addons.space_tunnels.get("work").map(String::as_str), Some("t1"));
    assert_eq!(tunnel_address(&data, "t1"), None);
    set_space_tunnel(&mut data, "work", "").unwrap();
    assert!(data.addons.space_tunnels.is_empty());
}
