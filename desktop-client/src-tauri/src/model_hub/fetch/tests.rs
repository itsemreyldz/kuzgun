use super::*;
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader};
use std::sync::mpsc;

const BODY: &[u8] = b"0123456789abcdefghij";

/// Serves `BODY` once per answer; `ranges` says whether it honours a range.
fn server(ranges: bool, answers: Vec<&'static [u8]>) -> (&'static str, mpsc::Receiver<String>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/m.gguf", listener.local_addr().unwrap()).leak();
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        for body in answers {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut head = String::new();
            while !head.ends_with("\r\n\r\n") {
                reader.read_line(&mut head).unwrap();
            }
            let head = head.to_lowercase();
            let from = head.split("range: bytes=").nth(1).and_then(|r| r.split('-').next()).and_then(|n| n.parse::<usize>().ok());
            let _ = tx.send(head);
            let (line, send) = match from.filter(|_| ranges) {
                Some(from) => (format!("206 Partial Content\r\ncontent-range: bytes {from}-{}/{}", BODY.len() - 1, BODY.len()), &body[from..]),
                None => ("200 OK".to_string(), body),
            };
            write!(stream, "HTTP/1.1 {line}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", send.len()).unwrap();
            stream.write_all(send).unwrap();
        }
    });
    (url, rx)
}

fn wanted(url: &'static str) -> Download {
    let sha256: String = Sha256::digest(BODY).iter().map(|b| format!("{b:02x}")).collect();
    Download { url, bytes: BODY.len() as u64, sha256: sha256.leak() }
}

fn run(download: &Download, path: &Path) -> CmdResult<()> {
    fetch(&agent(), download, path, &AtomicBool::new(false), &mut |_| {})
}

#[test]
fn goes_on_from_what_is_already_there() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("m.gguf");
    std::fs::write(part_of(&path), &BODY[..7]).unwrap();
    let (url, seen) = server(true, vec![BODY]);
    run(&wanted(url), &path).unwrap();
    assert!(seen.recv().unwrap().contains("range: bytes=7-"));
    assert_eq!(std::fs::read(&path).unwrap(), BODY);
    assert!(!part_of(&path).exists());
}

#[test]
fn starts_over_when_the_server_ignores_the_range() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("m.gguf");
    std::fs::write(part_of(&path), b"zzzz").unwrap();
    let (url, _) = server(false, vec![BODY]);
    run(&wanted(url), &path).unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), BODY);
}

#[test]
fn a_wrong_file_is_thrown_away_and_a_short_one_kept_for_later() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("m.gguf");
    let (url, _) = server(false, vec![b"0123456789abcdefghiJ", &BODY[..5], b"0123456789abcdefghij-more"]);
    let download = wanted(url);
    assert_eq!(run(&download, &path).unwrap_err().code, "checksum");
    assert!(!path.exists() && !part_of(&path).exists());
    assert_eq!(run(&download, &path).unwrap_err().code, "network");
    assert_eq!(std::fs::read(part_of(&path)).unwrap(), &BODY[..5]);
    assert_eq!(run(&download, &path).unwrap_err().code, "checksum", "more than asked for is refused");
    assert!(!path.exists() && !part_of(&path).exists());
}

#[test]
fn stopping_keeps_the_part_for_later() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("m.gguf");
    let (url, _) = server(false, vec![BODY]);
    let stopped = fetch(&agent(), &wanted(url), &path, &AtomicBool::new(true), &mut |_| {});
    assert_eq!(stopped.unwrap_err().code, "cancelled");
    assert!(!path.exists() && part_of(&path).exists());
}
