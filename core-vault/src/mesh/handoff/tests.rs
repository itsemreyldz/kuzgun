use super::*;
use crate::mesh::{self, Message};
use crate::sync;
use std::io::Cursor;
use std::net::{TcpListener, TcpStream};

/// Two connected ends of a bridge: `(host stream, host out, host in)` and the same for the joiner.
type End = (TcpStream, mesh::Channel, mesh::Channel);

fn bridge() -> (End, End) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let code = sync::new_code().unwrap();
    let theirs = code.to_string();
    let host = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let (out, back) = mesh::accept(&mut stream, &theirs).unwrap();
        (stream, out, back)
    });
    let mut stream = TcpStream::connect(address).unwrap();
    let (out, back) = mesh::join(&mut stream, &code).unwrap();
    (host.join().unwrap(), (stream, out, back))
}

#[test]
fn drop_frame_round_trips_encrypted() {
    let ((mut a, mut a_out, _), (mut b, _, mut b_in)) = bridge();
    let tab = Item::tab("https://örnek.example/yazı?q=gizli-adres", "Başlık").unwrap();
    a_out.send(&mut a, &Message::Drop { id: 1, item: tab.clone() }).unwrap();
    a_out.send(&mut a, &Message::Drop { id: 2, item: Item::Text { text: "kısa not".into() } }).unwrap();
    assert!(matches!(b_in.receive(&mut b).unwrap(), Message::Drop { id: 1, item } if item == tab));
    assert!(matches!(b_in.receive(&mut b).unwrap(), Message::Drop { id: 2, item: Item::Text { text } } if text == "kısa not"));

    // What goes over the wire is not readable by anyone listening.
    let mut wire = Vec::new();
    let ((_, mut out, _), _) = bridge();
    out.send(&mut wire, &Message::Drop { id: 3, item: tab }).unwrap();
    assert!(!wire.windows(10).any(|w| w == b"gizli-adre"));
}

#[test]
fn a_file_goes_across_in_parts_once_it_is_accepted_and_arrives_whole() {
    let ((mut a, mut a_out, _), (mut b, _, mut b_in)) = bridge();
    let body: Vec<u8> = (0..(PART_BYTES * 2 + 123)).map(|i| (i % 251) as u8).collect();
    let item = Item::file("fotoğraf.jpg", body.len() as u64).unwrap();
    a_out.send(&mut a, &Message::Drop { id: 9, item }).unwrap();
    let Message::Drop { item: Item::File { name, size }, .. } = b_in.receive(&mut b).unwrap() else { panic!("an offer") };
    assert_eq!((name.as_str(), size), ("fotoğraf.jpg", body.len() as u64));

    // Sent from another thread, as a real sender is: the parts are bigger than the socket buffers.
    let sending = body.clone();
    let sender = std::thread::spawn(move || send_file(&mut a_out, &mut a, 9, &mut Cursor::new(sending), size, &mut |_| true));
    let mut incoming = Incoming::new(size).unwrap();
    let mut got = Vec::new();
    loop {
        let Message::DropPart { id: 9, seq, last, data } = b_in.receive(&mut b).unwrap() else { panic!("a part") };
        let bytes = decode_part(&data).unwrap();
        let done = incoming.push(seq, last, bytes.len()).unwrap();
        got.extend_from_slice(&bytes);
        if done {
            break;
        }
    }
    sender.join().unwrap().unwrap();
    assert_eq!(got, body);
}

#[test]
fn an_empty_file_is_one_empty_last_part() {
    let ((mut a, mut a_out, _), (mut b, _, mut b_in)) = bridge();
    send_file(&mut a_out, &mut a, 4, &mut Cursor::new(Vec::new()), 0, &mut |_| true).unwrap();
    let Message::DropPart { seq: 0, last: true, data, .. } = b_in.receive(&mut b).unwrap() else { panic!("one part") };
    assert!(decode_part(&data).unwrap().is_empty());
    assert!(Incoming::new(0).unwrap().push(0, true, 0).unwrap());
}

#[test]
fn file_drop_over_limit_is_refused() {
    assert_eq!(MAX_FILE, 200 * 1024 * 1024);
    assert!(Item::file("büyük.bin", MAX_FILE).is_ok());
    assert!(Item::file("büyük.bin", MAX_FILE + 1).is_err());
    assert!(Incoming::new(MAX_FILE + 1).is_err());
    // A sender that lies about the size is stopped by the receiver, not trusted.
    let mut incoming = Incoming::new(10).unwrap();
    assert!(incoming.push(0, false, 6).is_ok());
    assert!(incoming.push(1, false, 5).is_err());
    // And the offer itself cannot go over the bridge.
    let ((mut a, mut a_out, _), _) = bridge();
    assert!(a_out.send(&mut a, &Message::Drop { id: 1, item: Item::File { name: "x".into(), size: MAX_FILE + 1 } }).is_err());
}

#[test]
fn a_file_that_ends_early_late_or_out_of_order_is_refused() {
    let mut early = Incoming::new(10).unwrap();
    assert!(early.push(0, true, 4).is_err(), "said it was the last part but 6 bytes are missing");
    let mut skipped = Incoming::new(10).unwrap();
    assert!(skipped.push(1, false, 5).is_err(), "a part that arrived before the first");
    let mut repeated = Incoming::new(10).unwrap();
    repeated.push(0, false, 5).unwrap();
    assert!(repeated.push(0, false, 5).is_err(), "the same part twice");
    let mut endless = Incoming::new(10).unwrap();
    endless.push(0, false, 5).unwrap();
    assert!(endless.push(1, false, 5).is_err(), "all the bytes came but nobody said it was the last part");
}

#[test]
fn only_a_web_address_travels_as_a_tab() {
    for bad in ["javascript:alert(1)", "file:///C:/Windows/win.ini", "kuzgun://settings", "data:text/html,<b>x", "ftp://a.example/", "", "https://a b.example/", "https://a.example/\u{0}"] {
        assert!(Item::tab(bad, "x").is_err(), "{bad:?}");
    }
    assert!(Item::tab("http://192.168.1.4:8080/", "x").is_ok());
    assert!(Item::tab(&format!("https://a.example/{}", "x".repeat(9000)), "x").is_err());
    // A frame from a device that does not follow the rules is refused as well.
    assert!(!Item::Tab { url: "javascript:alert(1)".into(), title: String::new() }.within_limits());
}

#[test]
fn file_names_cannot_climb_out_of_the_folder_they_are_saved_to() {
    for bad in ["", "..", "../x", "a/b", "a\\b", "C:\\x", "x\u{0}y", &"a".repeat(300)] {
        assert!(Item::file(bad, 1).is_err(), "{bad:?}");
    }
    assert!(Item::file("tatil fotoğrafı (1).jpg", 1).is_ok());
}

#[test]
fn text_has_the_same_limit_as_the_shared_clipboard() {
    assert!(Item::Text { text: "a".repeat(mesh::MAX_CLIP) }.within_limits());
    assert!(!Item::Text { text: "a".repeat(mesh::MAX_CLIP + 1) }.within_limits());
}
