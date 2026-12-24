use super::*;

fn shield(list: &str) -> Shield {
    let s = Shield::new_empty();
    s.hot_reload(list).unwrap();
    s
}

fn req<'a>(url: &'a str, src: Option<&'a str>, t: ResourceType) -> Request<'a> {
    Request { url, source_url: src, resource_type: t }
}

fn blocked(s: &Shield, url: &str) -> bool {
    s.check(&req(url, Some("https://news.example.org/"), ResourceType::Script)).is_blocked()
}

#[test]
fn domain_rule_blocks_subdomains_not_lookalikes() {
    let s = shield("||doubleclick.net^");
    assert!(blocked(&s, "https://doubleclick.net/x.js"));
    assert!(blocked(&s, "https://ad.doubleclick.net/x.js"));
    assert!(blocked(&s, "https://ad.doubleclick.net:8443/x.js"));
    assert!(!blocked(&s, "https://notdoubleclick.net/x.js"));
    assert!(!blocked(&s, "https://doubleclick.net.evil.com/x.js"));
    assert!(!blocked(&s, "https://evil.com/doubleclick.net/x.js"));
}

#[test]
fn userinfo_tricks_do_not_confuse_host_detection() {
    let s = shield("||google-analytics.com^");
    assert!(!blocked(&s, "https://google-analytics.com@evil.com/"));
    assert!(blocked(&s, "https://evil.com@google-analytics.com/collect"));
}

#[test]
fn path_rule_respects_separator() {
    let s = shield("||facebook.com/tr^");
    assert!(blocked(&s, "https://www.facebook.com/tr?id=1&ev=PageView"));
    assert!(blocked(&s, "https://facebook.com/tr/"));
    assert!(blocked(&s, "https://facebook.com/tr"));
    assert!(!blocked(&s, "https://facebook.com/trending"));
    assert!(!blocked(&s, "https://facebook.com/groups"));
}

#[test]
fn exceptions_beat_blocks_but_important_beats_exceptions() {
    let s = shield("||ads.example.com^\n@@||ads.example.com^");
    assert!(!blocked(&s, "https://ads.example.com/a.js"));
    let s = shield("||ads.example.com^$important\n@@||ads.example.com^");
    assert!(blocked(&s, "https://ads.example.com/a.js"));
    let s = shield("||example.com^\n@@||safe.example.com^");
    assert!(blocked(&s, "https://example.com/a.js"));
    assert!(!blocked(&s, "https://safe.example.com/a.js"));
}

#[test]
fn third_party_option_uses_registrable_domain() {
    let s = shield("||cdn.example.com^$third-party");
    let t = ResourceType::Script;
    assert!(!s.check(&req("https://cdn.example.com/x.js", Some("https://www.example.com/"), t)).is_blocked());
    assert!(s.check(&req("https://cdn.example.com/x.js", Some("https://other.org/"), t)).is_blocked());
    // top-level load (no source) counts as first party
    assert!(!s.check(&req("https://cdn.example.com/x.js", None, t)).is_blocked());
    let s = shield("||cdn.example.com^$~third-party");
    assert!(s.check(&req("https://cdn.example.com/x.js", Some("https://www.example.com/"), t)).is_blocked());
}

#[test]
fn registrable_domain_handles_multi_part_suffixes_and_ips() {
    assert_eq!(registrable_domain("a.b.example.com"), "example.com");
    assert_eq!(registrable_domain("foo.bar.co.uk"), "bar.co.uk");
    assert_eq!(registrable_domain("shop.site.com.tr"), "site.com.tr");
    assert_eq!(registrable_domain("example.com"), "example.com");
    assert_eq!(registrable_domain("localhost"), "localhost");
    assert_eq!(registrable_domain("192.168.1.10"), "192.168.1.10");
    assert_eq!(registrable_domain("[::1]"), "[::1]");
}

#[test]
fn resource_type_options_allow_and_deny() {
    let s = shield("||x.com^$script\n||y.com^$~image");
    let r = |u, t| s.check(&req(u, Some("https://p.org/"), t)).is_blocked();
    assert!(r("https://x.com/a", ResourceType::Script));
    assert!(!r("https://x.com/a", ResourceType::Image));
    assert!(r("https://y.com/a", ResourceType::Script));
    assert!(!r("https://y.com/a", ResourceType::Image));
}

#[test]
fn plain_rules_do_not_block_top_level_documents() {
    let s = shield("||x.com^");
    assert!(!s.check(&req("https://x.com/", None, ResourceType::Document)).is_blocked());
    let s = shield("||x.com^$document");
    assert!(s.check(&req("https://x.com/", None, ResourceType::Document)).is_blocked());
}

