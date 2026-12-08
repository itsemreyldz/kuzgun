use super::*;

#[test]
fn only_known_add_ons_switch_and_off_ones_are_refused() {
    let mut data = VaultData::default();
    assert!(require(&data, "cite").is_err(), "everything starts off");
    set_on(&mut data, "cite", true).unwrap();
    set_on(&mut data, "cite", true).unwrap();
    assert_eq!(data.addons.on, ["cite"]);
    assert!(require(&data, "cite").is_ok());
    set_on(&mut data, "cite", false).unwrap();
    assert!(require(&data, "cite").is_err());
    assert!(set_on(&mut data, "nope", true).is_err());
}

#[test]
fn the_bibliography_keeps_one_entry_for_an_address() {
    let mut data = VaultData::default();
    let source = Source { url: "https://a.example".into(), title: " Bir ".into(), authors: vec!["".into(), "Ada Er".into()], ..Source::default() };
    save_source(&mut data, source.clone()).unwrap();
    save_source(&mut data, Source { title: "İki".into(), ..source.clone() }).unwrap();
    assert_eq!((data.addons.sources.len(), data.addons.sources[0].title.as_str()), (1, "İki"));
    assert_eq!(data.addons.sources[0].authors, ["Ada Er"]);
    assert!(save_source(&mut data, Source { title: " ".into(), ..source }).is_err());
    remove_source(&mut data, "https://a.example");
    assert!(data.addons.sources.is_empty());
}

#[test]
fn cards_are_not_added_twice() {
    let mut data = VaultData::default();
    let card = Flashcard { front: "Soru".into(), back: "Yanıt".into(), url: String::new() };
    let empty = Flashcard { front: " ".into(), ..card.clone() };
    assert_eq!(add_cards(&mut data, vec![card.clone(), card.clone(), empty]).unwrap(), 1);
    remove_card(&mut data, "Soru", "Yanıt");
    assert!(data.addons.cards.is_empty());
}

#[test]
fn a_script_exists_only_for_page_add_ons() {
    for id in IDS {
        assert!(page_script(id).is_some(), "{id}");
    }
    assert!(page_script("nope").is_none());
}
