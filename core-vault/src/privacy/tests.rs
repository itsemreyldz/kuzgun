use super::*;
use crate::migrator::VaultData;

#[test]
fn a_choice_covers_the_host_and_what_is_below_it_only() {
    assert_eq!(site_key("https://www.Shop.com.pl./a?b").as_deref(), Some("shop.com.pl"));
    assert_eq!(site_key("http://127.0.0.1:8080/").as_deref(), Some("127.0.0.1"));
    assert_eq!(site_key("file:///c/x.html"), None);
    let mut data = VaultData::default();
    set_shred(&mut data, "https://www.shop.com.pl/", true).unwrap();
    set_shred(&mut data, "https://shop.com.pl/", true).unwrap();
    assert_eq!(data.shred_sites, ["shop.com.pl"], "once");
    let of = |url| shreds(&data.shred_sites, url);
    assert_eq!(of("https://m.shop.com.pl/x").as_deref(), Some("shop.com.pl"));
    assert_eq!(of("https://other.com.pl/"), None);
    assert_eq!(of("https://notshop.com.pl/"), None);

    // Cookies the site set or can read: its own, below it, and the parent's.
    for domain in ["shop.com.pl", ".shop.com.pl", "www.shop.com.pl", ".img.shop.com.pl"] {
        assert!(cookie_belongs(domain, "shop.com.pl"), "{domain}");
    }
    assert!(cookie_belongs(".example.org", "shop.example.org"), "a parent cookie reaches this site");
    for domain in ["other.com.pl", "notshop.com.pl", "shop.com.pl.evil.net"] {
        assert!(!cookie_belongs(domain, "shop.com.pl"), "{domain}");
    }
    set_shred(&mut data, "https://m.shop.com.pl/", false).unwrap();
    assert!(data.shred_sites.is_empty(), "switching off on a page lifts what covered it");
    assert!(set_shred(&mut data, "about:blank", true).is_err());
}

#[test]
fn only_a_chosen_site_that_was_left_behind_is_wiped() {
    let urls = |l: &[&str]| l.iter().map(|u| u.to_string()).collect::<Vec<_>>();
    let chosen = urls(&["shop.example", "bank.example"]);
    let closed = urls(&["https://m.shop.example/cart", "https://news.test/"]);
    assert_eq!(to_wipe(&chosen, &closed, &[]), ["shop.example"]);
    assert!(to_wipe(&chosen, &closed, &urls(&["https://shop.example/"])).is_empty(), "still open elsewhere");
    assert!(to_wipe(&chosen, &urls(&["https://news.test/"]), &[]).is_empty());

    let seen = ["https://login.shop.example/a", "http://shop.example:8080/", "https://other.test/", "https://login.shop.example/b"];
    let origins = origins_of("shop.example", seen);
    for o in ["https://shop.example", "http://shop.example", "https://www.shop.example", "https://login.shop.example", "http://shop.example:8080"] {
        assert!(origins.iter().any(|x| x == o), "{o} in {origins:?}");
    }
    assert_eq!(origins.len(), 6, "each once, nobody else: {origins:?}");
    // "www.127.0.0.1" is no address at all, and the engine refuses it.
    assert_eq!(origins_of("127.0.0.1", ["http://127.0.0.1:5000/a"]), ["https://127.0.0.1", "http://127.0.0.1", "http://127.0.0.1:5000"]);
    assert_eq!(origins_of("[::1]", []), ["https://[::1]", "http://[::1]"]);
}

#[test]
fn a_blocked_host_counts_only_on_the_site_it_was_blocked_on() {
    let mut data = VaultData::default();
    let page = "https://www.news.example/story";
    set_blocked(&mut data, page, "CDN.metrics.test", true).unwrap();
    let check = |p, r| blocked(&data.blocked_hosts, p, r);
    assert!(check(page, "https://cdn.metrics.test/p.js"));
    assert!(check("https://news.example/", "https://a.cdn.metrics.test/p.js"));
    assert!(!check("https://other.example/", "https://cdn.metrics.test/p.js"));
    assert!(!check(page, "https://metrics.test/p.js"), "only what was chosen and below");

    for own in ["news.example", "www.news.example", "example"] {
        assert!(set_blocked(&mut data, page, own, true).is_err(), "{own}: the page itself stays reachable");
    }
    for bad in ["", "a b", "https://x.test/", "x.test/path", "..", "-"] {
        assert!(set_blocked(&mut data, page, bad, true).is_err(), "{bad:?}");
    }
    set_blocked(&mut data, page, "cdn.metrics.test", false).unwrap();
    assert!(data.blocked_hosts.is_empty());
}