#[test]
fn domain_option_limits_by_source_page() {
    let s = shield("||widget.net^$domain=a.com|~b.a.com");
    let t = ResourceType::Script;
    assert!(s.check(&req("https://widget.net/w.js", Some("https://www.a.com/"), t)).is_blocked());
    assert!(!s.check(&req("https://widget.net/w.js", Some("https://b.a.com/"), t)).is_blocked());
    assert!(!s.check(&req("https://widget.net/w.js", Some("https://c.com/"), t)).is_blocked());
    assert!(!s.check(&req("https://widget.net/w.js", None, t)).is_blocked());
}

#[test]
fn wildcards_and_separators_in_generic_rules() {
    let s = shield("/adserver/*$script,third-party\n|https://track.*/pixel^\n/banner.gif|");
    let t = ResourceType::Script;
    let src = Some("https://site.org/");
    assert!(s.check(&req("https://cdn.other.com/adserver/v2/load.js", src, t)).is_blocked());
    assert!(!s.check(&req("https://cdn.other.com/adserver/v2/load.js", src, ResourceType::Image)).is_blocked());
    assert!(!s.check(&req("https://site.org/adserver/load.js", src, t)).is_blocked());
    assert!(s.check(&req("https://track.cdn.net/pixel?a=1", src, t)).is_blocked());
    assert!(!s.check(&req("https://track.cdn.net/pixels", src, t)).is_blocked());
    assert!(s.check(&req("https://a.com/img/banner.gif", src, ResourceType::Image)).is_blocked());
    assert!(!s.check(&req("https://a.com/img/banner.gif?x=1", src, ResourceType::Image)).is_blocked());
}

#[test]
fn overly_broad_generic_rules_are_skipped() {
    let s = shield("||real.com^\n*\n^\n/a/\nab");
    let rep = s.hot_reload("||real.com^\n*\n^\nab").unwrap();
    assert_eq!(rep.rules, 1);
    assert_eq!(rep.skipped, 3);
    assert!(!blocked(&s, "https://example.org/anything"));
}

#[test]
fn parser_handles_comments_crlf_blank_lines_and_junk() {
    let list = "\u{feff}[Adblock Plus 2.0]\r\n! Title: t\r\n! Version: 202612070001\r\n\r\n\
                    ||tracker.net^\r\nexample.com##.banner\r\n||x.com^$redirect=noop.js\r\n\
                    /ads/*^$badfilter-ish\r\n   \r\n# hosts style comment\r\n\
                    0.0.0.0 evil.example\r\n127.0.0.1 localhost\r\nplain-domain.org\r\n";
    let s = Shield::new_empty();
    let rep = s.hot_reload(list).unwrap();
    assert_eq!(rep.version.as_deref(), Some("202612070001"));
    assert_eq!(rep.rules, 3); // tracker.net, evil.example, plain-domain.org
    assert_eq!(rep.skipped, 3); // cosmetic, redirect=, unknown option
    assert!(blocked(&s, "https://sub.tracker.net/a"));
    assert!(blocked(&s, "https://evil.example/a"));
    assert!(blocked(&s, "https://plain-domain.org/a"));
    assert!(!blocked(&s, "http://localhost/a"));
    assert_eq!(s.stats().list_version.as_deref(), Some("202612070001"));
}

#[test]
fn category_directive_labels_following_rules() {
    let s = shield("! @category tracker\n||t.net^\n! @category malware\n||m.net^\n||a.net^");
    let cat = |u: &str| match s.check(&req(u, None, ResourceType::Script)) {
        Verdict::Block { category, .. } => category,
        Verdict::Allow => panic!("should block {u}"),
    };
    assert_eq!(cat("https://t.net/x"), Category::Tracker);
    assert_eq!(cat("https://m.net/x"), Category::Malware);
    assert_eq!(cat("https://a.net/x"), Category::Malware);
}

#[test]
fn hot_reload_swaps_rules_and_keeps_old_ones_on_failure() {
    let s = shield("||old.com^");
    assert!(blocked(&s, "https://old.com/x"));
    assert!(s.hot_reload("! only comments\n\n").is_err());
    assert!(s.hot_reload("").is_err());
    assert!(blocked(&s, "https://old.com/x"), "failed reload must not drop rules");
    s.hot_reload("||new.com^").unwrap();
    assert!(!blocked(&s, "https://old.com/x"));
    assert!(blocked(&s, "https://new.com/x"));
}

#[test]
fn hot_reload_is_atomic_under_concurrent_checks() {
    // `a.com` is in both lists: a reader must never observe a gap where
    // the old rules are gone and the new ones are not yet installed.
    let s = Arc::new(shield("||a.com^\n||b.com^"));
    let reader = {
        let s = s.clone();
        std::thread::spawn(move || {
            for _ in 0..3000 {
                let v = s.check(&req("https://a.com/x", None, ResourceType::Script));
                assert!(v.is_blocked(), "rules vanished during hot reload");
            }
        })
    };
    for i in 0..300 {
        s.hot_reload(if i % 2 == 0 { "||a.com^\n||c.com^" } else { "||a.com^\n||b.com^" }).unwrap();
    }
    reader.join().unwrap();
}

