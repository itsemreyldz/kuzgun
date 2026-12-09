use super::*;
use crate::mesh::{self, handoff, Message};
use crate::sync;
use std::net::TcpListener;
use tempfile::tempdir;

const PW: &str = "mavi kuzgun gece yarisi";
const WAIT: u64 = 5000;

/// An unlocked phone and the computer's end of the bridge, already joined.
struct Pair {
    _data: tempfile::TempDir,
    core: Arc<KuzgunCore>,
    link: Arc<DropLink>,
    computer: (TcpStream, mesh::Channel, mesh::Channel),
}

fn pair() -> Pair {
    let data = tempdir().unwrap();
    let core = KuzgunCore::new(data.path().to_string_lossy().into_owned());
    core.create_vault(PW.into()).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let code = sync::new_code().unwrap();
    let theirs = code.to_string();
    let host = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let (out, back) = mesh::accept(&mut stream, &theirs).unwrap();
        (stream, out, back)
    });
    let link = core.clone().drop_join(mesh::pairing_link(address, &code), String::new()).unwrap();
    Pair { _data: data, core, link, computer: host.join().unwrap() }
}

fn event(link: &DropLink) -> DropEvent {
    link.next(WAIT).expect("an event")
}

#[test]
fn a_tab_and_some_text_from_the_computer_arrive_as_events() {
    let mut p = pair();
    let (stream, out, _) = &mut p.computer;
    out.send(stream, &Message::Drop { id: 1, item: handoff::Item::tab("https://a.example/x", "Başlık").unwrap() }).unwrap();
    out.send(stream, &Message::Drop { id: 2, item: handoff::Item::Text { text: "not".into() } }).unwrap();
    assert!(matches!(event(&p.link), DropEvent::Tab { url, title } if url == "https://a.example/x" && title == "Başlık"));
    assert!(matches!(event(&p.link), DropEvent::Text { text } if text == "not"));
    assert!(p.link.next(50).is_none(), "nothing else is waiting");
}

#[test]
fn a_tab_and_text_from_the_phone_reach_the_computer() {
    let mut p = pair();
    p.link.send_tab("https://b.example/".into(), "B".into()).unwrap();
    p.link.send_text("merhaba".into()).unwrap();
    let (stream, _, back) = &mut p.computer;
    assert!(matches!(back.receive(stream).unwrap(), Message::Drop { item: handoff::Item::Tab { url, .. }, .. } if url == "https://b.example/"));
    assert!(matches!(back.receive(stream).unwrap(), Message::Drop { item: handoff::Item::Text { text }, .. } if text == "merhaba"));
    assert!(p.link.send_tab("javascript:alert(1)".into(), String::new()).is_err(), "only a web address is a tab");
}

#[test]
fn a_photo_goes_to_the_computer_once_it_says_yes_and_not_when_it_says_no() {
    let mut p = pair();
    let folder = tempdir().unwrap();
    let body: Vec<u8> = (0..(handoff::PART_BYTES + 77)).map(|i| (i % 253) as u8).collect();
    let path = folder.path().join("resim.jpg");
    std::fs::write(&path, &body).unwrap();

    for accept in [true, false] {
        let (link, path) = (p.link.clone(), path.to_string_lossy().into_owned());
        let sending = std::thread::spawn(move || link.send_file(path, "resim.jpg".into()));
        let (stream, out, back) = &mut p.computer;
        let Message::Drop { id, item: handoff::Item::File { name, size } } = back.receive(stream).unwrap() else { panic!("an offer") };
        assert_eq!((name.as_str(), size), ("resim.jpg", body.len() as u64));
        out.send(stream, &Message::DropAnswer { id, accept }).unwrap();
        if accept {
            let mut incoming = handoff::Incoming::new(size).unwrap();
            let mut got = Vec::new();
            loop {
                let Message::DropPart { seq, last, data, .. } = back.receive(stream).unwrap() else { panic!("a part") };
                let bytes = handoff::decode_part(&data).unwrap();
                let done = incoming.push(seq, last, bytes.len()).unwrap();
                got.extend_from_slice(&bytes);
                if done {
                    break;
                }
            }
            assert_eq!(got, body);
            sending.join().unwrap().unwrap();
        } else {
            assert_eq!(code(sending.join().unwrap()), "mesh_refused");
        }
    }
}

