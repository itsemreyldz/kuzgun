use super::*;

fn card(id: &str) -> BoardCard {
    BoardCard { id: id.into(), w: 300, h: 200, ..Default::default() }
}

fn board(cards: &[&str], links: &[(&str, &str)]) -> Board {
    Board {
        id: "pano-1".into(),
        name: "  Tatil planı ".into(),
        cards: cards.iter().map(|id| card(id)).collect(),
        links: links.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect(),
        updated_ms: 0,
    }
}

#[test]
fn saving_replaces_and_keeps_only_real_lines() {
    let mut data = VaultData::default();
    save(&mut data, board(&["a", "b"], &[("a", "b"), ("b", "a"), ("a", "a"), ("a", "yok")]), 5).unwrap();
    assert_eq!(data.boards[0].name, "Tatil planı");
    assert_eq!(data.boards[0].links, [("a".to_string(), "b".to_string())]);
    assert_eq!(data.boards[0].updated_ms, 5);
    // The card goes, its line with it.
    save(&mut data, board(&["a"], &[("a", "b")]), 6).unwrap();
    assert_eq!(data.boards.len(), 1);
    assert!(data.boards[0].links.is_empty());
    remove(&mut data, "pano-1");
    assert!(data.boards.is_empty());
}

#[test]
fn what_does_not_fit_is_trimmed_or_refused() {
    let mut data = VaultData::default();
    let mut big = board(&["a"], &[]);
    big.cards[0] = BoardCard {
        x: i32::MAX,
        w: 5,
        h: 100_000,
        text: "ş".repeat(9000),
        url: "javascript:alert(1)".into(),
        rows: vec![vec!["x".repeat(600); 20]; 60],
        ..card("a")
    };
    save(&mut data, big, 1).unwrap();
    let saved = &data.boards[0].cards[0];
    assert_eq!((saved.x, saved.w, saved.h), (PLANE, 160, 900));
    assert_eq!(saved.text.chars().count(), MAX_TEXT);
    assert!(saved.url.is_empty(), "only web addresses");
    assert_eq!((saved.rows.len(), saved.rows[0].len(), saved.rows[0][0].len()), (MAX_ROWS, MAX_COLUMNS, MAX_CELL));

    assert!(save(&mut data, board(&["a", "a"], &[]), 1).is_err(), "two cards with one id");
    assert!(save(&mut data, Board { name: "  ".into(), ..board(&[], &[]) }, 1).is_err());
    assert!(save(&mut data, Board { id: "../x".into(), ..board(&[], &[]) }, 1).is_err());
    for i in 1..MAX_BOARDS {
        save(&mut data, Board { id: format!("p{i}"), ..board(&[], &[]) }, 1).unwrap();
    }
    assert!(save(&mut data, Board { id: "one-more".into(), ..board(&[], &[]) }, 1).is_err());
}

#[test]
fn a_board_from_the_other_device_wins_only_when_newer() {
    let mut data = VaultData::default();
    let mut board: Board = serde_json::from_value(serde_json::json!({ "id": "p1", "name": "Plan", "cards": [], "links": [], "updated_ms": 50 })).unwrap();
    assert!(receive(&mut data, board.clone(), 100).unwrap());
    board.name = "Eski".into();
    assert!(!receive(&mut data, board.clone(), 100).unwrap(), "same age changes nothing");
    board.name = "Yeni".into();
    board.updated_ms = u64::MAX;
    assert!(receive(&mut data, board.clone(), 100).unwrap());
    assert_eq!((data.boards[0].name.as_str(), data.boards[0].updated_ms), ("Yeni", 100), "a clock ahead is held to ours");
    board.name = " ".into();
    assert!(receive(&mut data, board, 200).is_err());
}
