use super::*;

/// Words side by side on one line.
fn line(text: &str) -> Vec<Word> {
    text.split_whitespace()
        .enumerate()
        .map(|(i, w)| Word { text: w.into(), x: i as f64 * 0.1, y: 0.2, w: 0.08, h: 0.02 })
        .collect()
}

fn kinds(text: &str) -> Vec<(Kind, String)> {
    find(&[line(text)]).into_iter().map(|f| (f.kind, f.text)).collect()
}

#[test]
fn knows_real_numbers_from_look_alikes() {
    assert!(is_national_id("10000000146"));
    assert!(!is_national_id("10000000147") && !is_national_id("00000000000") && !is_national_id("1000000014"));
    assert!(is_iban("TR330006100519786457841326") && is_iban("DE89370400440532013000"));
    assert!(!is_iban("TR330006100519786457841327"));
    assert!(is_card("4111111111111111") && !is_card("4111111111111112"));
}

#[test]
fn joins_numbers_written_in_groups() {
    assert_eq!(kinds("IBAN: TR33 0006 1005 1978 6457 8413 26 hesabı"), [(Kind::Iban, "TR33 0006 1005 1978 6457 8413 26".into())]);
    assert_eq!(kinds("Kart 4111 1111 1111 1111."), [(Kind::Card, "4111 1111 1111 1111.".into())]);
    assert_eq!(kinds("Tel: +90 (532) 123 45 67"), [(Kind::Phone, "+90 (532) 123 45 67".into())]);
    assert_eq!(kinds("TC 10000000146, e-posta: ada@ornek.com"), [(Kind::NationalId, "10000000146,".into()), (Kind::Email, "ada@ornek.com".into())]);
    let found = &find(&[line("a TR33 0006 1005 1978 6457 8413 26")])[0];
    assert!((found.x - 0.1).abs() < 1e-9 && (found.w - 0.68).abs() < 1e-9, "the box covers every group");
}

#[test]
fn takes_a_whole_address_line_and_leaves_ordinary_text() {
    assert_eq!(kinds("Adres: Cumhuriyet Mah. Gül Sok. No: 5 Ankara")[0].0, Kind::Address);
    assert!(kinds("Toplam 12 sayfa, 2026 yılında no itiraz").is_empty());
    assert!(kinds("Sipariş numarası 12345678901").is_empty());
}

#[test]
fn finds_words_whatever_their_case_and_across_a_space() {
    let page = [line("Ödeme Şartları ve ödeme günü"), line("Toplam")];
    // First and last word under each box; the words stand 0.1 apart.
    let boxes = |wanted: &str| locate(&page, wanted).iter().map(|p| ((p.x * 10.0).round() as i32, ((p.x + p.w - 0.08) * 10.0).round() as i32)).collect::<Vec<_>>();
    assert_eq!(boxes("ödeme"), [(0, 0), (3, 3)]);
    assert_eq!(boxes("odeme sartlari"), [(0, 1)], "one box over both words");
    // Part of a word marks the whole word: half a word would leave the rest to be read.
    assert_eq!(boxes("art"), [(1, 1)]);
    assert!(boxes("  ").is_empty() && boxes("yok").is_empty());
}