#[test]
fn built_in_defaults_block_trackers_and_spare_sign_in() {
    let s = Shield::with_defaults();
    let src = Some("https://news.example.org/");
    let t = ResourceType::Script;
    assert!(s.stats().rules > 100);
    assert!(s.check(&req("https://www.google-analytics.com/g/collect?v=2", src, t)).is_blocked());
    assert!(s.check(&req("https://securepubads.g.doubleclick.net/tag.js", src, t)).is_blocked());
    assert!(s.check(&req("https://www.facebook.com/tr?id=1", src, ResourceType::Image)).is_blocked());
    assert!(!s.check(&req("https://accounts.google.com/signin", src, t)).is_blocked());
    assert!(!s.check(&req("https://js.stripe.com/v3/", src, t)).is_blocked());
    assert!(!s.check(&req("https://example.org/app.js", src, t)).is_blocked());
    let v = s.check(&req("https://static.hotjar.com/c/hotjar.js", src, t));
    assert!(matches!(v, Verdict::Block { category: Category::Tracker, .. }));
}

#[test]
fn non_http_and_malformed_urls_are_allowed_without_panicking() {
    let s = Shield::with_defaults();
    for u in [
        "", "about:blank", "data:text/html,<b>x</b>", "file:///etc/passwd", "javascript:alert(1)",
        "http://", "https:///path", "https://[::1", "://x", "https://@", "\u{0}\u{1}",
        "https://exa mple.com/ü", "blob:https://doubleclick.net/uuid",
    ] {
        assert_eq!(s.check(&req(u, None, ResourceType::Other)), Verdict::Allow, "{u:?}");
    }
    assert!(!s.check(&req("https://[::1]:8080/x", None, ResourceType::Other)).is_blocked());
}

#[test]
fn events_stats_and_ring_buffer() {
    let s = shield("||t.net^");
    for i in 0..(MAX_EVENTS + 40) {
        let url = format!("https://t.net/{i}");
        s.check(&req(&url, Some("https://page.org/"), ResourceType::Script));
    }
    let all = s.events_since(0);
    assert_eq!(all.len(), MAX_EVENTS);
    assert_eq!(all.last().unwrap().seq, (MAX_EVENTS + 40) as u64);
    assert_eq!(all.last().unwrap().source.as_deref(), Some("https://page.org/"));
    assert_eq!(s.events_since(all.last().unwrap().seq).len(), 0);
    assert_eq!(s.recent_events(3).len(), 3);
    assert_eq!(s.stats().blocked_total, (MAX_EVENTS + 40) as u64);
    s.burn();
    assert!(s.events_since(0).is_empty());
    assert_eq!(s.stats().blocked_total, 0);
    // sequence keeps increasing after a burn so pollers never see reuse
    s.check(&req("https://t.net/after", None, ResourceType::Script));
    assert!(s.events_since(0)[0].seq > (MAX_EVENTS + 40) as u64);
}

#[test]
fn third_party_cookies_are_blocked_and_logged() {
    let s = shield("||x.com^");
    assert!(s.check_cookie("https://www.shop.com/cart", "shop.com"));
    assert!(s.check_cookie("https://www.shop.com/cart", ".shop.com"));
    assert!(s.check_cookie("https://www.shop.com/cart", "api.shop.com"));
    assert!(s.check_cookie("about:blank", "tracker.net"));
    assert!(!s.check_cookie("https://www.shop.com/cart", ".tracker.net"));
    let ev = s.events_since(0);
    assert_eq!(ev.len(), 1);
    assert_eq!(ev[0].kind, Category::Cookie);
    assert_eq!(ev[0].target, "tracker.net");
    assert_eq!(s.stats().cookies, 1);
}

#[test]
fn disabled_shield_allows_everything_and_logs_nothing() {
    let s = shield("||t.net^");
    s.set_enabled(false);
    assert!(!blocked(&s, "https://t.net/x"));
    assert!(s.check_cookie("https://a.com/", "t.net"));
    s.report_fingerprint("https://a.com/", "canvas.toDataURL");
    assert!(s.events_since(0).is_empty());
    s.set_enabled(true);
    assert!(blocked(&s, "https://t.net/x"));
}

