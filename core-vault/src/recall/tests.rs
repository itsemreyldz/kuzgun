use super::*;

fn folder() -> std::path::PathBuf {
    let tag: String = crate::crypto::random_bytes::<8>().unwrap().iter().map(|b| format!("{b:02x}")).collect();
    std::env::temp_dir().join(format!("kz-recall-{tag}"))
}

fn page(url: &str, text: &str, seen_ms: u64) -> Page {
    Page { url: url.into(), title: format!("Başlık {url}"), text: text.into(), seen_ms, vector: Vec::new(), model: String::new() }
}

const DAY: u64 = 86_400_000;
/// Tuesday 2026-12-08 12:00 UTC.
const NOW: u64 = 20_795 * DAY + DAY / 2;

#[test]
fn pages_are_unreadable_on_disk_and_belong_to_one_key() {
    let dir = folder();
    let mine = Store::new(&dir, &new_key().unwrap()).unwrap();
    let other = Store::new(&dir, &new_key().unwrap()).unwrap();
    mine.put(&page("https://a.example/yazi", "gizli kahve tarifi", 2)).unwrap();
    mine.put(&page("https://a.example/yazi", "gizli kahve tarifi, yeni hali", 3)).unwrap();
    mine.put(&page("https://b.example/", "ikinci sayfa", 1)).unwrap();
    other.put(&page("https://c.example/", "baska kasanin sayfasi", 9)).unwrap();

    for file in std::fs::read_dir(&dir).unwrap() {
        let path = file.unwrap().path();
        let stored = std::fs::read(&path).unwrap();
        for word in ["gizli", "a.example", "ikinci"] {
            assert!(!stored.windows(word.len()).any(|w| w == word.as_bytes()), "{word} in {path:?}");
            assert!(!path.to_string_lossy().contains("example"));
        }
    }
    let urls = |s: &Store| s.all().into_iter().map(|p| p.url.clone()).collect::<Vec<_>>();
    assert_eq!(urls(&mine), ["https://a.example/yazi", "https://b.example/"], "newest first, one copy each");
    assert_eq!(mine.all()[0].text, "gizli kahve tarifi, yeni hali");
    assert_eq!(urls(&other), ["https://c.example/"]);

    mine.remove("https://b.example/");
    assert_eq!(urls(&mine), ["https://a.example/yazi"]);
    assert_eq!(mine.clear(), 1);
    assert!(mine.all().is_empty());
    assert_eq!(urls(&other), ["https://c.example/"], "another vault's pages are not touched");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn text_is_cut_to_its_cap_and_a_bad_key_is_refused() {
    let dir = folder();
    let store = Store::new(&dir, &new_key().unwrap()).unwrap();
    store.put(&page("https://uzun.example/", &"ş".repeat(MAX_TEXT + 500), 1)).unwrap();
    assert_eq!(store.all()[0].text.chars().count(), MAX_TEXT);
    assert!(Store::new(&dir, "").is_err());
    assert!(Store::new(&dir, "zz").is_err());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn folding_keeps_one_character_for_each() {
    for (from, to) in [("İSTANBUL Çığ ÖŞÜ", "istanbul cig osu"), ("Über Café señor", "uber cafe senor"), ("Ёлка", "елка")] {
        assert_eq!(fold(from), to);
        assert_eq!(fold(from).chars().count(), from.chars().count());
    }
}

#[test]
fn a_spoken_question_becomes_words_and_a_time_span() {
    let q = parse_query("geçen hafta okuduğum kahve yazısı", NOW, 0);
    assert_eq!(q.terms, ["kahve"]);
    // The week before the one that began on Monday the 7th.
    assert_eq!((q.from_ms, q.to_ms), (20_787 * DAY, 20_794 * DAY));

    let q = parse_query("that article about electric cars I read yesterday", NOW, 0);
    assert_eq!(q.terms, ["elect", "cars"]);
    assert_eq!((q.from_ms, q.to_ms), (20_794 * DAY, 20_795 * DAY));

    let q = parse_query("рецепт на прошлой неделе", NOW, 0);
    assert_eq!((q.terms, q.from_ms), (vec!["рецеп".to_string()], 20_787 * DAY));

    // Turkish suffixes are cut so the plain word is found too.
    assert_eq!(parse_query("fiyatları", NOW, 0).terms, ["fiyat"]);
    // "Today" starts at the user's own midnight (UTC+3 here).
    let q = parse_query("bugün", NOW, 180);
    assert!(q.terms.is_empty());
    assert_eq!(q.from_ms, 20_795 * DAY - 3 * 3_600_000);
    // No time words: everything.
    let q = parse_query("вчерашний рецепт", NOW, 0);
    assert_eq!((q.from_ms, q.to_ms), (0, u64::MAX));
    // Quotes and operators never reach the search engine.
    assert_eq!(parse_query("\"kahve\" OR (çay*) -", NOW, 0).terms, ["kahve", "cay"]);
}

#[test]
fn only_pages_with_something_to_read_are_kept() {
    let long = "kelime ".repeat(200);
    assert!(worth_keeping("https://haber.example/yazi/1", &long));
    assert!(!worth_keeping("https://haber.example/yazi/1", "kısa"));
    for url in ["https://www.google.com/search?q=x", "https://duckduckgo.com/?q=x", "https://www.bing.com/search?q=x", "about:blank", "data:text/html,x"] {
        assert!(!worth_keeping(url, &long), "{url}");
    }
}