#[test]
fn the_shield_refuses_what_the_user_blocked_even_when_it_is_off_for_the_site() {
    use crate::shield::{Request, ResourceType, Shield};
    let mut data = VaultData::default();
    set_blocked(&mut data, "https://news.example/", "cdn.metrics.test", true).unwrap();
    let shield = Shield::new_empty();
    shield.set_blocked_hosts(data.blocked_hosts.clone());
    shield.set_exceptions(["news.example".to_string()]);
    shield.set_enabled(false);
    let check = |source| shield.check(&Request { url: "https://cdn.metrics.test/a.js", source_url: source, resource_type: ResourceType::Script }).is_blocked();
    assert!(check(Some("https://news.example/story")));
    assert!(!check(Some("https://other.example/")));
    assert!(!check(None), "an address typed by the user is never refused");
    shield.set_blocked_hosts(Vec::new());
    assert!(!check(Some("https://news.example/story")));
}

#[test]
fn the_hosts_a_page_calls_are_counted_until_it_is_left() {
    let mut seen = Traffic::default();
    for (url, stopped) in [("https://a.test/1", false), ("https://b.test/x", true), ("https://A.test/2", false), ("data:text/plain,x", false)] {
        seen.note("https://news.example/", url, stopped);
    }
    let rows = |t: &Traffic| t.rows().iter().map(|r| (r.host.clone(), r.count, r.stopped)).collect::<Vec<_>>();
    assert_eq!(rows(&seen), [("a.test".into(), 2, 0), ("b.test".into(), 1, 1)], "busiest first");
    assert_eq!(seen.page(), "https://news.example/");
    seen.note("https://news.example/other", "https://c.test/", false);
    assert_eq!(rows(&seen), [("c.test".into(), 1, 0)], "another page starts over");
    for i in 0..400 {
        seen.note("https://news.example/other", &format!("https://h{i}.test/"), false);
    }
    assert_eq!(seen.rows().len(), MAX_HOSTS);
}

#[test]
fn an_alias_is_the_users_own_address_with_a_tag() {
    assert_eq!(alias("deniz@posta.example", "shop.com.pl", "k7q2").as_deref(), Some("deniz+shop-k7q2@posta.example"));
    assert_eq!(alias("deniz+eski@posta.example", "a-b.example", "x1").as_deref(), Some("deniz+ab-x1@posta.example"));
    let long = alias(&format!("{}@posta.example", "a".repeat(60)), "averyveryverylongname.example", "k7q2").unwrap();
    assert!(long.split('@').next().unwrap().len() <= 64, "{long}");
    let tags = [random_tag().unwrap(), random_tag().unwrap()];
    assert!(tags.iter().all(|t| t.len() == 6 && t.chars().all(|c| c.is_ascii_lowercase() || ('2'..='9').contains(&c))), "{tags:?}");
    assert_ne!(tags[0], tags[1]);
    for bad in ["", "deniz", "@posta.example", "deniz@posta", "de niz@posta.example", "a@b@c.example"] {
        assert_eq!(alias(bad, "shop.example", "x"), None, "{bad:?}");
    }
    let mut data = VaultData::default();
    set_alias_address(&mut data, "  deniz@posta.example ").unwrap();
    assert_eq!(data.alias_address, "deniz@posta.example");
    assert!(set_alias_address(&mut data, "yanlış").is_err());
    set_alias_address(&mut data, "").unwrap();
    assert!(data.alias_address.is_empty());
}

