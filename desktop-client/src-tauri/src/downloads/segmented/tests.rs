use super::*;
use std::fs;
use std::path::PathBuf;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::Arc;

/// How the stand-in server misbehaves.
#[derive(Clone, Copy, Default)]
struct Manner {
    /// Answer every request with the whole file.
    no_ranges: bool,
    /// Hang up half way through this many piece requests.
    cuts: usize,
    /// Pieces come from a newer version of the file.
    changed: bool,
}

fn body() -> Vec<u8> {
    (0..3 * 1024 * 1024usize).map(|i| (i % 251) as u8 ^ (i >> 13) as u8).collect()
}

/// A one-file web server; returns its address and what was asked of it.
fn serve(manner: Manner) -> (Url, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = Url::parse(&format!("http://127.0.0.1:{}/dosya%20adi.bin", listener.local_addr().unwrap().port())).unwrap();
    let asked = Arc::new(Mutex::new(Vec::new()));
    let log = asked.clone();
    let cuts = Arc::new(AtomicUsize::new(manner.cuts));
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { return };
            let (log, cuts) = (log.clone(), cuts.clone());
            std::thread::spawn(move || {
                let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
                let mut range = String::new();
                while let Some(Ok(line)) = lines.next() {
                    if line.is_empty() {
                        break;
                    }
                    if let Some((name, value)) = line.split_once(':') {
                        if name.eq_ignore_ascii_case("range") {
                            range = value.trim().to_string();
                        }
                    }
                }
                log.lock().push(range.clone());
                let all = body();
                let piece = range.strip_prefix("bytes=").filter(|_| !manner.no_ranges).and_then(|r| r.split_once('-'));
                let (head, from, to) = match piece {
                    Some((from, to)) => {
                        let from: usize = from.parse().unwrap();
                        let to: usize = to.parse().unwrap_or(all.len() - 1).min(all.len() - 1);
                        let total = if manner.changed && to > 0 { all.len() + 1 } else { all.len() };
                        (format!("206 Partial Content\r\nContent-Range: bytes {from}-{to}/{total}"), from, to)
                    }
                    None => ("200 OK".to_string(), 0, all.len() - 1),
                };
                let length = to - from + 1;
                let _ = write!(stream, "HTTP/1.1 {head}\r\nContent-Length: {length}\r\nETag: \"v1\"\r\nConnection: close\r\n\r\n");
                let cut = length > 1 && cuts.try_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1)).is_ok();
                let sent = if cut { length / 2 } else { length };
                let _ = stream.write_all(&all[from..from + sent]);
            });
        }
    });
    (url, asked)
}

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("kz-seg-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn fetch(found: &Found, to: &Path) -> (Outcome, Job) {
    let job = Job::new(found);
    let outcome = job.run(job.order(), &agent(None), found.response_for_whole(), to, &|| None, &|_| {});
    (outcome, job)
}

#[test]
fn a_file_is_fetched_over_several_connections_and_is_whole() {
    let (url, asked) = serve(Manner::default());
    let found = probe(&agent(None), &url, &|_| true).unwrap();
    assert_eq!((found.name.as_str(), found.total, found.ranged), ("dosya adi.bin", body().len() as u64, true));
    let to = scratch("whole").join("f.bin");
    let (outcome, job) = fetch(&found, &to);
    assert_eq!(outcome, Outcome::Done);
    assert_eq!(fs::read(&to).unwrap(), body());
    assert_eq!(job.received(), body().len() as u64);
    assert!(job.connections() > 1);
    // The probe, then one request for every piece.
    assert!(asked.lock().len() > job.connections() as usize);
    #[cfg(windows)]
    assert!(fs::read_to_string(format!("{}:Zone.Identifier", to.display())).unwrap().contains("ZoneId=3"), "marked as from the internet");
}

#[test]
fn a_lost_connection_is_taken_up_where_it_stopped() {
    let (url, asked) = serve(Manner { cuts: 2, ..Manner::default() });
    let found = probe(&agent(None), &url, &|_| true).unwrap();
    let to = scratch("cut").join("f.bin");
    let (outcome, _) = fetch(&found, &to);
    assert_eq!(outcome, Outcome::Done);
    assert_eq!(fs::read(&to).unwrap(), body());
    let starts: Vec<u64> = asked.lock().iter().filter_map(|r| r.strip_prefix("bytes=")?.split('-').next()?.parse().ok()).collect();
    assert!(starts.iter().any(|s| s % MIN_PIECE != 0), "asked again from the middle of a piece: {starts:?}");
}

#[test]
fn a_server_without_ranges_gets_one_plain_connection() {
    let (url, asked) = serve(Manner { no_ranges: true, ..Manner::default() });
    let found = probe(&agent(None), &url, &|_| true).unwrap();
    assert!(!found.ranged);
    let to = scratch("plain").join("f.bin");
    let (outcome, job) = fetch(&found, &to);
    assert_eq!((outcome, job.connections()), (Outcome::Done, 1));
    assert_eq!(fs::read(&to).unwrap(), body());
    assert_eq!(asked.lock().len(), 1, "the answer to the probe is the download itself");
}

#[test]
fn a_file_that_changed_meanwhile_is_not_stitched_together() {
    let (url, _) = serve(Manner { changed: true, ..Manner::default() });
    let found = probe(&agent(None), &url, &|_| true).unwrap();
    let (outcome, _) = fetch(&found, &scratch("changed").join("f.bin"));
    assert_eq!(outcome, Outcome::Failed(Why::Changed));
}

#[test]
fn a_stopped_download_goes_on_with_only_what_is_missing() {
    let (url, asked) = serve(Manner::default());
    let found = probe(&agent(None), &url, &|_| true).unwrap();
    let to = scratch("stop").join("f.bin");
    let job = Job::new(&found);
    let stop_early = |received: u64| {
        if received > MIN_PIECE {
            job.stop();
        }
    };
    assert_eq!(job.run(job.order(), &agent(None), None, &to, &|| None, &stop_early), Outcome::Stopped);
    let had = job.received();
    assert!(had < body().len() as u64);
    let before = asked.lock().len();
    // Started and stopped again before the run began: nothing is fetched.
    let order = job.order();
    job.stop();
    assert_eq!(job.run(order, &agent(None), None, &to, &|| None, &|_| {}), Outcome::Stopped);
    assert_eq!(asked.lock().len(), before);
    assert_eq!(job.run(job.order(), &agent(None), None, &to, &|| None, &|_| {}), Outcome::Done);
    assert_eq!(fs::read(&to).unwrap(), body());
    assert!(asked.lock().len() > before);
}

#[test]
fn an_address_that_is_not_allowed_is_never_asked() {
    let (url, asked) = serve(Manner::default());
    assert!(matches!(probe(&agent(None), &url, &|_| false), Err(Fault::Refused)));
    assert!(asked.lock().is_empty());
}

#[test]
fn the_name_comes_from_the_server_or_the_address() {
    let url = Url::parse("https://a.example/yol/rapor%202.pdf?t=1").unwrap();
    assert_eq!(file_name(None, &url), "rapor 2.pdf");
    assert_eq!(file_name(Some("attachment; filename=\"a b.zip\""), &url), "a b.zip");
    assert_eq!(file_name(Some("attachment; filename=x.bin; filename*=UTF-8''%C3%B6zet.txt"), &url), "özet.txt");
    assert_eq!(file_name(None, &Url::parse("https://a.example/").unwrap()), "indirme");
}
