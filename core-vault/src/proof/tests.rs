use super::*;

const TAKEN: u64 = 1_796_722_200_000;

fn sealed() -> (String, Sealed) {
    let key = new_key().unwrap();
    let sealed = seal(&key, "https://example.com/a", "Başlık", TAKEN, b"sayfa", b"resim").unwrap();
    (key, sealed)
}

#[test]
fn an_untouched_proof_checks_out_and_names_its_signer() {
    let (key, sealed) = sealed();
    let read = check(&sealed.manifest, &sealed.signature, b"sayfa", b"resim").unwrap();
    assert_eq!((read.url.as_str(), read.title.as_str(), read.taken_ms), ("https://example.com/a", "Başlık", TAKEN));
    assert_eq!(read.public_key, public_of(&key).unwrap());
    assert_eq!(fingerprint(&read.public_key).len(), 19);
    assert!(!String::from_utf8_lossy(&sealed.manifest).contains(&key), "the private key is not in the proof");
}

#[test]
fn one_changed_byte_anywhere_fails() {
    let (_, sealed) = sealed();
    let ok = |m: &[u8], s: &str, a: &[u8], p: &[u8]| check(m, s, a, p).is_ok();
    assert!(!ok(&sealed.manifest, &sealed.signature, b"sayfA", b"resim"));
    assert!(!ok(&sealed.manifest, &sealed.signature, b"sayfa", b"resim "));
    let text = String::from_utf8(sealed.manifest.clone()).unwrap();
    assert!(!ok(text.replace("example.com", "example.org").as_bytes(), &sealed.signature, b"sayfa", b"resim"));
    let mut signature = sealed.signature.clone();
    signature.replace_range(0..1, if signature.starts_with('0') { "1" } else { "0" });
    assert!(!ok(&sealed.manifest, &signature, b"sayfa", b"resim"));
    assert!(!ok(&sealed.manifest, "é", b"sayfa", b"resim"));
}

#[test]
fn another_key_cannot_take_over_a_proof() {
    let (_, first) = sealed();
    let (_, second) = sealed();
    assert!(check(&first.manifest, &second.signature, b"sayfa", b"resim").is_err());
}

#[test]
fn the_time_is_written_in_utc() {
    assert_eq!(utc(0), "1970-01-01T00:00:00Z");
    assert_eq!(utc(951_827_696_000), "2000-02-29T12:34:56Z");
    assert_eq!(utc(TAKEN), "2026-12-08T09:30:00Z");
}
