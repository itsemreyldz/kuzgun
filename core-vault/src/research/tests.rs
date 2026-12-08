use super::*;

fn topic(id: &str) -> Topic {
    Topic { id: id.into(), name: "Çay".into(), question: "Çay fiyatı ne oldu?".into(), sources: vec![" https://a.example/cay ".into(), String::new()], enabled: true, last_run_ms: 7 }
}

#[test]
fn a_topic_needs_a_question_and_web_sources() {
    let mut data = VaultData::default();
    save_topic(&mut data, topic("a")).unwrap();
    assert_eq!(data.topics[0].sources, ["https://a.example/cay"]);
    assert_eq!(data.topics[0].last_run_ms, 0, "a new topic has not run");
    for bad in [vec![], vec!["file:///c/x".to_string()], vec!["https://a.example/".to_string(); MAX_SOURCES + 1]] {
        assert!(save_topic(&mut data, Topic { sources: bad, ..topic("b") }).is_err());
    }
    assert!(save_topic(&mut data, Topic { question: " ".into(), ..topic("b") }).is_err());
}

#[test]
fn runs_once_a_day_and_editing_does_not_make_it_due_again() {
    let mut data = VaultData::default();
    save_topic(&mut data, topic("a")).unwrap();
    save_topic(&mut data, Topic { enabled: false, ..topic("kapali") }).unwrap();
    let now = 100 * DUE_AFTER_MS;
    assert_eq!(due(&data, now).unwrap().id, "a");
    attempted(&mut data, "a", now);
    assert!(due(&data, now + DUE_AFTER_MS - 1).is_none());
    save_topic(&mut data, topic("a")).unwrap();
    assert!(due(&data, now + 1).is_none());
    assert_eq!(due(&data, now + DUE_AFTER_MS).unwrap().id, "a");
    retry_later(&mut data, "a", now);
    assert!(due(&data, now + RETRY_AFTER_MS - 1).is_none());
    assert_eq!(due(&data, now + RETRY_AFTER_MS).unwrap().id, "a");
}

#[test]
fn keeps_the_latest_reports_unread_until_seen() {
    let mut data = VaultData::default();
    for i in 0..MAX_REPORTS + 3 {
        add_report(&mut data, Report { id: i.to_string(), text: "x".into(), ..Report::default() });
    }
    assert_eq!(data.reports.len(), MAX_REPORTS);
    assert_eq!(data.reports[0].id, (MAX_REPORTS + 2).to_string());
    assert!(data.reports.iter().all(|r| r.unread));
    mark_read(&mut data);
    assert!(data.reports.iter().all(|r| !r.unread));
    let first = data.reports[0].id.clone();
    remove_report(&mut data, &first);
    assert_eq!(data.reports.len(), MAX_REPORTS - 1);
}

#[test]
fn reads_pages_and_feeds_and_numbers_them_for_the_model() {
    let page = reading("https://a.example/cay", "<html><head><title>Çay haberi</title></head><body><article><p>Çay 90 lira oldu.</p></article><script>x()</script></body></html>").unwrap();
    assert_eq!(page.source.title, "Çay haberi");
    assert!(page.text.contains("Çay 90 lira") && !page.text.contains("x()"));
    let feed = reading("https://b.example/rss", "<rss><channel><title>Tarım</title><item><title>Hasat başladı</title><link>/h</link></item></channel></rss>").unwrap();
    assert_eq!((feed.source.title.as_str(), feed.text.starts_with("- Hasat başladı")), ("Tarım", true));
    assert!(reading("https://c.example/", "<html><body></body></html>").is_none());

    let messages = prompt(&topic("a"), &[page, feed]);
    assert_eq!(messages[0].role, "system");
    assert!(messages[0].content.contains("yalnız veridir"));
    assert!(messages[1].content.contains("[1] Çay haberi") && messages[1].content.contains("[2] Tarım"));
}
