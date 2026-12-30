//! Protections that need no settings screen: tracking identifiers are taken off
//! addresses, addresses imitating well-known sites are recognised, and file
//! names that hide what they run are refused. Everything is decided on the
//! device; nothing is looked up.

use crate::library::site_of;

// ───────────────────────────── tracking identifiers ─────────────────────────────

/// Click and campaign identifiers that mean the same on every site.
const TRACKING: [&str; 22] = [
    "fbclid", "gclid", "gclsrc", "dclid", "gbraid", "wbraid", "msclkid", "yclid", "twclid", "ttclid", "li_fat_id",
    "mc_cid", "mc_eid", "igshid", "_hsenc", "_hsmi", "mkt_tok", "vero_id", "oly_anon_id", "oly_enc_id", "_openstat",
    "gad_source",
];

fn is_tracking(host: &str, path: &str, key: &str) -> bool {
    let key = key.to_ascii_lowercase();
    if key.starts_with("utm_") || TRACKING.contains(&key.as_str()) {
        return true;
    }
    let on = |site: &str| host == site || host.strip_suffix(site).is_some_and(|p| p.ends_with('.'));
    match key.as_str() {
        // Share identifiers: ordinary parameter names elsewhere.
        "si" => on("youtube.com") || on("youtu.be") || on("spotify.com"),
        "igsh" => on("instagram.com"),
        "s" | "t" => (on("x.com") || on("twitter.com")) && path.contains("/status/"),
        _ => false,
    }
}

/// The address without its tracking identifiers, or `None` if it has none.
/// The other parameters keep their order and exact encoding.
pub fn clean_url(url: &str) -> Option<String> {
    clean_but(url, &[]).map(|(clean, _)| clean)
}

/// The same, sparing the parameters named in `keep`; and the names of those that went, as they were written.
fn clean_but(url: &str, keep: &[String]) -> Option<(String, Vec<String>)> {
    let parsed = url::Url::parse(url).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    let host = parsed.host_str()?;
    let query = parsed.query()?;
    let name = |pair: &str| pair.split('=').next().unwrap_or_default().to_string();
    let (gone, kept): (Vec<&str>, Vec<&str>) =
        query.split('&').partition(|pair| is_tracking(host, parsed.path(), &name(pair)) && !keep.contains(&name(pair)));
    if gone.is_empty() {
        return None;
    }
    let mut names: Vec<String> = Vec::new();
    for name in gone.into_iter().map(name) {
        if !names.contains(&name) {
            names.push(name);
        }
    }
    let mut out = parsed.clone();
    let kept = kept.join("&");
    out.set_query((!kept.is_empty()).then_some(kept.as_str()));
    Some((out.to_string(), names))
}

/// Words that mark an address as sealed, private to one person or part of a payment. Such an address can stop
/// working when anything is taken off it, so it is handed on as it is.
const SEALED_KEYS: [&str; 34] = [
    "sig", "signature", "sign", "hmac", "hash", "checksum", "digest", "token", "access_token", "id_token", "auth", "code", "state",
    "nonce", "key", "apikey", "api_key", "ticket", "session", "sessionid", "session_id", "sid", "invite", "invitation", "otp", "samlrequest",
    "samlresponse", "expires", "policy", "key-pair-id", "verify", "verification", "confirm", "payment_intent",
];
const SEALED_WORDS: [&str; 27] = [
    "pay", "payment", "payments", "checkout", "login", "signin", "signup", "register", "auth", "oauth", "oauth2", "sso", "saml", "invite", "invitation",
    "join", "verify", "confirm", "reset", "activate", "unsubscribe", "odeme", "giris", "uyelik", "davet", "dogrula", "onay",
];

