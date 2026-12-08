//! Turning a question in everyday words into what to look for and when.

const DAY: u64 = 86_400_000;

/// A letter as search sees it: lower case without marks. Always one character for
/// one character, so a position found here is the same position in the page.
fn fold_char(c: char) -> char {
    match c.to_lowercase().next().unwrap_or(c) {
        'ç' => 'c',
        'ğ' => 'g',
        'ı' => 'i',
        'ş' => 's',
        'á' | 'à' | 'â' | 'ã' | 'ä' | 'å' => 'a',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'í' | 'ì' | 'î' | 'ï' => 'i',
        'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
        'ú' | 'ù' | 'û' | 'ü' => 'u',
        'ñ' => 'n',
        'ё' => 'е',
        other => other,
    }
}

pub fn fold(text: &str) -> String {
    text.chars().map(fold_char).collect()
}

pub struct Query {
    /// Folded word beginnings.
    pub terms: Vec<String>,
    /// Seen at or after this.
    pub from_ms: u64,
    /// Seen before this.
    pub to_ms: u64,
}

#[derive(Clone, Copy)]
enum When {
    Today,
    Yesterday,
    ThisWeek,
    LastWeek,
}

/// Folded, as the question is.
const TIMES: [(&str, When); 24] = [
    ("bugun", When::Today),
    ("today", When::Today),
    ("heute", When::Today),
    ("сегодня", When::Today),
    ("hoy", When::Today),
    ("aujourd hui", When::Today),
    ("dun", When::Yesterday),
    ("yesterday", When::Yesterday),
    ("gestern", When::Yesterday),
    ("вчера", When::Yesterday),
    ("ayer", When::Yesterday),
    ("hier", When::Yesterday),
    ("gecen hafta", When::LastWeek),
    ("last week", When::LastWeek),
    ("letzte woche", When::LastWeek),
    ("на прошлои неделе", When::LastWeek),
    ("la semana pasada", When::LastWeek),
    ("la semaine derniere", When::LastWeek),
    ("bu hafta", When::ThisWeek),
    ("this week", When::ThisWeek),
    ("diese woche", When::ThisWeek),
    ("на этои неделе", When::ThisWeek),
    ("esta semana", When::ThisWeek),
    ("cette semaine", When::ThisWeek),
];

/// Words that say nothing about the page.
const FILLER: &str = " \
 bir bu su ve ile ya da de mi ne nedir neydi hangi icin gibi olan hakkinda ilgili uzerine \
 okudugum okuduklarim baktigim gordugum actigim sayfa sayfayi sayfalar yazi yaziyi yazisi makale makaleyi \
 the an a of on in to and or for with about that this which what was i my read saw seen visited page article \
 der die das ein eine einen uber und oder ich habe gelesen gesehen seite artikel was den dem \
 о об про и в во на я что который читал видел статья статью страница страницу мои \
 el la los las un una unos sobre de del que y o lei visto pagina articulo he mi \
 le les une des sur que et ou j ai lu vu page cette qui mon ";

pub fn parse_query(text: &str, now_ms: u64, utc_offset_min: i32) -> Query {
    // Only letters and digits survive, so nothing typed can act on the engine.
    let spoken: String = fold(text).chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    let mut spoken = format!(" {} ", spoken.split_whitespace().collect::<Vec<_>>().join(" "));

    let offset = i64::from(utc_offset_min) * 60_000;
    let local = now_ms.saturating_add_signed(offset);
    let midnight = (local - local % DAY).saturating_add_signed(-offset);
    // 1970-01-01 was a Thursday; weeks start on Monday.
    let monday = midnight.saturating_sub((local / DAY + 3) % 7 * DAY);
    let (mut from_ms, mut to_ms) = (0, u64::MAX);
    for (phrase, when) in TIMES {
        let needle = format!(" {phrase} ");
        // `fold` leaves `й` alone, but the phrases above are written without it.
        let flat = spoken.replace('й', "и");
        let Some(at) = flat.find(&needle) else { continue };
        // Both letters are two bytes long, so positions agree.
        spoken.replace_range(at..at + needle.len(), " ");
        (from_ms, to_ms) = match when {
            When::Today => (midnight, u64::MAX),
            When::Yesterday => (midnight - DAY, midnight),
            When::ThisWeek => (monday, u64::MAX),
            When::LastWeek => (monday - 7 * DAY, monday),
        };
        break;
    }

    let mut terms: Vec<String> = Vec::new();
    for word in spoken.split_whitespace() {
        let length = word.chars().count();
        if length < 2 || FILLER.split_whitespace().any(|f| f == word) {
            continue;
        }
        // Endings are cut off long words: "fiyatları" also finds "fiyat".
        let keep = if length > 5 { length.saturating_sub(4).max(5) } else { length };
        let term: String = word.chars().take(keep).collect();
        if !terms.contains(&term) && terms.len() < 12 {
            terms.push(term);
        }
    }
    Query { terms, from_ms, to_ms }
}

/// Whether a page has something worth finding again.
pub fn worth_keeping(url: &str, text: &str) -> bool {
    let Ok(address) = url::Url::parse(url) else { return false };
    if !matches!(address.scheme(), "http" | "https" | "file") {
        return false;
    }
    let host = address.host_str().unwrap_or_default();
    let engine = ["google.", "bing.", "duckduckgo.", "yandex.", "search.brave.", "startpage."]
        .iter()
        .any(|name| host.starts_with(name) || host.contains(&format!(".{name}")));
    let results = engine && (address.path().starts_with("/search") || address.query_pairs().any(|(k, _)| k == "q" || k == "text"));
    !results && text.chars().take(600).count() == 600
}
