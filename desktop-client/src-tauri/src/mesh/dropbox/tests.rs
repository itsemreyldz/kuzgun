use super::*;
use core_vault::mesh::handoff::{encode_part, Item};

fn offer(name: &str, size: u64) -> Item {
    Item::file(name, size).unwrap()
}

#[test]
fn a_tab_and_text_wait_for_the_user_and_a_repeat_does_not_stack() {
    let mut box_ = Dropbox::default();
    assert!(box_.arrive(1, Item::tab("https://a.example/", "A").unwrap()));
    assert!(box_.arrive(2, Item::Text { text: "not".into() }));
    assert!(box_.arrive(2, Item::Text { text: "not".into() }));
    let views = serde_json::to_value(box_.views()).unwrap();
    assert_eq!(views.as_array().unwrap().len(), 2);
    assert_eq!(views[0]["kind"], "tab");
    assert_eq!(views[1]["text"], "not");
}

#[test]
fn a_file_is_only_written_after_it_was_accepted_and_only_under_its_final_name_when_whole() {
    let folder = tempfile::tempdir().unwrap();
    let mut box_ = Dropbox::default();
    assert!(box_.arrive(7, offer("rapor.pdf", 10)));
    // Parts nobody asked for are dropped on the floor.
    assert_eq!(box_.part(7, 0, true, &encode_part(b"0123456789")), Changed::No);
    assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 0);

    std::fs::write(folder.path().join("rapor.pdf"), b"eski").unwrap();
    box_.accept(7, folder.path()).unwrap();
    assert_eq!(box_.part(7, 0, false, &encode_part(b"01234")), Changed::No);
    assert!(!folder.path().join("rapor (1).pdf").exists(), "the name is only taken when it is complete");
    assert_eq!(box_.part(7, 1, true, &encode_part(b"56789")), Changed::Yes);
    assert_eq!(std::fs::read(folder.path().join("rapor (1).pdf")).unwrap(), b"0123456789");
    assert_eq!(std::fs::read(folder.path().join("rapor.pdf")).unwrap(), b"eski");
    let views = serde_json::to_value(box_.views()).unwrap();
    assert_eq!((views[0]["state"].as_str(), views[0]["saved"].as_str()), (Some("done"), Some("rapor (1).pdf")));
}

#[test]
fn a_file_that_arrives_wrong_leaves_nothing_behind() {
    let folder = tempfile::tempdir().unwrap();
    let mut box_ = Dropbox::default();
    box_.arrive(1, offer("a.bin", 4));
    box_.accept(1, folder.path()).unwrap();
    assert_eq!(box_.part(1, 0, false, &encode_part(b"123456")), Changed::Yes, "more than was offered");
    assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 0);
    let views = serde_json::to_value(box_.views()).unwrap();
    assert_eq!(views[0]["state"], "failed");
}

#[test]
fn dismissing_a_file_in_flight_or_ending_the_box_removes_the_partial() {
    let folder = tempfile::tempdir().unwrap();
    let mut box_ = Dropbox::default();
    box_.arrive(1, offer("a.bin", 8));
    box_.accept(1, folder.path()).unwrap();
    box_.part(1, 0, false, &encode_part(b"1234"));
    assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 1, "the partial exists while it arrives");
    assert!(box_.dismiss(1).is_some());
    assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 0);

    box_.arrive(2, offer("b.bin", 8));
    box_.accept(2, folder.path()).unwrap();
    drop(box_);
    assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 0, "the connection ended mid-file");
}

#[test]
fn only_an_offer_can_be_accepted_once_and_the_box_does_not_grow_without_end() {
    let folder = tempfile::tempdir().unwrap();
    let mut box_ = Dropbox::default();
    assert!(box_.accept(9, folder.path()).is_err(), "no such offer");
    box_.arrive(1, offer("a.bin", 1));
    box_.accept(1, folder.path()).unwrap();
    assert!(box_.accept(1, folder.path()).is_err(), "already accepted");
    for id in 10..(10 + MAX_ITEMS as u64 * 2) {
        box_.arrive(id, Item::Text { text: "x".into() });
    }
    assert!(box_.views().len() <= MAX_ITEMS);
    // A file offer that does not fit is turned down, so the sender is not left waiting.
    let mut full = Dropbox::default();
    for id in 0..MAX_ITEMS as u64 {
        assert!(full.arrive(id, offer("f.bin", 1)));
    }
    assert!(!full.arrive(99, offer("g.bin", 1)));
}
