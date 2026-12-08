use super::*;

#[test]
fn health_flags_weak_and_reused_passwords_without_exposing_them() {
    let mut d = VaultData::default();
    let mut push = |title: &str, password: &str| {
        let input = CredentialInput { title: title.into(), password: password.into(), ..Default::default() };
        add(&mut d, input, 1).unwrap();
    };
    push("Strong", "Kf7!mq2#Lp9$zr");
    push("Short", "Ab1!");
    push("Twin A", "ayni-Parola-2024!");
    push("Twin B", "ayni-Parola-2024!");
    push("Phrase", "kirmizi balik gole dustu");
    push("Common", "Password1");
    let issues = health(&d);
    let titles: Vec<&str> = issues.iter().map(|i| i.title.as_str()).collect();
    assert_eq!(titles, ["Twin A", "Twin B", "Common", "Short"]);
    assert_eq!(issues[0].reused_with, 1);
    assert!(!issues[0].weak && issues[2].weak);
    assert!(!serde_json::to_string(&issues).unwrap().contains("ayni"));
}
use crate::migrator::{MarkKind, VaultData};

fn input(title: &str, url: &str, user: &str, pass: &str) -> CredentialInput {
    CredentialInput { title: title.into(), url: url.into(), username: user.into(), password: pass.into(), ..Default::default() }
}

#[test]
fn adding_normalises_the_address_and_names_untitled_entries() {
    let mut d = VaultData::default();
    let id = add(&mut d, input("", "  Example.COM/login ", "ada", "s3cret!"), 10).unwrap();
    let c = find(&d, &id).unwrap();
    assert_eq!(c.url, "https://example.com/login");
    assert_eq!(c.origin, "https://example.com");
    assert_eq!(c.title, "example.com");
    assert_eq!((c.created_at, c.updated_at), (10, 10));
    assert_eq!(id.len(), 32);
    let other = add(&mut d, input("Modem", "", "admin", "x"), 11).unwrap();
    assert_ne!(other, id);
    assert_eq!(find(&d, &other).unwrap().origin, "");
}

#[test]
fn invalid_entries_are_refused() {
    let mut d = VaultData::default();
    for bad in [
        input("a", "https://a.example/", "u", ""),
        input("", "", "u", "p"),
        input("a", "javascript:alert(1)", "u", "p"),
        input("a", "file:///c:/x", "u", "p"),
        input(&"t".repeat(201), "", "u", "p"),
        input("a", "", &"u".repeat(501), "p"),
        input("a", "", "u", &"p".repeat(1001)),
        CredentialInput { totp_secret: Some("not base32 !!".into()), ..input("a", "", "u", "p") },
        CredentialInput { notes: "n".repeat(10_001), ..input("a", "", "u", "p") },
    ] {
        assert!(add(&mut d, bad, 1).is_err());
    }
    assert!(d.passwords.is_empty());
}

#[test]
fn listing_never_carries_secrets_and_searches_turkish_text() {
    let mut d = VaultData::default();
    let mut first = input("İş Bankası", "https://banka.example/", "ada@example.org", "HUNTER-PASS");
    first.notes = "HUNTER-NOTE".into();
    first.totp_secret = Some("GEZDGNBVGY3TQOJQ".into());
    add(&mut d, first, 1).unwrap();
    add(&mut d, input("Alışveriş", "https://shop.example/", "b", "p"), 2).unwrap();
    let all = list(&d, "");
    assert_eq!(all.iter().map(|m| m.title.as_str()).collect::<Vec<_>>(), ["Alışveriş", "İş Bankası"]);
    let json = serde_json::to_string(&all).unwrap();
    assert!(!json.contains("HUNTER") && !json.contains("GEZDGNBV"), "{json}");
    let hit = &list(&d, "is bankasi ada")[0];
    assert!(hit.has_totp && hit.has_notes);
    assert!(list(&d, "HUNTER").is_empty(), "passwords and notes are not searched");
}

#[test]
fn editing_keeps_identity_and_bumps_the_timestamp() {
    let mut d = VaultData::default();
    let id = add(&mut d, input("A", "https://a.example/", "u", "old"), 5).unwrap();
    update(&mut d, &id, input("B", "https://b.example/", "u2", "new"), 9).unwrap();
    let c = find(&d, &id).unwrap();
    assert_eq!((c.title.as_str(), c.origin.as_str(), c.password.as_str()), ("B", "https://b.example", "new"));
    assert_eq!((c.created_at, c.updated_at), (5, 9));
    assert!(update(&mut d, "missing", input("B", "", "u", "p"), 9).is_err());
    assert!(update(&mut d, &id, input("B", "", "u", ""), 12).is_err());
    assert_eq!(find(&d, &id).unwrap().password, "new", "a refused edit changes nothing");
}