fn sealed(url: &url::Url) -> bool {
    let key = |k: &str| {
        let k = k.to_ascii_lowercase();
        SEALED_KEYS.contains(&k.as_str()) || k.starts_with("x-amz-") || k.starts_with("x-goog-") || k.ends_with("_token") || k.ends_with("_sig")
    };
    let place = format!("{}/{}", url.host_str().unwrap_or_default(), url.path()).to_ascii_lowercase();
    url.query_pairs().any(|(k, _)| key(&k)) || place.split(|c: char| !c.is_ascii_alphanumeric()).any(|w| SEALED_WORDS.contains(&w))
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkState {
    /// Tracking identifiers were taken off.
    Cleaned,
    /// There were none.
    Plain,
    /// There were some, but the address might stop working without them.
    Kept,
}

/// An address to copy or share, what was done to it, and the parameters that were taken off. Those in `keep` stay.
pub fn link_to_share(url: &str, keep: &[String]) -> (String, LinkState, Vec<String>) {
    match clean_but(url, keep) {
        None => (url.to_string(), LinkState::Plain, Vec::new()),
        Some(_) if url::Url::parse(url).is_ok_and(|u| sealed(&u)) => (url.to_string(), LinkState::Kept, Vec::new()),
        Some((clean, names)) => (clean, LinkState::Cleaned, names),
    }
}

// ───────────────────────────── imitation addresses ─────────────────────────────

/// Sites whose imitations are worth stopping: money, identity, shopping.
const KNOWN: [&str; 44] = [
    "google.com", "youtube.com", "facebook.com", "instagram.com", "whatsapp.com", "twitter.com", "linkedin.com",
    "apple.com", "icloud.com", "microsoft.com", "live.com", "outlook.com", "amazon.com", "amazon.com.tr", "netflix.com",
    "spotify.com", "paypal.com", "github.com", "steampowered.com", "steamcommunity.com", "discord.com", "telegram.org",
    "binance.com", "coinbase.com", "btcturk.com", "paribu.com", "papara.com", "enpara.com", "turkiye.gov.tr",
    "ptt.gov.tr", "gib.gov.tr", "garantibbva.com.tr", "isbank.com.tr", "akbank.com", "yapikredi.com.tr",
    "ziraatbank.com.tr", "vakifbank.com.tr", "halkbank.com.tr", "denizbank.com", "qnb.com.tr", "trendyol.com",
    "hepsiburada.com", "sahibinden.com", "n11.com",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lookalike {
    /// The host as it reads on screen.
    pub shown: String,
    /// The well-known site it passes itself off as; `None` when only the alphabet gives it away.
    pub imitates: Option<&'static str>,
}

/// What a character looks like to a reader.
fn looks_like(c: char) -> char {
    match c {
        '0' => 'o',
        '1' => 'l',
        // Cyrillic
        'а' => 'a', 'в' => 'b', 'с' => 'c', 'ԁ' => 'd', 'е' => 'e', 'ё' => 'e', 'һ' => 'h', 'н' => 'h', 'і' => 'i',
        'ј' => 'j', 'к' => 'k', 'ӏ' => 'l', 'м' => 'm', 'о' => 'o', 'р' => 'p', 'ԛ' => 'q', 'ѕ' => 's', 'т' => 't',
        'ԝ' => 'w', 'х' => 'x', 'у' => 'y',
        // Greek
        'α' => 'a', 'ι' => 'i', 'κ' => 'k', 'ν' => 'v', 'ο' => 'o', 'ρ' => 'p', 'τ' => 't', 'υ' => 'u', 'χ' => 'x',
        // Armenian
        'օ' => 'o', 'ո' => 'n', 'ս' => 'u', 'հ' => 'h', 'ց' => 'g', 'զ' => 'q', 'յ' => 'j',
        // Latin letters with a dot below or a stroke
        'ḅ' => 'b', 'ḍ' => 'd', 'ḥ' => 'h', 'ḳ' => 'k', 'ḷ' | 'ł' => 'l', 'ṃ' => 'm', 'ṇ' => 'n', 'ṛ' => 'r', 'ṣ' => 's', 'ṭ' => 't',
        // Latin look-alikes and accents
        'ɑ' => 'a', 'ɡ' => 'g', 'ı' => 'i',
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ạ' => 'a',
        'è' | 'é' | 'ê' | 'ë' | 'ẹ' => 'e',
        'ì' | 'í' | 'î' | 'ï' | 'ị' => 'i',
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ọ' => 'o',
        'ù' | 'ú' | 'û' | 'ü' | 'ụ' => 'u',
        'ç' => 'c', 'ğ' => 'g', 'ñ' => 'n', 'ş' => 's',
        other => other,
    }
}

fn skeleton(domain: &str) -> String {
    domain.chars().map(looks_like).collect::<String>().replace("rn", "m").replace("vv", "w")
}

fn mixes_alphabets(label: &str) -> bool {
    let latin = label.chars().any(|c| c.is_ascii_alphabetic());
    // Greek, Cyrillic and Armenian blocks.
    let other = label.chars().any(|c| matches!(c, '\u{0370}'..='\u{058F}'));
    latin && other
}

/// A name written wholly in Cyrillic letters that each read as a Latin one,
/// under an ending in Latin letters: nothing on screen says it is not Latin.
/// (Under ".рф" or another Cyrillic ending the reader expects Cyrillic.)
fn passes_for_latin(shown: &str) -> bool {
    let mut labels: Vec<&str> = shown.split('.').collect();
    let Some(ending) = labels.pop() else { return false };
    ending.is_ascii()
        && labels.iter().any(|label| {
            let mut letters = label.chars().filter(|c| c.is_alphabetic()).peekable();
            letters.peek().is_some() && letters.all(|c| matches!(c, '\u{0400}'..='\u{052F}') && looks_like(c).is_ascii())
        })
}

/// Whether the address of `url` passes itself off as another site.
pub fn lookalike(url: &str) -> Option<Lookalike> {
    let parsed = url::Url::parse(url).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    let ascii = parsed.domain()?.trim_end_matches('.').to_ascii_lowercase();
    let site = site_of(url)?;
    if KNOWN.contains(&site.as_str()) {
        return None;
    }
    let shown = idna::domain_to_unicode(&ascii).0;
    let found = |imitates| Some(Lookalike { shown: shown.clone(), imitates });

    // "paypal.com.account-check.example": the familiar name is only a subdomain.
    if let Some(known) = KNOWN.iter().find(|k| ascii.starts_with(&format!("{k}.")) || ascii.contains(&format!(".{k}."))) {
        return found(Some(*known));
    }
    let shown_site = idna::domain_to_unicode(site.trim_end_matches('.')).0;
    let reads = skeleton(&shown_site);
    if let Some(known) = KNOWN.iter().find(|k| reads == **k && shown_site != **k) {
        return found(Some(*known));
    }
    if shown.split('.').any(mixes_alphabets) || passes_for_latin(&shown) {
        return found(None);
    }
    None
}

// ───────────────────────────── deceptive file names ─────────────────────────────

const RUNS: [&str; 20] = [
    "exe", "scr", "com", "bat", "cmd", "pif", "msi", "vbs", "vbe", "js", "jse", "wsf", "wsh", "ps1", "hta", "cpl",
    "jar", "lnk", "reg", "msc",
];
const LOOKS_HARMLESS: [&str; 20] = [
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "rtf", "csv", "jpg", "jpeg", "png", "gif", "webp",
    "mp3", "mp4", "avi", "mkv", "zip",
];

/// A name made to look like a document while it runs as a program
/// (`fatura.pdf.exe`, or text-direction characters that reverse the extension).
pub fn deceptive_file_name(name: &str) -> bool {
    if name.chars().any(|c| matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')) {
        return true;
    }
    let lower = name.to_ascii_lowercase();
    let mut parts = lower.trim_end_matches([' ', '.']).rsplit('.');
    let (Some(last), Some(before), Some(_stem)) = (parts.next(), parts.next(), parts.next()) else {
        return false;
    };
    RUNS.contains(&last.trim()) && LOOKS_HARMLESS.contains(&before.trim())
}

/// IBAN check digits (ISO 7064, mod 97).
fn iban_ok(s: &str) -> bool {
    let b = s.as_bytes();
    if !(15..=34).contains(&b.len()) || !b[..2].iter().all(u8::is_ascii_uppercase) || !b[2..4].iter().all(u8::is_ascii_digit) {
        return false;
    }
    let mut rest = 0u32;
    for c in b[4..].iter().chain(&b[..4]) {
        rest = match c {
            b'0'..=b'9' => (rest * 10 + u32::from(c - b'0')) % 97,
            b'A'..=b'Z' => (rest * 100 + u32::from(c - b'A' + 10)) % 97,
            _ => return false,
        };
    }
    rest == 1
}

/// What kind of payment destination a copied text is, if it is one: the things
/// clipboard-swapping malware replaces.
pub fn payment_address(text: &str) -> Option<&'static str> {
    let t = text.trim();
    if t.len() > 100 {
        return None;
    }
    let base58 = |s: &str| s.bytes().all(|c| c.is_ascii_alphanumeric() && !matches!(c, b'0' | b'O' | b'I' | b'l'));
    if let Some(rest) = t.strip_prefix("0x") {
        return (rest.len() == 40 && rest.bytes().all(|c| c.is_ascii_hexdigit())).then_some("ethereum");
    }
    if let Some(rest) = t.strip_prefix("bc1") {
        return ((25..=62).contains(&rest.len()) && rest.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit()))
            .then_some("bitcoin");
    }
    if (26..=35).contains(&t.len()) && t.starts_with(['1', '3']) && base58(t) {
        return Some("bitcoin");
    }
    if t.len() == 34 && t.starts_with('T') && base58(t) {
        return Some("tron");
    }
    let compact: String = t.chars().filter(|c| *c != ' ').collect();
    iban_ok(&compact).then_some("iban")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracking_identifiers_are_removed_and_the_rest_is_untouched() {
        let clean = |u| clean_url(u);
        assert_eq!(
            clean("https://shop.example/p?id=7&utm_source=a&UTM_Medium=b&q=%C5%9F+x&fbclid=z#sec").as_deref(),
            Some("https://shop.example/p?id=7&q=%C5%9F+x#sec")
        );
        assert_eq!(clean("https://a.example/?gclid=1").as_deref(), Some("https://a.example/"));
        assert_eq!(clean("https://youtu.be/abc?si=XYZ&t=10").as_deref(), Some("https://youtu.be/abc?t=10"));
        assert_eq!(
            clean("https://x.com/u/status/1?s=20&t=abc").as_deref(),
            Some("https://x.com/u/status/1")
        );
        for untouched in [
            "https://a.example/?si=5&s=1&t=2",
            "https://x.com/search?s=1",
            "https://a.example/path?q=utm_source",
            "https://a.example/",
            "file:///x?utm_a=1",
            "nonsense",
        ] {
            assert_eq!(clean(untouched), None, "{untouched}");
        }
        // Cleaning a cleaned address changes nothing.
        let once = clean("https://a.example/?a=1&utm_x=2").unwrap();
        assert_eq!(clean(&once), None);
    }

    #[test]
    fn a_link_that_could_break_is_shared_as_it_is() {
        let mixed = "https://shop.example/p?UTM_source=a&id=%C3%A7&fbclid=1&b=2&fbclid=3#x";
        assert_eq!(link_to_share(mixed, &[]), ("https://shop.example/p?id=%C3%A7&b=2#x".into(), LinkState::Cleaned, vec!["UTM_source".into(), "fbclid".into()]));
        assert_eq!(link_to_share(mixed, &["fbclid".into()]).0, "https://shop.example/p?id=%C3%A7&fbclid=1&b=2&fbclid=3#x");
        assert_eq!(link_to_share(mixed, &["fbclid".into(), "UTM_source".into()]), (mixed.into(), LinkState::Plain, vec![]));
        assert_eq!(link_to_share("https://shop.example/p?id=7", &[]).1, LinkState::Plain);
        assert_eq!(link_to_share("https://shop.example/paylasim?utm_source=a", &[]).1, LinkState::Cleaned, "a word inside another one is not that word");
        for risky in [
            "https://files.example/a.zip?X-Amz-Signature=1&utm_source=a",
            "https://a.example/x?Signature=1&Expires=2&gclid=3",
            "https://shop.example/checkout/7?fbclid=1",
            "https://login.example/?utm_source=a",
            "https://a.example/davet/abc?utm_source=a",
            "https://a.example/?reset_token=1&utm_source=a",
        ] {
            assert_eq!(link_to_share(risky, &[]), (risky.to_string(), LinkState::Kept, vec![]));
        }
    }

    #[test]
    fn imitations_of_known_sites_are_recognised() {
        let imitated = |u: &str| lookalike(u).and_then(|l| l.imitates);
        assert_eq!(imitated("https://paypa1.com/login"), Some("paypal.com"));
        assert_eq!(imitated("https://www.g00gle.com/"), Some("google.com"));
        assert_eq!(imitated("https://rnicrosoft.com/"), Some("microsoft.com"));
        assert_eq!(imitated("https://аррӏе.com/"), Some("apple.com"), "all Cyrillic");
        assert_eq!(imitated("https://xn--pple-43d.com/"), Some("apple.com"), "punycode");
        assert_eq!(imitated("https://paypal.com.secure-check.example/"), Some("paypal.com"));
        assert_eq!(imitated("https://login.garantibbva.com.tr.evil.example/"), Some("garantibbva.com.tr"));
        let mixed = lookalike("https://exаmple.org/").expect("one Cyrillic letter in a Latin word");
        assert_eq!(mixed.imitates, None);
        assert_eq!(mixed.shown, "exаmple.org");
    }

    #[test]
    fn whole_script_and_rarer_look_alikes_are_recognised() {
        let imitated = |u: &str| lookalike(u).and_then(|l| l.imitates);
        assert_eq!(imitated("https://ρττ.gov.tr/"), Some("ptt.gov.tr"), "all Greek");
        assert_eq!(imitated("https://gօօgle.com/"), Some("google.com"), "Armenian");
        assert_eq!(imitated("https://appḷe.com/"), Some("apple.com"), "a dot below");
        assert_eq!(imitated("https://paypał.com/"), Some("paypal.com"), "a stroke");
        // Not on the list, but nothing in the name says it is not Latin.
        for spoof in ["https://сосо.com/", "https://www.расе.org/"] {
            assert_eq!(lookalike(spoof).expect(spoof).imitates, None);
        }
        for ok in ["https://почта.com/", "https://мама.рф/", "https://сосо.рф/", "https://ζωή.gr/", "https://łódź.pl/"] {
            assert_eq!(lookalike(ok), None, "{ok}");
        }
    }

    #[test]
    fn real_and_unrelated_addresses_are_left_alone() {
        for ok in [
            "https://paypal.com/",
            "https://www.paypal.com/",
            "https://accounts.google.com/",
            "https://www.garantibbva.com.tr/",
            "https://example.org/",
            "https://türkçe.com.tr/",
            "https://почта.рф/",
            "https://modern.com/",
            "https://nll.com/",
            "http://127.0.0.1:8080/",
            "http://localhost/",
            "about:blank",
        ] {
            assert_eq!(lookalike(ok), None, "{ok}");
        }
    }

    #[test]
    fn double_extensions_and_reversed_names_are_deceptive() {
        for bad in ["fatura.pdf.exe", "Tatil.JPG.scr", "rapor.docx   .bat", "a.mp4.lnk.", "gpj.\u{202E}exe.scr", "x\u{202E}fdp.exe"] {
            assert!(deceptive_file_name(bad), "{bad:?}");
        }
        for ok in ["setup.exe", "kuzgun-1.0.0.msi", "photo.jpg", "archive.tar.gz", "notes.v2.txt", "app.min.js", ""] {
            assert!(!deceptive_file_name(ok), "{ok:?}");
        }
    }

    #[test]
    fn payment_destinations_are_recognised_by_kind() {
        for (text, kind) in [
            ("1BoatSLRHtKNngkdXEeobR76b53LETtpyT", "bitcoin"),
            ("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", "bitcoin"),
            ("0x52908400098527886E0F7030069857D2E4169EE7", "ethereum"),
            ("TJRabPrwbZy45sbavfcjinPJC18kjpRTv8", "tron"),
            (" TR33 0006 1005 1978 6457 8413 26 ", "iban"),
            ("DE89370400440532013000", "iban"),
        ] {
            assert_eq!(payment_address(text), Some(kind), "{text}");
        }
        for text in ["TR330006100519786457841327", "merhaba", "0x1234", "1234567890123456789012345678", "https://a.example/0x52908400098527886E0F7030069857D2E4169EE7"] {
            assert_eq!(payment_address(text), None, "{text}");
        }
    }
}
