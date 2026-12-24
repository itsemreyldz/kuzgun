use super::*;

/// A page with one line of text and a state change it never undoes.
fn sample(rotate: i64) -> Document {
    let mut document = Document::with_version("1.5");
    let tree = document.new_object_id();
    let font = document.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica" });
    let content = document.add_object(Stream::new(dictionary! {}, b"2 0 0 2 0 0 cm BT /F1 9 Tf 10 20 Td (TC 10000000146) Tj ET".to_vec()));
    let page = document.add_object(dictionary! { "Type" => "Page", "Parent" => tree, "Contents" => content, "Rotate" => rotate });
    document.objects.insert(
        tree,
        dictionary! { "Type" => "Pages", "Kids" => vec![page.into()], "Count" => 1, "MediaBox" => vec![0.into(), 0.into(), 200.into(), 100.into()], "Resources" => dictionary! { "Font" => dictionary! { "F1" => font } } }.into(),
    );
    let catalog = document.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree });
    document.trailer.set("Root", catalog);
    document
}

fn saved(mut document: Document) -> Vec<u8> {
    let mut out = Vec::new();
    document.save_to(&mut out).unwrap();
    out
}

#[test]
fn puts_a_point_where_it_is_shown_whatever_the_rotation() {
    // The corner the viewer shows at the top left, in the page's own coordinates.
    for (rotate, top_left, bottom_right) in [(0, (0.0, 100.0), (200.0, 0.0)), (90, (0.0, 0.0), (200.0, 100.0)), (180, (200.0, 0.0), (0.0, 100.0)), (270, (200.0, 100.0), (0.0, 0.0))] {
        let document = sample(rotate);
        let page = document.get_pages()[&1];
        let frame = frame(&document, page).unwrap();
        assert_eq!((frame.point(0.0, 0.0), frame.point(1.0, 1.0)), (top_left, bottom_right), "{rotate}");
    }
}

#[test]
fn highlights_and_ink_are_added_over_text_that_stays_text() {
    let mut document = sample(0);
    let marks = [Mark::Highlight { page: 0, x: 0.1, y: 0.1, w: 0.5, h: 0.2 }, Mark::Ink { page: 0, points: vec![(0.2, 0.8), (0.4, 0.9)] }];
    annotate(&mut document, &marks).unwrap();
    let again = Document::load_mem(&saved(document)).unwrap();
    let page = again.get_pages()[&1];
    let content = String::from_utf8(again.get_page_content(page)).unwrap();
    let words: Vec<&str> = content.split_whitespace().collect();
    let end = words.iter().position(|w| *w == "ET").unwrap();
    assert!(words[0] == "q" && words[end + 1] == "Q", "the page's own state is closed before the marks: {content}");
    assert!(content.contains("/KzMark gs") && content.contains("20.00 90.00 m") && content.contains("40.00 20.00 m"), "{content}");
    let resources = again.get_dictionary(page).unwrap().get(b"Resources").unwrap().as_dict().unwrap();
    assert!(resources.has(b"Font") && resources.has(b"ExtGState"), "the page keeps its fonts");
    assert!(annotate(&mut sample(0), &[]).is_err());
}

/// A 2x1 grey-scale-free JPEG header followed by filler: enough for the size to be read.
fn jpeg(width: u16, height: u16, colours: u8) -> Vec<u8> {
    let mut out = vec![0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x04, 0, 0, 0xFF, 0xC0, 0x00, 0x11, 8];
    out.extend(height.to_be_bytes());
    out.extend(width.to_be_bytes());
    out.push(colours);
    out.extend([0u8; 9]);
    out.extend([0xFF, 0xD9]);
    out
}

#[test]
fn a_redacted_copy_holds_pictures_and_nothing_of_the_old_file() {
    assert_eq!(jpeg_size(&jpeg(1400, 700, 3)), Some((1400, 700, 3)));
    assert_eq!(jpeg_size(b"\x89PNG"), None);
    let bytes = saved(pictures_only(vec![(jpeg(1400, 700, 3), 200.0, 100.0)]).unwrap());
    let text = String::from_utf8_lossy(&bytes);
    for gone in ["10000000146", "/Font", "/Metadata", "/Annots"] {
        assert!(!text.contains(gone), "{gone}");
    }
    assert!(text.contains("DCTDecode"));
    assert_eq!(Document::load_mem(&bytes).unwrap().get_pages().len(), 1);
    assert!(pictures_only(vec![(jpeg(10, 10, 1), 200.0, 100.0)]).is_err());
    assert!(pictures_only(Vec::new()).is_err());
}

#[test]
fn a_note_keeps_every_letter_and_the_notes_that_were_there() {
    let mut document = sample(90);
    let page = document.get_pages()[&1];
    let old = document.add_object(dictionary! { "Type" => "Annot", "Subtype" => "Link" });
    document.get_object_mut(page).unwrap().as_dict_mut().unwrap().set("Annots", vec![Object::Reference(old)]);
    annotate(&mut document, &[Mark::Note { page: 0, x: 0.0, y: 0.0, text: "Ödeme günü 漢字 🙂".into() }]).unwrap();
    let again = Document::load_mem(&saved(document)).unwrap();
    let page = again.get_dictionary(again.get_pages()[&1]).unwrap();
    let notes = page.get(b"Annots").unwrap().as_array().unwrap();
    assert_eq!(notes.len(), 2);
    let note = again.get_dictionary(notes[1].as_reference().unwrap()).unwrap();
    let bytes = note.get(b"Contents").unwrap().as_str().unwrap();
    assert_eq!(bytes[..2], [0xFE, 0xFF]);
    let units: Vec<u16> = bytes[2..].chunks(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
    assert_eq!(String::from_utf16(&units).unwrap(), "Ödeme günü 漢字 🙂");
}

#[test]
fn a_signature_is_noticed() {
    let mut document = sample(0);
    assert!(!is_signed(&document));
    document.add_object(dictionary! { "Type" => "Sig", "ByteRange" => vec![0.into(), 1.into()], "Contents" => Object::string_literal("x") });
    assert!(is_signed(&document));
}
