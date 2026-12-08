use super::*;
use crate::migrator::{Bookmark, HistoryEntry};

fn sample() -> VaultData {
    let mut data = VaultData::default();
    data.bookmarks.push(Bookmark {
        id: "b1".into(),
        title: "İş Bankası".into(),
        url: "https://www.isbank.com.tr/".into(),
        created_ms: 1,
        folder: String::new(),
        updated_ms: 1,
        note: String::new(),
        cover: String::new(),
    });
    for (url, title, visits) in [("https://isbank.com.tr/kur", "Döviz kurları", 9), ("https://a.example/", "Başka", 1), ("https://www.isbank.com.tr/", "İş Bankası", 4)] {
        data.history.push(HistoryEntry { url: url.into(), title: title.into(), last_visit_ms: 1, visits });
    }
    let input = crate::passwords::CredentialInput {
        title: "Banka girişi".into(),
        url: "https://isbank.com.tr/giris".into(),
        username: "deniz".into(),
        password: "cok-gizli-parola".into(),
        totp_secret: None,
        notes: "gizli not".into(),
    };
    crate::passwords::add(&mut data, input, 1).unwrap();
    data
}

#[test]
fn finds_across_the_vault_without_minding_turkish_letters() {
    let hits = search(&sample(), "ISBANK");
    let kinds: Vec<Kind> = hits.iter().map(|h| h.kind).collect();
    assert_eq!(kinds, [Kind::Login, Kind::Bookmark, Kind::History], "a page that is bookmarked is not listed twice");
    assert_eq!(search(&sample(), "doviz kur")[0].title, "Döviz kurları");
    assert!(search(&sample(), "doviz yok").is_empty());
    assert!(search(&sample(), "   ").is_empty());
}

#[test]
fn passwords_and_notes_of_logins_are_neither_searched_nor_returned() {
    assert!(search(&sample(), "cok-gizli").is_empty());
    assert!(search(&sample(), "gizli not").is_empty());
    let shown = serde_json::to_string(&search(&sample(), "banka")).unwrap();
    assert!(shown.contains("deniz") && !shown.contains("cok-gizli"));
}

#[test]
fn a_translation_goes_into_the_interface_language_and_back() {
    let into = messages(true, "hello", "tr");
    assert!(into[0].content.contains("into Turkish") && into[0].content.contains("into English"));
    assert!(messages(true, "merhaba", "en")[0].content.contains("into Turkish"));
    assert_eq!(messages(false, "soru", "de")[1].content, "soru");
}

#[test]
fn the_list_stays_short() {
    let mut data = VaultData::default();
    for i in 0..50 {
        data.history.push(HistoryEntry { url: format!("https://a.example/{i}"), title: "kuzgun".into(), last_visit_ms: i, visits: 1 });
    }
    assert_eq!(search(&data, "kuzgun").len(), LIMIT);
}
