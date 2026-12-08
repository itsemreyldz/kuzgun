use super::*;

fn text(lines: &[&str]) -> Vec<String> {
    lines.iter().map(|l| l.to_string()).collect()
}

fn marked(before: &[&str], after: &[&str]) -> Vec<String> {
    lines(&text(before), &text(after))
        .into_iter()
        .map(|l| {
            let mark = match l.change {
                Change::Same => ' ',
                Change::Added => '+',
                Change::Removed => '-',
            };
            format!("{mark}{}", l.text)
        })
        .collect()
}

#[test]
fn a_changed_line_shows_as_gone_and_new() {
    assert_eq!(marked(&["Başlık", "Fiyat 100 TL", "Stokta var"], &["Başlık", "Fiyat 80 TL", "Stokta var", "Yeni duyuru"]), [
        " Başlık",
        "-Fiyat 100 TL",
        "+Fiyat 80 TL",
        " Stokta var",
        "+Yeni duyuru",
    ]);
}

#[test]
fn empty_sides_and_very_long_pages() {
    assert_eq!(marked(&[], &["a"]), ["+a"]);
    assert_eq!(marked(&["a"], &[]), ["-a"]);
    assert!(marked(&[], &[]).is_empty());
    let long: Vec<String> = (0..4000).map(|i| i.to_string()).collect();
    assert_eq!(lines(&long, &long).len(), MAX_LINES);
}
