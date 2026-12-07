//! A made-up identity for forms that insist on one. The same site always gets the
//! same person, so signing in again later still matches; different sites cannot
//! link them to each other.

use serde::Serialize;

const FIRST: [&str; 24] = [
    "Deniz", "Ege", "Derya", "Umut", "Evren", "Özgür", "Güneş", "Yağmur", "Toprak", "Bilge", "Nehir", "Aras",
    "Duru", "Kuzey", "Mavi", "Doğa", "Ekin", "Rüzgar", "Çınar", "İlkim", "Özge", "Barış", "Sezer", "Yücel",
];
const LAST: [&str; 24] = [
    "Yılmaz", "Kaya", "Demir", "Şahin", "Çelik", "Yıldız", "Aydın", "Öztürk", "Arslan", "Doğan", "Kılıç", "Aslan",
    "Çetin", "Kara", "Koç", "Kurt", "Özkan", "Şimşek", "Polat", "Korkmaz", "Güler", "Aksoy", "Tekin", "Bulut",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Persona {
    pub first: String,
    pub last: String,
    pub username: String,
    /// `.invalid` never delivers: no real mailbox is made up by accident.
    pub email: String,
    pub phone: String,
}

fn latin(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            'ç' | 'Ç' => 'c',
            'ğ' | 'Ğ' => 'g',
            'ı' | 'İ' => 'i',
            'ö' | 'Ö' => 'o',
            'ş' | 'Ş' => 's',
            'ü' | 'Ü' => 'u',
            c => c.to_ascii_lowercase(),
        })
        .collect()
}

/// `seed` is the vault's own random number; `site` the address the form is on.
pub fn persona(seed: u32, site: &str) -> Persona {
    let hash = blake3::keyed_hash(&blake3::derive_key("kuzgun persona 1", &seed.to_le_bytes()), site.as_bytes());
    let b = hash.as_bytes();
    let first = FIRST[b[0] as usize % FIRST.len()];
    let last = LAST[b[1] as usize % LAST.len()];
    let number = u16::from_le_bytes([b[2], b[3]]) % 9000 + 1000;
    let username = format!("{}.{}{number}", latin(first), latin(last));
    let digits = u32::from_le_bytes([b[4], b[5], b[6], b[7]]) % 10_000;
    Persona {
        first: first.into(),
        last: last.into(),
        email: format!("{username}@kuzgun.invalid"),
        username,
        // 0500 is not a mobile range any operator uses.
        phone: format!("0500000{digits:04}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stays_the_same_per_site_and_differs_between_sites() {
        let a = persona(7, "https://a.example");
        assert_eq!(a, persona(7, "https://a.example"));
        assert_ne!(a, persona(7, "https://b.example"));
        assert_ne!(a, persona(8, "https://a.example"));
        assert!(a.email.is_ascii() && a.email.ends_with("@kuzgun.invalid"), "{}", a.email);
        assert_eq!(a.phone.len(), 11);
    }
}