fn key(id: &str, rp: &str, count: u32) -> Passkey {
    let mut key = Passkey::default();
    (key.credential_id, key.rp_id, key.private_key) = (id.into(), rp.into(), "gizli".into());
    (key.user_name, key.sign_count) = ("deniz".into(), count);
    key
}

#[test]
fn passkeys_are_offered_to_their_own_site_and_never_leave_with_the_view() {
    let mut data = VaultData::default();
    assert_eq!(keep_passkeys(&mut data, vec![key("a", "site.example", 1), key("b", "other.example", 1)], 100), 2);
    assert_eq!(keep_passkeys(&mut data, vec![key("a", "site.example", 5)], 200), 0, "the same key again");
    assert_eq!((data.passkeys.len(), data.passkeys[0].sign_count, data.passkeys[0].created_ms, data.passkeys[0].used_ms), (2, 5, 100, 200));
    let ids = |url| passkeys_for(&data.passkeys, url).iter().map(|k| k.credential_id.as_str()).collect::<Vec<_>>();
    assert_eq!(ids("https://login.site.example/"), ["a"]);
    assert_eq!(ids("https://site.example.evil.test/"), Vec::<&str>::new());
    assert!(!format!("{:?}", data.passkeys).contains("gizli"), "not even in a debug print");
    assert!(data.public_view().passkeys.is_empty());
    let round: VaultData = serde_json::from_slice(&data.to_bytes().unwrap()).unwrap();
    assert_eq!(round.passkeys.len(), 2);

    keep_passkeys(&mut data, (0..MAX_PASSKEYS + 5).map(|i| key(&format!("n{i}"), "x.example", 1)).collect(), 300);
    assert_eq!(data.passkeys.len(), MAX_PASSKEYS);
}

#[test]
fn a_passkey_goes_to_the_engine_and_back_unchanged() {
    let engine = serde_json::json!({
        "credentialId": "aWQ=", "isResidentCredential": true, "rpId": "site.example", "privateKey": "a2V5",
        "userHandle": "aGFuZGxl", "signCount": 3, "userName": "deniz", "userDisplayName": "Deniz",
        "backupEligibility": true, "backupState": false
    });
    let key = Passkey::from_engine(&engine).unwrap();
    assert_eq!(key.to_engine(), engine);
    for missing in ["credentialId", "rpId", "privateKey"] {
        let mut broken = engine.clone();
        broken.as_object_mut().unwrap().remove(missing);
        assert!(Passkey::from_engine(&broken).is_none(), "{missing}");
    }
    // A resident key may have no names; an empty handle is left out again.
    let bare = serde_json::json!({ "credentialId": "aQ==", "isResidentCredential": false, "rpId": "x.test", "privateKey": "aw==", "signCount": 0 });
    assert_eq!(Passkey::from_engine(&bare).unwrap().to_engine().get("userHandle"), None);
}

#[test]
fn passkeys_are_for_secure_pages_of_a_named_site() {
    for good in ["https://login.site.example/a", "http://localhost:8080/", "http://app.localhost/"] {
        assert!(secure_for_passkeys(good), "{good}");
    }
    for bad in ["http://site.example/", "https://10.0.0.1/", "http://127.0.0.1/", "https://[::1]/", "file:///a", "about:blank"] {
        assert!(!secure_for_passkeys(bad), "{bad}");
    }
    assert!(fits("https://login.site.example/", "site.example"));
    assert!(!fits("https://site.example/", "login.site.example"), "not the other way round");
    assert!(!fits("https://evil.test/", "site.example"));

    let mut data = VaultData::default();
    keep_passkeys(&mut data, vec![key("a", "site.example", 1), key("b", "other.example", 1)], 100);
    let metas = list_passkeys(&data);
    assert_eq!(metas.iter().map(|m| (m.rp_id.as_str(), m.user_name.as_str())).collect::<Vec<_>>(), [("other.example", "deniz"), ("site.example", "deniz")]);
    assert!(!serde_json::to_string(&metas).unwrap().contains("gizli"));
    assert!(remove_passkey(&mut data, "a"));
    assert!(!remove_passkey(&mut data, "a"));
    assert_eq!(data.passkeys.len(), 1);
}
