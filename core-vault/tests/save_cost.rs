//! How long the vault keeps a thread busy. Not a pass/fail test of speed (machines differ): it
//! prints the numbers the shell's choice of thread rests on. Run it with
//! `cargo test -p core-vault --release --test save_cost -- --ignored --nocapture`.

use core_vault::{
    migrator::{Bookmark, HistoryEntry},
    Vault,
};
use std::time::Instant;

fn fill(vault: &mut Vault, history: usize, bookmarks: usize) {
    let data = vault.data_mut();
    for n in 0..history {
        data.history.push(HistoryEntry { url: format!("https://site{n}.example/a/long/path?q={n}"), title: format!("Sayfa başlığı numara {n}"), last_visit_ms: n as u64, visits: 3 });
    }
    for n in 0..bookmarks {
        data.bookmarks.push(Bookmark {
            id: format!("b{n}"),
            title: format!("Yer imi {n}"),
            url: format!("https://yer{n}.example/"),
            created_ms: 1,
            folder: String::new(),
            updated_ms: 1,
            note: String::new(),
            cover: String::new(),
        });
    }
}

fn ms(since: Instant) -> f64 {
    since.elapsed().as_secs_f64() * 1000.0
}

#[test]
#[ignore = "prints timings; run by hand"]
fn what_a_save_and_an_unlock_cost() {
    for (history, bookmarks) in [(0, 0), (500, 200), (2_000, 5_000)] {
        let dir = tempfile::tempdir().unwrap();
        let started = Instant::now();
        let mut vault = Vault::create(dir.path(), b"parola-parola-1").unwrap();
        let create = ms(started);
        fill(&mut vault, history, bookmarks);
        vault.save().unwrap();
        let runs = 20;
        let started = Instant::now();
        for _ in 0..runs {
            vault.save().unwrap();
        }
        let save = ms(started) / runs as f64;
        let size = std::fs::read_dir(dir.path()).unwrap().filter_map(|e| e.ok()).map(|e| e.metadata().map_or(0, |m| m.len())).max().unwrap_or(0);
        drop(vault);
        let started = Instant::now();
        let _ = Vault::unlock(dir.path(), b"parola-parola-1").unwrap();
        let unlock = ms(started);
        println!("history {history:>5}, bookmarks {bookmarks:>5}: create {create:>7.1} ms, save {save:>6.1} ms, unlock {unlock:>7.1} ms, biggest file {} KB", size / 1024);
    }
}