#[test]
fn removing_leaves_a_deletion_mark_for_sync() {
    let mut d = VaultData::default();
    let id = add(&mut d, input("A", "", "u", "p"), 5).unwrap();
    assert!(remove(&mut d, &id, 8));
    assert!(d.passwords.is_empty());
    let mark = &d.sync_marks[0];
    assert_eq!((mark.kind, mark.key.as_str(), mark.at, mark.deleted), (MarkKind::Password, id.as_str(), 8, true));
    assert!(!remove(&mut d, &id, 9));
    assert!(find(&d, &id).is_err());
}

#[test]
fn site_matching_is_by_exact_origin() {
    let mut d = VaultData::default();
    add(&mut d, input("A", "https://example.com/login", "u", "p"), 1).unwrap();
    assert_eq!(for_url(&d, "https://example.com/account?x=1").len(), 1);
    assert_eq!(for_url(&d, "https://EXAMPLE.com:443/").len(), 1);
    for other in [
        "http://example.com/",
        "https://sub.example.com/",
        "https://example.com.evil.test/",
        "https://example.com:8443/",
        "https://example.com@evil.test/",
        "about:blank",
        "",
    ] {
        assert!(for_url(&d, other).is_empty(), "{other}");
    }
}

#[test]
fn debug_output_hides_secrets() {
    let mut d = VaultData::default();
    let mut entry = input("A", "", "HUNTER-USER", "HUNTER-PASS");
    entry.notes = "HUNTER-NOTE".into();
    assert!(!format!("{entry:?}").contains("HUNTER"));
    add(&mut d, entry, 1).unwrap();
    assert!(!format!("{d:?}").contains("HUNTER"));
}

fn options(length: usize) -> GeneratorOptions {
    GeneratorOptions { length, lowercase: true, uppercase: true, digits: true, symbols: true, exclude_ambiguous: false }
}

#[test]
fn generated_passwords_use_every_chosen_set_and_only_those() {
    for _ in 0..200 {
        let p = generate(&options(8)).unwrap();
        assert_eq!(p.chars().count(), 8);
        assert!(p.chars().any(|c| c.is_ascii_lowercase()));
        assert!(p.chars().any(|c| c.is_ascii_uppercase()));
        assert!(p.chars().any(|c| c.is_ascii_digit()));
        assert!(p.chars().any(|c| c.is_ascii_punctuation()));
    }
    let digits = GeneratorOptions { lowercase: false, uppercase: false, symbols: false, ..options(64) };
    assert!(generate(&digits).unwrap().chars().all(|c| c.is_ascii_digit()));
    let clear = GeneratorOptions { exclude_ambiguous: true, symbols: false, ..options(128) };
    for _ in 0..50 {
        assert!(!generate(&clear).unwrap().contains(['I', 'l', '1', 'O', '0', 'o']));
    }
    assert_ne!(*generate(&options(20)).unwrap(), *generate(&options(20)).unwrap());
}

#[test]
fn generator_refuses_weak_or_empty_requests() {
    assert!(generate(&options(MIN_LENGTH - 1)).is_err());
    assert!(generate(&options(MAX_LENGTH + 1)).is_err());
    let none = GeneratorOptions { lowercase: false, uppercase: false, digits: false, symbols: false, ..options(20) };
    assert!(generate(&none).is_err());
}

// RFC 6238 appendix B: the ASCII seeds "1234567890…" in base32.
const SEED_SHA1: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const SEED_SHA256: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA";

#[test]
fn one_time_codes_match_the_rfc_vectors() {
    let code = |secret: &str, at: u64| totp_code(secret, at).unwrap().code;
    let eight = format!("otpauth://totp/Example:ada?secret={SEED_SHA1}&digits=8&issuer=Example");
    assert_eq!(code(&eight, 59), "94287082");
    assert_eq!(code(&eight, 1_111_111_109), "07081804");
    assert_eq!(code(&eight, 20_000_000_000), "65353130");
    let sha256 = format!("otpauth://totp/x?secret={SEED_SHA256}&digits=8&algorithm=SHA256");
    assert_eq!(code(&sha256, 59), "46119246");
    assert_eq!(code(SEED_SHA1, 59), "287082", "a bare secret means six digits, SHA-1, 30 s");
    assert_eq!(code("gezd gnbv gy3t qojq gezd gnbv gy3t qojq", 59), "287082");
    assert_eq!(totp_code(SEED_SHA1, 59).unwrap().seconds_left, 1);
    assert_eq!(totp_code(SEED_SHA1, 60).unwrap().seconds_left, 30);
    for bad in ["", "1!!!", "A", "otpauth://totp/x", "otpauth://hotp/x?secret=GEZDGNBV", "otpauth://totp/x?secret=GEZDGNBV&digits=12", "otpauth://totp/x?secret=GEZDGNBV&period=0"] {
        assert!(totp_code(bad, 59).is_err(), "{bad}");
    }
}
