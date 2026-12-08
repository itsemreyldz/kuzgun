use super::*;

const ARTICLE: &str = r#"<!doctype html><html><head><title>Güneş Enerjisi &amp; Gelecek</title>
    <style>.x{color:red}</style><script>var secret = "do not leak this sentence appears in script.";</script></head>
    <body><nav>Ana Sayfa Haberler İletişim</nav>
    <article><h1>Güneş enerjisi yükseliyor</h1>
    <p>Güneş enerjisi santralleri dünyada elektrik üretiminin en hızlı büyüyen kaynağı haline geldi. Güneş paneli maliyetleri son on yılda belirgin biçimde düştü.</p>
    <p>Uzmanlara göre güneş enerjisi yatırımları önümüzdeki yıllarda da artarak devam edecek. Panel verimliliği her yıl biraz daha iyileşiyor.</p>
    <p>Kısa cümle.</p>
    <p>Depolama teknolojileri gelişince güneş enerjisinin geceleri de kullanılabilmesi mümkün olacak &mdash; bu da şebeke dengesini değiştirecek.</p>
    </article><footer>Telif hakkı saklıdır.</footer></body></html>"#;

#[test]
fn html_is_reduced_to_text_without_scripts_or_styles() {
    let (title, text) = html_to_text(ARTICLE);
    assert_eq!(title.as_deref(), Some("Güneş Enerjisi & Gelecek"));
    assert!(text.contains("Güneş enerjisi santralleri"));
    assert!(!text.contains("secret") && !text.contains("color:red"));
    assert!(text.contains("— bu da şebeke"), "entities decoded: {text}");
    assert!(text.lines().count() >= 5, "block tags become line breaks");
}

#[test]
fn summary_selects_on_topic_sentences_in_original_order() {
    let s = summarize_html(ARTICLE, 2);
    assert_eq!(s.sentences.len(), 2);
    assert!(s.sentences.iter().all(|x| x.to_lowercase().contains("güneş")));
    let (_, text) = html_to_text(ARTICLE);
    let pos: Vec<usize> = s.sentences.iter().map(|x| text.find(x.as_str()).unwrap()).collect();
    assert!(pos.windows(2).all(|w| w[0] < w[1]), "order preserved");
    assert!(s.word_count > 40);
    assert!(!s.sentences.iter().any(|x| x == "Kısa cümle."), "too-short sentences are ignored");
}

#[test]
fn duplicates_are_not_repeated() {
    let t = "Rust is a systems language focused on safety and speed for everyone. \
             Rust is a systems language focused on safety and speed for everyone. \
             Cargo manages dependencies and builds for Rust projects across many platforms.";
    let s = summarize_text(t, 3);
    assert_eq!(s.len(), 2);
}

#[test]
fn degenerate_inputs_never_panic() {
    for html in ["", "<", "<<<>>>", "<p", "<script>never closed", "<!-- unterminated", "&", "&#xZZ; &#99999999; &;",
                 "<title>x", "<p>ünï©ode 日本語。これは文です。</p>", "\u{0}\u{1}"] {
        let _ = summarize_html(html, 3);
    }
    assert!(summarize_text("", 3).is_empty());
    assert!(summarize_text("no terminal punctuation here but it is long enough to count", 0).is_empty());
    assert_eq!(summarize_html("<p>Hello</p>", 3).sentences.len(), 0);
}

#[cfg(feature = "http")]
#[test]
fn fetch_summary_refuses_before_any_network_io() {
    use crate::shield::Shield;
    let shield = Shield::new_empty();
    shield.hot_reload("||blocked.example^$document\n").unwrap();
    let code = |u: &str| fetch_summary(u, &shield, 3).unwrap_err().code();
    assert_eq!(code("not a url"), "invalid_input");
    assert_eq!(code("http://plain.example/"), "invalid_input", "https only");
    assert_eq!(code("file:///etc/passwd"), "invalid_input");
    assert_eq!(code("https://blocked.example/a"), "blocked");
}

#[test]
fn entities_decode_correctly() {
    assert_eq!(decode_text("a &amp; b &lt;c&gt; &#65;&#x42; &unknown; &"), "a & b <c> AB &unknown; &");
}

#[test]
fn decimals_do_not_split_sentences() {
    let s = split_sentences("Pi is roughly 3.14159 in value. Next one starts here.");
    assert_eq!(s.len(), 2);
    assert!(s[0].contains("3.14159"));
}

