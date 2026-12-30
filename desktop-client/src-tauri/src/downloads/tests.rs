use super::*;

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("kuzgun-dl-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn scoped_cache_is_profile_specific_and_only_the_saved_copy_survives() {
    let root = scratch("scoped");
    let a = root.join("profile-a");
    let b = root.join("profile-b");
    let temp = root.join("app-temp");
    assert_eq!(cache_path(&a, None), a.join("downloads-cache"));
    let first = cache_path(&a, Some(&temp));
    let second = cache_path(&b, Some(&temp));
    assert!(first.starts_with(&temp));
    assert_ne!(first, second);
    let d = Downloads::new(first.clone());
    let (id, path) = d.begin("t1", "report.txt", "example.org", 4).unwrap();
    fs::write(&path, b"test").unwrap();
    assert!(d.finish(id, DownloadState::Ready));
    let saved = d.save(id, &a.join("Downloads")).unwrap();
    fs::create_dir_all(&second).unwrap();
    fs::write(second.join("active"), b"keep").unwrap();
    d.wipe();
    assert!(!first.exists());
    assert_eq!(fs::read(saved).unwrap(), b"test");
    assert!(second.join("active").is_file());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn an_unavailable_staging_folder_reports_failure_without_touching_other_files() {
    let root = scratch("unavailable");
    let cache = root.join("cache");
    let d = Downloads::new(cache.clone());
    fs::write(&cache, b"unrelated").unwrap();
    assert!(d.begin("tab", "sample.txt", "example.org", 40).is_err());
    let items = d.list();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].state, DownloadState::Failed);
    assert!(d.interrupted().is_empty());
    assert!(d.save(items[0].id, &root.join("saved")).is_err());
    d.wipe();
    assert_eq!(fs::read(cache).unwrap(), b"unrelated");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_crash_restart_and_lock_cleanup_preserve_saved_files_and_profile_isolation() {
    let root = scratch("crash");
    let data = root.join("portable");
    let temp = root.join("private-temp");
    let cache = cache_path(&data, Some(&temp));
    let other = cache_path(&root.join("another"), Some(&temp));
    fs::create_dir_all(&other).unwrap();
    fs::write(other.join("other.bin"), b"other").unwrap();
    let d = Downloads::new(cache.clone());
    let (saved_id, path) = d.begin("a", "keep.txt", "example.org", 4).unwrap();
    fs::write(path, b"keep").unwrap();
    assert!(d.finish(saved_id, DownloadState::Ready));
    let saved = d.save(saved_id, &data.join("Downloads")).unwrap();
    let (id, pending) = d.begin("b", "partial.txt", "example.org", 16).unwrap();
    fs::write(&pending, b"half").unwrap();
    assert!(d.interrupt(id));
    drop(d);
    assert!(pending.exists());
    let reopened = Downloads::new(cache_path(&data, Some(&temp)));
    assert!(!pending.exists());
    assert!(reopened.list().is_empty());
    reopened.wipe();
    assert_eq!(fs::read(saved).unwrap(), b"keep");
    assert_eq!(fs::read(other.join("other.bin")).unwrap(), b"other");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn hostile_names_are_neutralised() {
    for (raw, want) in [
        ("report.pdf", "report.pdf"),
        ("../../Windows/evil.dll", "evil.dll"),
        ("C:\\x\\y.txt", "y.txt"),
        ("a<b>c:d\"e|f?g*.txt", "abcdefg.txt"),
        ("  ..hidden..  ", "hidden"),
        ("", "indirme"),
        ("...", "indirme"),
        ("CON.txt", "_CON.txt"),
        ("lpt1", "_lpt1"),
        ("invoice\u{202e}fdp.exe", "invoicefdp.exe"),
        ("rapor şubat.pdf", "rapor şubat.pdf"),
    ] {
        assert_eq!(sanitize_file_name(raw), want, "{raw:?}");
    }
    let long = sanitize_file_name(&format!("{}.tar", "a".repeat(400)));
    assert!(long.chars().count() <= MAX_NAME_CHARS && long.ends_with(".tar"));
}

#[test]
fn lifecycle_cache_then_save_without_overwriting() {
    let root = scratch("life");
    let cache = root.join("cache");
    let dest = root.join("Downloads");
    let d = Downloads::new(cache.clone());

    let (a, path_a) = d.begin("t1", "r.txt", "x.example", 10).unwrap();
    let (b, path_b) = d.begin("t1", "r.txt", "x.example", 0).unwrap();
    assert_ne!(path_a, path_b);
    assert!(d.progress(a, 5, 10));
    assert!(!d.progress(a, 5, 10), "no visible change");
    assert!(d.save(a, &dest).is_err(), "still downloading");

    fs::write(&path_a, b"0123456789").unwrap();
    assert!(d.finish(a, DownloadState::Ready));
    assert!(!d.finish(a, DownloadState::Failed), "already final");

    fs::create_dir_all(&dest).unwrap();
    fs::write(dest.join("r.txt"), b"old").unwrap();
    let saved = d.save(a, &dest).unwrap();
    assert_eq!(saved, dest.join("r (1).txt"));
    assert_eq!(fs::read(dest.join("r.txt")).unwrap(), b"old");
    assert!(!path_a.exists());
    assert_eq!(d.get(a).unwrap().state, DownloadState::Saved);

    fs::write(&path_b, b"partial").unwrap();
    assert!(d.finish(b, DownloadState::Cancelled));
    assert!(!path_b.exists(), "partial file removed");
    assert_eq!(d.list().len(), 2);
    assert_eq!(d.list()[0].id, b, "newest first");

    d.remove(a);
    assert!(saved.exists(), "removing the entry keeps the user's file");
    d.wipe();
    assert!(d.list().is_empty() && !cache.exists() && saved.exists());
    let _ = fs::remove_dir_all(root);
}

#[test]
fn a_failed_download_says_why_and_a_file_that_cannot_be_kept_stays_where_it_was() {
    let root = scratch("why");
    let d = Downloads::new(root.join("cache"));
    let (id, path) = d.begin("t1", "r.txt", "x.example", 4).unwrap();
    fs::write(&path, b"0123").unwrap();
    assert!(d.fail(id, Some(Why::Full)));
    assert_eq!((d.get(id).unwrap().state, d.get(id).unwrap().why), (DownloadState::Failed, Some(Why::Full)));
    assert!(!path.exists());
    assert!(!d.fail(id, Some(Why::Changed)), "already final");
    assert_eq!(d.get(id).unwrap().why, Some(Why::Full));

    // The folder it should go to cannot be made: a file stands in its place.
    let (id, path) = d.begin("t1", "k.txt", "x.example", 4).unwrap();
    fs::write(&path, b"0123").unwrap();
    assert!(d.finish(id, DownloadState::Ready));
    let taken = root.join("taken");
    fs::write(&taken, b"x").unwrap();
    assert!(d.save(id, &taken.join("Downloads")).is_err());
    assert_eq!(d.get(id).unwrap().state, DownloadState::Ready);
    assert_eq!(fs::read(&path).unwrap(), b"0123");
    let _ = fs::remove_dir_all(root);
}

#[test]
fn a_new_session_starts_with_an_empty_cache() {
    let root = scratch("fresh");
    let cache = root.join("cache");
    fs::create_dir_all(&cache).unwrap();
    fs::write(cache.join("left-over.bin"), b"x").unwrap();
    let _d = Downloads::new(cache.clone());
    assert!(!cache.exists());
    let _ = fs::remove_dir_all(root);
}

#[test]
fn the_local_path_is_never_sent_to_the_ui() {
    let root = scratch("wire");
    let d = Downloads::new(root.join("cache"));
    d.begin("t1", "a.bin", "x.example", 4).unwrap();
    let json = serde_json::to_string(&d.list()).unwrap();
    assert!(json.contains(r#""state":"active""#) && !json.contains("cache"));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn an_interrupted_download_keeps_what_it_has_and_can_go_on() {
    let root = scratch("cut");
    let d = Downloads::new(root.join("cache"));
    let (id, path) = d.begin("t1", "film.bin", "x.example", 10).unwrap();
    fs::write(&path, b"01234").unwrap();
    assert!(d.interrupt(id));
    assert_eq!(d.get(id).unwrap().state, DownloadState::Interrupted);
    assert!(path.exists(), "the part already here is kept");
    assert_eq!(d.interrupted(), [id]);
    assert!(!d.progress(id, 6, 10), "nothing moves while it is cut");
    assert!(d.resume(id) && !d.resume(id));
    assert!(d.interrupt(id));
    assert!(d.finish(id, DownloadState::Cancelled), "a cut download can be given up");
    assert!(!path.exists() && !d.resume(id));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn the_speed_limit_is_the_smaller_of_the_users_and_the_games() {
    let root = scratch("limit");
    let d = Downloads::new(root.join("cache"));
    assert_eq!((d.limit(None), d.limit(Some(500))), (None, Some(500)));
    d.set_limit(300);
    assert_eq!((d.limit(None), d.limit(Some(500)), d.limit(Some(100))), (Some(300), Some(300), Some(100)));
}

#[test]
fn the_hash_is_sha_256_of_the_file() {
    let root = scratch("hash");
    fs::write(root.join("abc"), b"abc").unwrap();
    assert_eq!(sha256_of(&root.join("abc")).unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert!(sha256_of(&root.join("yok")).is_err());
    let _ = fs::remove_dir_all(root);
}

#[test]
fn a_resumption_the_engine_announces_again_is_the_same_download() {
    let root = scratch("again");
    let d = Downloads::new(root.join("cache"));
    let url = "https://x.example/film";
    let (id, path) = d.begin("t1", "film.bin", "x.example", 10).unwrap();
    d.set_source(id, url, false);
    d.progress(id, 4, 10);
    assert_eq!(d.continuation("t1", url, 4), Some((id, path.clone())));
    // A second, fresh download of the same address is one of its own.
    assert_eq!(d.continuation("t1", url, 0), None);
    assert_eq!(d.continuation("t1", url, 2), None);
    assert_eq!(d.continuation("t2", url, 4), None);
    assert_eq!(d.continuation("t1", "https://x.example/other", 4), None);
    assert!(d.interrupt(id));
    assert_eq!(d.continuation("t1", url, 4), Some((id, path)));
    assert_eq!(d.get(id).unwrap().state, DownloadState::Active);
    d.finish(id, DownloadState::Ready);
    assert_eq!(d.continuation("t1", url, 10), None);
    let _ = fs::remove_dir_all(root);
}

#[test]
fn a_paused_download_waits_for_its_owner_and_not_for_the_network() {
    let dir = tempfile::tempdir().unwrap();
    let d = Downloads::new(dir.path().join("cache"));
    let (id, _) = d.begin("t1", "film.mp4", "a.example", 100).unwrap();
    d.progress(id, 40, 100);
    assert!(d.pause(id, true) && !d.pause(id, false), "paused once");
    assert!(d.interrupted().is_empty(), "the returning network leaves it alone");
    assert!(!d.progress(id, 41, 100));
    let waiting = &d.unfinished()[0];
    assert!(waiting.by_lock && waiting.engine && !waiting.resumable);
    assert!(d.resume(id));
    assert!(!d.unfinished()[0].by_lock);
    assert!(d.progress(id, 50, 100));
}

#[test]
fn each_vault_knows_only_its_own_downloads() {
    let dir = tempfile::tempdir().unwrap();
    let d = Downloads::new(dir.path().join("cache"));
    let (first, _) = d.begin("t1", "asil.pdf", "a.example", 0).unwrap();
    d.belong_to(true);
    assert!(d.list().is_empty() && !d.is_mine(first));
    let (second, _) = d.begin("t2", "ikinci.pdf", "b.example", 0).unwrap();
    assert_eq!(d.list().iter().map(|i| i.id).collect::<Vec<_>>(), [second]);
    d.belong_to(false);
    assert_eq!(d.list().iter().map(|i| i.id).collect::<Vec<_>>(), [first]);
    assert_eq!(d.unfinished().len(), 2, "both go on");
}

#[test]
fn a_file_shorter_than_what_was_counted_is_not_called_complete() {
    let dir = tempfile::tempdir().unwrap();
    let d = Downloads::new(dir.path().join("cache"));
    for (written, end) in [(100, DownloadState::Ready), (99, DownloadState::Failed)] {
        let (id, path) = d.begin("t1", "f.bin", "a.example", 100).unwrap();
        d.set_source(id, "https://a.example/f.bin", false);
        fs::write(&path, vec![1u8; written]).unwrap();
        d.progress(id, 100, 100);
        assert!(d.finish(id, DownloadState::Ready));
        assert_eq!(d.get(id).unwrap().state, end);
        assert_eq!(path.exists(), end == DownloadState::Ready);
    }
}