#[test]
fn a_file_from_the_computer_is_saved_only_after_the_phone_accepts_and_keeps_its_name_apart() {
    let mut p = pair();
    let folder = tempdir().unwrap();
    std::fs::write(folder.path().join("rapor.pdf"), b"eski").unwrap();
    let body = b"yeni rapor".to_vec();
    {
        let (stream, out, _) = &mut p.computer;
        out.send(stream, &Message::Drop { id: 5, item: handoff::Item::file("rapor.pdf", body.len() as u64).unwrap() }).unwrap();
    }
    let DropEvent::File { id, name, size } = event(&p.link) else { panic!("an offer") };
    assert_eq!((id, name.as_str(), size), (5, "rapor.pdf", 10));
    // Parts nobody asked for are not written anywhere.
    {
        let (stream, out, _) = &mut p.computer;
        out.send(stream, &Message::DropPart { id: 5, seq: 0, last: true, data: handoff::encode_part(&body) }).unwrap();
    }
    assert!(p.link.next(200).is_none());
    assert_eq!(std::fs::read(folder.path().join("rapor.pdf")).unwrap(), b"eski");

    p.link.answer_file(5, true, folder.path().to_string_lossy().into_owned()).unwrap();
    {
        let (stream, out, back) = &mut p.computer;
        assert!(matches!(back.receive(stream).unwrap(), Message::DropAnswer { id: 5, accept: true }));
        out.send(stream, &Message::DropPart { id: 5, seq: 0, last: true, data: handoff::encode_part(&body) }).unwrap();
    }
    let DropEvent::FileDone { id: 5, path } = event(&p.link) else { panic!("done") };
    assert_eq!(std::fs::read(&path).unwrap(), body);
    assert_eq!(std::fs::read(folder.path().join("rapor.pdf")).unwrap(), b"eski", "the file that was there is untouched");
    assert!(path.ends_with("rapor (1).pdf"), "{path}");
}

#[test]
fn a_file_that_arrives_wrong_is_thrown_away() {
    let mut p = pair();
    let folder = tempdir().unwrap();
    {
        let (stream, out, _) = &mut p.computer;
        out.send(stream, &Message::Drop { id: 8, item: handoff::Item::file("a.bin", 4).unwrap() }).unwrap();
    }
    assert!(matches!(event(&p.link), DropEvent::File { id: 8, .. }));
    p.link.answer_file(8, true, folder.path().to_string_lossy().into_owned()).unwrap();
    {
        let (stream, out, back) = &mut p.computer;
        let _ = back.receive(stream).unwrap();
        // More than was offered.
        out.send(stream, &Message::DropPart { id: 8, seq: 0, last: false, data: handoff::encode_part(b"123456") }).unwrap();
    }
    assert!(matches!(event(&p.link), DropEvent::FileFailed { id: 8 }));
    assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 0, "no half file is left behind");
}

#[test]
fn declining_an_offer_sends_no_parts_and_an_unknown_offer_is_an_error() {
    let mut p = pair();
    {
        let (stream, out, _) = &mut p.computer;
        out.send(stream, &Message::Drop { id: 3, item: handoff::Item::file("x.bin", 1).unwrap() }).unwrap();
    }
    assert!(matches!(event(&p.link), DropEvent::File { id: 3, .. }));
    p.link.answer_file(3, false, String::new()).unwrap();
    let (stream, _, back) = &mut p.computer;
    assert!(matches!(back.receive(stream).unwrap(), Message::DropAnswer { id: 3, accept: false }));
    assert_eq!(code(p.link.answer_file(3, true, "x".into())), "not_found");
}

#[test]
fn a_file_over_the_limit_is_refused_before_anything_is_sent() {
    let p = pair();
    let folder = tempdir().unwrap();
    let path = folder.path().join("sparse.bin");
    let file = std::fs::File::create(&path).unwrap();
    file.set_len(handoff::MAX_FILE + 1).unwrap();
    assert_eq!(code(p.link.send_file(path.to_string_lossy().into_owned(), "sparse.bin".into())), "invalid_input");
}

#[test]
fn the_link_ends_when_the_vault_is_locked_and_a_locked_vault_cannot_join() {
    let p = pair();
    p.core.lock();
    assert!(matches!(event(&p.link), DropEvent::Closed));
    assert_eq!(code(p.link.send_text("x".into())), "closed");
    let data = tempdir().unwrap();
    let locked = KuzgunCore::new(data.path().to_string_lossy().into_owned());
    assert_eq!(code(locked.drop_join("kuzgun-mesh://127.0.0.1:9#ABCDE-FGHJK-MNPQR-STVWX".into(), String::new())), "locked");
}

#[test]
fn the_computer_hanging_up_ends_the_link() {
    let p = pair();
    drop(p.computer);
    assert!(matches!(event(&p.link), DropEvent::Closed));
}

fn code<T>(r: FfiResult<T>) -> String {
    match r {
        Err(KuzgunError::Failed { code, .. }) => code,
        Ok(_) => panic!("an error was expected"),
    }
}
