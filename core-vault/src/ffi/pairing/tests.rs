use super::*;
use std::net::IpAddr;
use tempfile::tempdir;

const PW: &str = "mavi kuzgun gece yarisi";

fn core_with(title: &str, url: &str) -> (tempfile::TempDir, Arc<KuzgunCore>) {
    let d = tempdir().unwrap();
    let c = KuzgunCore::new(d.path().to_string_lossy().into_owned());
    c.create_vault(PW.into()).unwrap();
    c.add_bookmark(title.into(), url.into()).unwrap();
    (d, c)
}

fn titles(c: &KuzgunCore) -> Vec<String> {
    let data: serde_json::Value = serde_json::from_str(&c.snapshot().unwrap().data_json).unwrap();
    let mut all: Vec<String> = data["bookmarks"].as_array().unwrap().iter().map(|b| b["title"].as_str().unwrap().to_string()).collect();
    all.sort();
    all
}

/// The window on this machine only, so no firewall asks a question during the tests.
fn open_here(host: &Arc<KuzgunCore>) -> PairingOffer {
    host.open_pairing(Ipv4Addr::LOCALHOST, IpAddr::V4(Ipv4Addr::LOCALHOST)).unwrap()
}

fn code_of(r: FfiResult<SyncOutcome>) -> String {
    match r.unwrap_err() {
        KuzgunError::Failed { code, .. } => code,
    }
}

#[test]
fn two_devices_end_with_each_others_bookmarks() {
    let (_a, phone) = core_with("Telefondan", "https://telefon.example/");
    let (_b, computer) = core_with("Bilgisayardan", "https://bilgisayar.example/");
    let offer = open_here(&computer);
    let waiting = {
        let computer = computer.clone();
        std::thread::spawn(move || computer.sync_host_wait())
    };
    let joined = phone.sync_join(offer.link.clone(), String::new()).unwrap();
    assert_eq!(joined.bookmarks_added, 1);
    let hosted = waiting.join().unwrap().unwrap();
    assert_eq!(hosted.bookmarks_added, 1);
    assert_eq!(titles(&phone), ["Bilgisayardan", "Telefondan"]);
    assert_eq!(titles(&computer), ["Bilgisayardan", "Telefondan"]);
}

#[test]
fn an_address_with_a_typed_code_works_like_the_link() {
    let (_a, phone) = core_with("Telefondan", "https://telefon.example/");
    let (_b, computer) = core_with("Bilgisayardan", "https://bilgisayar.example/");
    let offer = open_here(&computer);
    let waiting = {
        let computer = computer.clone();
        std::thread::spawn(move || computer.sync_host_wait())
    };
    phone.sync_join(format!("127.0.0.1:{}", offer.port), offer.code.clone()).unwrap();
    assert!(waiting.join().unwrap().is_ok());
}

#[test]
fn a_wrong_code_changes_nothing_and_the_window_stays_open() {
    let (_a, phone) = core_with("Telefondan", "https://telefon.example/");
    let (_b, computer) = core_with("Bilgisayardan", "https://bilgisayar.example/");
    let offer = open_here(&computer);
    let waiting = {
        let computer = computer.clone();
        std::thread::spawn(move || computer.sync_host_wait())
    };
    let wrong = "0".repeat(20);
    assert_eq!(code_of(phone.sync_join(format!("127.0.0.1:{}", offer.port), wrong)), "sync_refused");
    assert_eq!(titles(&phone), ["Telefondan"]);
    assert_eq!(titles(&computer), ["Bilgisayardan"]);
    // The right code still gets in afterwards.
    phone.sync_join(offer.link.clone(), String::new()).unwrap();
    assert!(waiting.join().unwrap().is_ok());
}

#[test]
fn five_wrong_tries_close_the_window() {
    let (_a, phone) = core_with("Telefondan", "https://telefon.example/");
    let (_b, computer) = core_with("Bilgisayardan", "https://bilgisayar.example/");
    let offer = open_here(&computer);
    let waiting = {
        let computer = computer.clone();
        std::thread::spawn(move || computer.sync_host_wait())
    };
    for _ in 0..MAX_FAILURES {
        let _ = phone.sync_join(format!("127.0.0.1:{}", offer.port), "1".repeat(20));
    }
    assert_eq!(code_of(waiting.join().unwrap()), "sync_refused");
    assert_eq!(code_of(phone.sync_join(offer.link, String::new())), "sync_unreachable");
}

#[test]
fn closing_the_window_ends_the_wait_and_the_listener() {
    let (_b, computer) = core_with("Bilgisayardan", "https://bilgisayar.example/");
    let offer = open_here(&computer);
    let waiting = {
        let computer = computer.clone();
        std::thread::spawn(move || computer.sync_host_wait())
    };
    std::thread::sleep(Duration::from_millis(100));
    computer.sync_host_close();
    assert_eq!(code_of(waiting.join().unwrap()), "closed");
    assert!(TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, offer.port)), Duration::from_millis(500)).is_err());
}

#[test]
fn a_locked_vault_opens_no_window_and_joins_nothing() {
    let (_a, phone) = core_with("Telefondan", "https://telefon.example/");
    phone.lock();
    assert_eq!(code_of(phone.open_pairing(Ipv4Addr::LOCALHOST, IpAddr::V4(Ipv4Addr::LOCALHOST)).map(|_| unreachable!())), "locked");
    assert_eq!(code_of(phone.sync_join("127.0.0.1:9".into(), "0".repeat(20))), "locked");
}

#[test]
fn only_addresses_of_this_network_can_be_joined() {
    let (_a, phone) = core_with("Telefondan", "https://telefon.example/");
    assert_eq!(code_of(phone.sync_join("8.8.8.8:5000".into(), "0".repeat(20))), "invalid_input");
}

#[test]
fn a_second_window_replaces_the_first() {
    let (_b, computer) = core_with("Bilgisayardan", "https://bilgisayar.example/");
    let first = open_here(&computer);
    let second = open_here(&computer);
    assert_ne!(first.code, second.code);
    std::thread::sleep(Duration::from_millis(200));
    assert!(TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, first.port)), Duration::from_millis(500)).is_err());
    computer.sync_host_close();
}

#[test]
fn locking_the_vault_closes_the_window() {
    let (_b, computer) = core_with("Bilgisayardan", "https://bilgisayar.example/");
    let offer = open_here(&computer);
    let waiting = {
        let computer = computer.clone();
        std::thread::spawn(move || computer.sync_host_wait())
    };
    std::thread::sleep(Duration::from_millis(100));
    computer.lock();
    assert_eq!(code_of(waiting.join().unwrap()), "closed");
    assert!(TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, offer.port)), Duration::from_millis(500)).is_err());
}