#[test]
fn fingerprint_reports_feed_xray_and_script_is_embedded() {
    let s = Shield::new_empty();
    s.report_fingerprint("https://page.org/", "canvas.toDataURL");
    let ev = s.events_since(0);
    assert_eq!(ev[0].kind, Category::Fingerprint);
    assert_eq!(ev[0].target, "canvas.toDataURL");
    assert_eq!(s.stats().fingerprints, 1);
    let js = s.fingerprint_guard_script();
    for needle in ["__KUZGUN_FP__", "toDataURL", "getChannelData", "UNMASKED_VENDOR", "hardwareConcurrency"] {
        assert!(js.contains(needle), "script lacks {needle}");
    }
}

#[test]
fn a_pause_ends_by_itself_and_covers_one_site() {
    let s = shield("||ads.net^");
    let on = |page: &str| matches!(s.check(&Request { url: "https://ads.net/a.js", source_url: Some(page), resource_type: ResourceType::Script }), Verdict::Allow);
    s.pause("https://www.Shop.com/x", now_ms() + 60_000);
    assert!(on("https://shop.com/") && !on("https://news.com/"));
    assert_eq!(s.paused(), ["shop.com"]);
    s.resume(Some("https://shop.com/"));
    assert!(!on("https://shop.com/"));
    s.pause("https://shop.com/", now_ms() - 1);
    assert!(!on("https://shop.com/") && s.paused().is_empty());
    s.pause("https://shop.com/", now_ms() + 60_000);
    s.resume(None);
    assert!(!on("https://shop.com/"));
}

#[test]
fn site_exceptions_switch_the_shield_off_for_one_site_only() {
    let s = shield("||t.net^");
    s.set_exceptions(["Shop.com".to_string()]);
    let t = ResourceType::Script;
    assert!(!s.check(&req("https://t.net/x", Some("https://www.shop.com/cart"), t)).is_blocked());
    assert!(s.check(&req("https://t.net/x", Some("https://other.org/"), t)).is_blocked());
    assert!(s.is_site_excepted("https://m.shop.com/"));
    assert!(!s.is_site_excepted("https://shop.com.evil.org/"));
    assert!(s.check_cookie("https://shop.com/", "t.net"));
    s.set_exceptions(Vec::new());
    assert!(s.check(&req("https://t.net/x", Some("https://www.shop.com/cart"), t)).is_blocked());
}

#[test]
fn gram_index_agrees_with_a_brute_force_scan() {
    let list = "/ad/\n/adserver/*\n-banner-728.\n/track.js|\n|https://px.\n_ad_slot^\n@@/adserver/allowed/*\n/zz$important";
    let s = shield(list);
    let rules = parse_list(list).rules;
    let urls = [
        "https://a.com/ad/x", "https://a.com/lead/x", "https://a.com/adserver/1", "https://a.com/adserver/allowed/1",
        "https://a.com/x-banner-728.png", "https://a.com/js/track.js", "https://a.com/js/track.json",
        "https://px.example.com/", "https://a.com/_ad_slot?x", "https://a.com/zz", "https://a.com/", "https://a.com/AD/Y",
    ];
    for u in urls {
        let lower = u.to_ascii_lowercase();
        let parsed = parse_url(&lower).unwrap();
        let ctx = Ctx {
            url: &lower,
            host: parsed.host,
            host_end: parsed.host_end,
            source_host: Some("p.org"),
            third_party: true,
            rtype: ResourceType::Script,
        };
        let hit = |exception: bool| rules.iter().any(|r| r.exception == exception && r.applies(&ctx));
        let important = rules.iter().any(|r| r.important && !r.exception && r.applies(&ctx));
        let want = important || (hit(false) && !hit(true));
        let got = s.check(&req(u, Some("https://p.org/"), ResourceType::Script)).is_blocked();
        assert_eq!(got, want, "{u}");
    }
}

/// `cargo test -p core-vault --release -- --ignored --nocapture shield_throughput`
#[test]
#[ignore = "benchmark"]
fn shield_throughput() {
    let mut list = String::from(DEFAULT_LIST);
    for i in 0..20_000 {
        list.push_str(&format!("\n||t{i}.example^\n/generic-ad-{i}/*"));
    }
    let s = shield(&list);
    let n = 200_000u32;
    let start = std::time::Instant::now();
    for _ in 0..n {
        let v = s.check(&req(
            "https://static.cdn.example.org/assets/js/app.bundle.min.js?v=1234",
            Some("https://www.example.org/"),
            ResourceType::Script,
        ));
        assert!(!v.is_blocked());
    }
    println!("{} rules, {} ns/check", s.stats().rules, start.elapsed().as_nanos() / u128::from(n));
}

#[test]
fn verdicts_serialize_for_the_ui() {
    let v = Verdict::Block { category: Category::Tracker, rule: "||t.net^".into() };
    let json = serde_json::to_string(&v).unwrap();
    assert_eq!(json, r#"{"action":"block","category":"tracker","rule":"||t.net^"}"#);
    assert_eq!(serde_json::to_string(&Verdict::Allow).unwrap(), r#"{"action":"allow"}"#);
}
