use super::*;
use std::net::{TcpListener, TcpStream};

type End = Result<(TcpStream, Channel, Channel)>;

fn pair(host_code: &str, join_code: &str) -> (End, End) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let code = host_code.to_string();
    let host = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        accept(&mut stream, &code).map(|(out, back)| (stream, out, back))
    });
    let mut stream = TcpStream::connect(address).unwrap();
    let joined = join(&mut stream, join_code).map(|(out, back)| (stream, out, back));
    (host.join().unwrap(), joined)
}

#[test]
fn messages_travel_both_ways_after_the_code_is_proved() {
    let code = sync::new_code().unwrap();
    let (host, joined) = pair(&code, &code);
    let ((mut a, mut a_out, mut a_in), (mut b, mut b_out, mut b_in)) = (host.unwrap(), joined.unwrap());
    b_out.send(&mut b, &Message::Task { id: 7, text: "uzun yazı".into() }).unwrap();
    assert!(matches!(a_in.receive(&mut a).unwrap(), Message::Task { id: 7, text } if text == "uzun yazı"));
    a_out.send(&mut a, &Message::Done { id: 7, ok: true, text: "kısa".into() }).unwrap();
    a_out.send(&mut a, &Message::Clip { text: "pano".into() }).unwrap();
    assert!(matches!(b_in.receive(&mut b).unwrap(), Message::Done { id: 7, ok: true, .. }));
    assert!(matches!(b_in.receive(&mut b).unwrap(), Message::Clip { text } if text == "pano"));
    assert!(b_out.send(&mut b, &Message::Clip { text: "a".repeat(MAX_CLIP + 1) }).is_err());
}

#[test]
fn a_wrong_code_gets_nowhere() {
    let (host, joined) = pair(&sync::new_code().unwrap(), &sync::new_code().unwrap());
    assert!(matches!(host, Err(Error::Decrypt)));
    assert!(joined.is_err());
}

#[test]
fn a_replayed_message_is_refused() {
    let code = sync::new_code().unwrap();
    let (host, joined) = pair(&code, &code);
    let ((mut a, _, mut a_in), (mut b, mut b_out, _)) = (host.unwrap(), joined.unwrap());
    let mut recorded = Vec::new();
    b_out.send(&mut recorded, &Message::Clip { text: "bir".into() }).unwrap();
    b.write_all(&recorded).unwrap();
    b.write_all(&recorded).unwrap();
    assert!(a_in.receive(&mut a).is_ok());
    assert!(a_in.receive(&mut a).is_err());
}

#[test]
fn sync_and_mesh_do_not_talk_to_each_other() {
    let code = sync::new_code().unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let theirs = code.to_string();
    let host = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        sync::serve(&mut stream, &theirs, |_| unreachable!("never reaches the vault")).is_err()
    });
    let mut stream = TcpStream::connect(address).unwrap();
    assert!(join(&mut stream, &code).is_err());
    assert!(host.join().unwrap());
}

#[test]
fn links_name_only_this_network() {
    let link = pairing_link("192.168.1.5:5000".parse().unwrap(), "ABCDE-FGHJK-MNPQR-STVWX");
    assert!(link.starts_with("kuzgun-mesh://"));
    assert_eq!(parse_target(&link, "").unwrap().0.port(), 5000);
    assert!(parse_target("kuzgun-mesh://8.8.8.8:1#ABCDE-FGHJK-MNPQR-STVWX", "").is_err());
}

#[test]
fn an_errand_gets_its_answer_and_a_refusal_is_an_error() {
    for ok in [true, false] {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let code = sync::new_code().unwrap();
        let theirs = code.to_string();
        let host = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let (mut out, mut back) = accept(&mut stream, &theirs).unwrap();
            let Message::Task { id, text } = back.receive(&mut stream).unwrap() else { panic!("a task") };
            out.send(&mut stream, &Message::Clip { text: "araya giren".into() }).unwrap();
            out.send(&mut stream, &Message::Done { id, ok, text: format!("özet: {text}") }).unwrap();
        });
        let answer = ask_summary(&pairing_link(address, &code), "", "uzun", Duration::from_secs(5));
        host.join().unwrap();
        assert_eq!(answer.ok(), ok.then(|| "özet: uzun".to_string()));
    }
}
