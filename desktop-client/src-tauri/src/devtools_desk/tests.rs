use super::*;
use std::io::{BufRead, BufReader, Write};

fn database() -> Vec<u8> {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("a.db");
    let db = Connection::open(&path).unwrap();
    db.execute_batch(
        "CREATE TABLE \"ürün \"\"a\"\"\" (ad TEXT, adet INTEGER, resim BLOB);
         INSERT INTO \"ürün \"\"a\"\"\" VALUES ('Çay', 3, x'0102'), (NULL, 4, NULL);
         CREATE VIEW sonsuz AS WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r) SELECT n FROM r;",
    )
    .unwrap();
    drop(db);
    std::fs::read(path).unwrap()
}

#[test]
fn reads_tables_from_memory_and_leaves_views_alone() {
    let sheet = read_database(&database(), None).unwrap();
    assert_eq!(sheet.tables, ["ürün \"a\""]);
    assert_eq!(sheet.rows, [vec!["ad", "adet", "resim"], vec!["Çay", "3", "[2 B]"], vec!["", "4", ""]]);
    assert_eq!(sheet.total, 2);
    // A name that is not a table of the file is not put into a query.
    assert_eq!(read_database(&database(), Some("sonsuz")).unwrap().total, 2);
    assert_eq!(read_database(b"not a database", None).unwrap_err().code, "bad_database");
}

#[test]
fn sends_the_written_request_and_does_not_follow_redirects() {
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}/x", server.local_addr().unwrap());
    let seen = std::thread::spawn(move || {
        let (mut stream, _) = server.accept().unwrap();
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        let mut head = String::new();
        while !head.ends_with("\r\n\r\n") {
            reader.read_line(&mut head).unwrap();
        }
        let mut body = [0; 7];
        reader.read_exact(&mut body).unwrap();
        stream.write_all(b"HTTP/1.1 302 Found\r\nlocation: /y\r\ncontent-length: 4\r\n\r\ngone").unwrap();
        format!("{head}{}", String::from_utf8_lossy(&body))
    });
    let ask = Ask { method: "DELETE".into(), url: address, headers: vec![("x-deneme".into(), " evet ".into()), (String::new(), "yok".into())], body: "{\"a\":1}".into() };
    let answer = send(ask).unwrap();
    assert_eq!((answer.status, answer.body.as_str(), answer.truncated), (302, "gone", false));
    assert!(answer.headers.contains(&("location".to_string(), "/y".to_string())));
    let sent = seen.join().unwrap().to_lowercase();
    assert!(sent.starts_with("delete /x ") && sent.contains("x-deneme: evet") && sent.ends_with("{\"a\":1}"), "{sent}");
    assert!(!sent.contains("cookie"));
}

#[test]
fn refuses_other_schemes_and_methods() {
    for (method, url) in [("GET", "file:///c:/windows/win.ini"), ("TRACE", "http://127.0.0.1/"), ("GET", "adres değil")] {
        assert_eq!(send(Ask { method: method.into(), url: url.into(), headers: Vec::new(), body: String::new() }).unwrap_err().code, "invalid_input");
    }
}

#[test]
fn writes_only_table_files_under_a_plain_name() {
    assert_eq!(table_file("..\\..\\fiyat listesi.csv").unwrap(), ("fiyat listesi.csv".to_string(), "csv"));
    for bad in ["a.exe", "a", "a.csv.bat"] {
        assert!(table_file(bad).is_err(), "{bad}");
    }
}

#[test]
fn only_a_webm_file_is_taken_as_a_recording() {
    assert!(is_webm(&[0x1A, 0x45, 0xDF, 0xA3, 0, 0]));
    assert!(!is_webm(b"MZ\x90\x00") && !is_webm(b""));
}
