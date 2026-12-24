use super::*;

fn rule(host: &str, subdomains: bool, space: &str) -> SiteRule {
    SiteRule { host: host.into(), subdomains, space: space.into(), ..Default::default() }
}

#[test]
fn the_most_exact_rule_wins_and_an_exemption_stops_the_wider_one() {
    let rules = [
        rule("example.com", true, "work"),
        rule("mail.example.com", false, "school"),
        SiteRule { host: "status.example.com".into(), exempt: true, ..Default::default() },
        rule("exact.org", false, "game"),
    ];
    let space = |url: &str| rule_for(&rules, url).map(|r| r.space.as_str());
    assert_eq!(space("https://example.com/a?b=1"), Some("work"));
    assert_eq!(space("https://www.example.com/"), Some("work"));
    assert_eq!(space("https://a.b.example.com/"), Some("work"));
    assert_eq!(space("https://mail.example.com/"), Some("school"));
    assert_eq!(space("https://x.mail.example.com/"), Some("work"), "the exact rule does not reach further down");
    assert_eq!(space("https://status.example.com/"), None);
    assert_eq!(space("https://exact.org/"), Some("game"));
    for other in ["https://sub.exact.org/", "https://notexample.com/", "https://example.com.evil.net/", "https://evil.net/?u=example.com", "file:///example.com", "example.com"] {
        assert_eq!(space(other), None, "{other}");
    }
}

#[test]
fn rules_are_tidied_or_refused() {
    let tidy = validated(vec![rule(" WWW.Example.COM. ", true, "work"), rule("example.com", false, "game")]).unwrap();
    assert_eq!(tidy, [rule("example.com", false, "game")], "the later rule for a host replaces the earlier");
    for bad in ["", " ", "a b.com", "example.com/path", "example.com:8080", "user@example.com", "https://example.com", "exa mple", "a?b", "a#b"] {
        assert!(validated(vec![rule(bad, false, "work")]).is_err(), "{bad:?}");
    }
    assert!(validated(vec![rule("a.com", false, "")]).is_err(), "nowhere to open it");
    assert!(validated(vec![rule("a.com", false, "ghost")]).is_err(), "never into the private space");
    assert!(validated(vec![SiteRule { container: "temp".into(), ..rule("a.com", false, "") }]).is_err());
    assert!(validated(vec![SiteRule { container: "work".into(), ..rule("a.com", false, "") }]).is_ok());
    let exempt = validated(vec![SiteRule { exempt: true, ..rule("a.com", false, "work") }]).unwrap();
    assert_eq!(exempt[0].space, "");
    assert!(validated((0..=MAX_RULES).map(|i| rule(&format!("a{i}.com"), false, "work")).collect()).is_err());
}