#[test]
fn menus_and_footers_are_left_out_and_links_keep_their_spaces() {
    let html = "<body><header>Üst</header><nav><a>Gündem</a></nav><div><a>Hakkında</a><a>Basın</a></div><aside>Reklam</aside><footer>Telif</footer><button>Paylaş</button></body>";
    assert_eq!(html_to_text(html).1, "Hakkında Basın");
}

fn extract(kind: &str) -> Extract {
    Extract { kind: kind.into(), title: "Başlık".into(), ..Default::default() }
}

#[test]
fn a_page_with_too_little_to_say_gets_no_summary() {
    let s = summarize_extract(Extract { text: "Hakkında Basın Telif hakkı İletişim İçerik üreticileri Reklam Geliştiriciler.".into(), ..extract("article") }, 4);
    assert!(s.sentences.is_empty());
    assert_eq!(s.title.as_deref(), Some("Başlık"));
    assert_eq!(s.kind, "article");
    assert_eq!(s.channel, None);
}

#[test]
fn a_video_is_summarised_from_its_captions_and_description() {
    // Automatic captions have no punctuation at all.
    let transcript = "kuzgunlar alet kullanmayı birbirlerinden öğrenir ve bunu yıllarca hatırlar ".repeat(12);
    let s = summarize_extract(
        Extract { channel: "Kuş Kanalı".into(), transcript, description: "Kuzgun zekâsı üzerine kısa bir anlatım.".into(), ..extract("video") },
        3,
    );
    assert_eq!(s.kind, "video");
    assert_eq!(s.channel.as_deref(), Some("Kuş Kanalı"));
    assert!(!s.sentences.is_empty() && s.sentences.len() <= 3);
    assert!(s.sentences.iter().all(|x| x.split_whitespace().count() <= 40), "{:?}", s.sentences);
    assert!(s.word_count >= 40);
}

#[test]
fn what_a_page_sends_is_bounded() {
    let s = summarize_extract(Extract { text: "uzun bir cümle burada duruyor. ".repeat(40_000), title: "x".repeat(5000), ..extract("evil") }, 3);
    assert_eq!(s.kind, "article");
    assert!(s.title.unwrap().chars().count() <= 300);
    assert!(s.word_count <= MAX_TEXT_CHARS / 4);
}

const NOTICE: &str = "Başvurular 12 Mart 2027 tarihinde sona eriyor. \
    Burs miktarı aylık 4.500 TL olarak açıklandı. \
    Dikkat: eksik belgeyle yapılan başvurular kabul edilmez. \
    Kampüs bahçesi bahar aylarında oldukça güzel görünür. \
    You must not share your password with anyone. \
    Die Frist endet für alle Studierenden am Freitag. \
    Öğrenciler kütüphaneyi gün boyunca rahatça kullanabilir.";

fn notice() -> PageSummary {
    summarize_html(&format!("<p>{NOTICE}</p><p>{}</p>", "Ek bilgi için okul sitesine bakabilirsiniz. ".repeat(5)), 3)
}

#[test]
fn figures_and_dates_are_listed_apart_in_page_order() {
    let s = notice();
    assert_eq!(s.figures.len(), 2, "{:?}", s.figures);
    assert!(s.figures[0].contains("12 Mart 2027") && s.figures[1].contains("4.500 TL"));
    assert_eq!(s.sentences.len(), 3);
}

#[test]
fn warnings_conditions_and_deadlines_are_found_in_several_languages() {
    let all = notice().critical.join(" | ");
    assert!(all.contains("Dikkat") && all.contains("must not") && all.contains("Frist"), "{all}");
    assert!(!all.contains("bahçesi") && !all.contains("kütüphaneyi"), "{all}");
}

#[test]
fn highlights_are_bounded_and_empty_for_a_thin_page() {
    let many: String = (0..40).map(|i| format!("Uyarı numarası {i} için son tarih {i} Mart olarak belirlendi. ")).collect();
    let s = summarize_html(&format!("<p>{many}</p>"), 3);
    assert_eq!((s.figures.len(), s.critical.len()), (8, 8));
    let thin = summarize_html("<p>Uyarı: 3 Mart.</p>", 3);
    assert!(thin.figures.is_empty() && thin.critical.is_empty());
}
