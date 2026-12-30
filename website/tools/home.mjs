// The front page in Turkish and English. Every sentence stands next to its translation, so neither can be forgotten.
import { escape, REPO } from './frame.mjs';

const SHOT = { w: 2880, h: 1800 };
const LOOKS = [
  ['porcelain', 'light', 'Porselen', 'Porcelain', '#FAF9F4', '#394BA8'],
  ['glacier', 'light', 'Buzul', 'Glacier', '#EDF8FB', '#07698E'],
  ['lavender', 'light', 'Lavanta', 'Lavender', '#F6F4FF', '#6A48B9'],
  ['champagne', 'light', 'Şampanya', 'Champagne', '#FBF5EB', '#844B07'],
  ['rose_quartz', 'light', 'Pembe kuvars', 'Rose quartz', '#FEF2F4', '#A13155'],
  ['graphite', 'dark', 'Grafit', 'Graphite', '#17181B', '#86A6FF'],
  ['midnight', 'dark', 'Gece yarısı', 'Midnight', '#121625', '#BFCBFF'],
  ['ocean', 'dark', 'Okyanus', 'Ocean', '#041D26', '#56D2DF'],
  ['forest', 'dark', 'Orman', 'Forest', '#0E1A13', '#6FD395'],
  ['obsidian', 'dark', 'Obsidyen', 'Obsidian', '#08090A', '#C9CDD8'],
  ['titanium', 'dark', 'Titanyum', 'Titanium', '#2E2B28', '#DBB68D'],
];
const SCENES = [
  ['snow', 'Kar', 'Snow'],
  ['rain', 'Yağmur', 'Rain'],
  ['sakura', 'Sakura', 'Sakura'],
  ['aurora', 'Aurora', 'Aurora'],
];
export const GALLERY = ['page', 'shield', 'private', 'xray', 'draw', 'themes', 'atmosphere-panel', 'settings-vault'];

export function home(lang, release) {
  const t = (tr, en) => (lang === 'tr' ? tr : en);
  const up = lang === 'tr' ? '' : '../';
  const file = (name, look, w = 1600) => `${up}assets/shots/${lang}-${look}/${name}-${w}.webp`;
  const set = (name, look, widths) => widths.map((w) => `${file(name, look, w)} ${w}w`).join(', ');
  /** A picture that wears the look of the page. */
  const pic = (name, alt, { sizes = '(min-width: 1280px) 1200px, 94vw', eager = false, widths = [960, 1600] } = {}) =>
    `<picture><source data-look="dark" media="(prefers-color-scheme: dark)" srcset="${set(name, 'dark', widths)}" sizes="${sizes}"><img src="${file(name, 'light')}" srcset="${set(name, 'light', widths)}" sizes="${sizes}" width="${SHOT.w}" height="${SHOT.h}" alt="${escape(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></picture>`;
  const day = new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${release.date}T00:00:00Z`));
  const mb = (n) => `${new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n / 1048576)} MB`;
  const at = (name) => `${REPO}/releases/download/v${release.version}/${name}`;
  const of = (kind) => release.files.find((f) => f.kind === kind);
  const out = release.lykia;
  // What 3.1.0 brought is told once 3.1.0 is what the page hands out.
  const [major, minor, patch] = release.version.split('.').map(Number);
  const foundation = major > 3 || (major === 3 && minor >= 1);
  const lighter = major > 3 || (major === 3 && minor >= 2);
  const steady = major > 3 || (major === 3 && (minor > 2 || (minor === 2 && patch >= 1)));
  const product = out ? 'KUZGUN Lykia' : `KUZGUN ${release.version}`;

  const captions = {
    page: [t('Sayfa', 'A page'), t('Sekmeler, adres alanı ve sayfa tek satırlık çubuğun altında.', 'Tabs, address field and page under a single row.')],
    shield: [t('Kalkan', 'Shield'), t('Bulunduğun sitede neyin durdurulduğu ve o siteye özel ayarlar.', 'What was stopped on this site, and the settings for it alone.')],
    private: [t('Gizli sekme', 'Private tab'), t('Geçmişe ve oturuma yazılmaz; sekme şeridinde ayrı renkle durur.', 'Not written to history or the session, and coloured apart in the tab strip.')],
    xray: ['X-Ray', t('Sayfanın geçen ve durdurulan isteklerini türüne göre canlı gösterir.', 'Shows the requests a page makes, let through or stopped, as they happen.')],
    draw: [t('Çizim ve karartma', 'Drawing and redaction'), t('Karartılan yer dışa aktarılan dosyada bulunmaz; üstüne kutu çizilmez.', 'What you redact is gone from the exported file, not covered by a box.')],
    themes: [t('Tema Stüdyosu', 'Theme Studio'), t('Renk, köşe, yoğunluk, yazı boyutu ve hareket.', 'Colour, corners, density, text size and motion.')],
    'atmosphere-panel': [t('Yeni sekmeyi düzenle', 'Edit the new tab'), t('Duvar kâğıdı, ortam ve görünen bölümler aynı yerde.', 'Wallpaper, atmosphere and visible sections in one place.')],
    'settings-vault': [t('Kasa ayarları', 'Vault settings'), t('Yedek, kurtarma parçaları ve otomatik kilit.', 'Backup, recovery shares and automatic lock.')],
  };

  const row = (kind, name, note) => {
    const f = of(kind);
    return f ? `<li><div><h3>${name}</h3><p>${note}</p></div><a class="button" href="${at(f.name)}">${t('İndir', 'Download')}<span class="size">${mb(f.size)}</span></a><p class="hash"><span>SHA-256</span> <code>${f.sha256}</code></p></li>` : '';
  };
  const faq = (q, ...a) => `<details><summary>${q}</summary>${a.map((x) => `<p>${x}</p>`).join('')}</details>`;

  return `<section class="hero">
<h1>${t('Alan senin.', 'The space is yours.')}</h1>
<p class="lead">${t('Windows için açık kaynaklı tarayıcı. Düzenini sen seçersin, kasan kendi cihazında kalır.', 'An open-source browser for Windows. You choose the layout, and your vault stays on your own device.')}</p>
<p class="actions">${out
    ? `<a class="button primary" href="#indir">${t('KUZGUN Lykia’yı indir', 'Download KUZGUN Lykia')}</a><a class="button" href="#yenilikler">${t('Yenilikleri gör', 'See what’s new')}</a>`
    : `<a class="button primary" href="#indir">${t('Kararlı sürümü indir', 'Download the stable version')}</a><a class="button" href="#yenilikler">${t('Lykia ön izlemesini keşfet', 'Explore the Lykia preview')}</a>`}</p>
<p class="quiet">${t('Windows 10 ve 11, 64 bit. Ücretsiz ve açık kaynak.', 'Windows 10 and 11, 64-bit. Free and open source.')}</p>
<figure class="stage">${pic('hero', t('KUZGUN Lykia’nın yeni sekmesi: tek satırlık çubuk, ortada arama alanı, arkada Lykia kıyısı çizimi', 'The new tab of KUZGUN Lykia: a single row at the top, a search field in the middle and a drawing of the Lycian coast behind it'), { eager: true, widths: [960, 1600, 2400] })}
<figcaption>${out ? t('KUZGUN Lykia, yeni sekme.', 'KUZGUN Lykia, the new tab.') : t('Görüntüler yayına hazırlanan KUZGUN Lykia’dan. Bugün indirilen kararlı sürüm farklı görünür.', 'Pictures are of KUZGUN Lykia, which is being prepared for release. The stable version you can download today looks different.')} ${t('İçindeki sayfalar bu tanıtım için yazılmış örneklerdir.', 'The pages in them are samples written for this site.')}</figcaption></figure>
</section>

<section id="ozellikler" class="story tabs-story" aria-labelledby="h-tabs">
<div class="words"><h2 id="h-tabs">${t('İki sayfa, tek pencere', 'Two pages, one window')}</h2>
<p>${t('Birlikte açtığın sekmeleri bir ada topla, ikisini yan yana koy. Grubun kasanı kilitleyip açtıktan sonra da yerindedir.', 'Gather the tabs you use together under one name and put two of them side by side. The group is still there after you lock the vault and open it again.')}</p>
<ul class="plain"><li>${t('İş, kişisel ve alışveriş için ayrı oturumlar', 'Separate sessions for work, personal and shopping')}</li><li>${t('Uyuyan sekmeler ve sayfa ön izlemesi', 'Sleeping tabs and page previews')}</li><li>${t('Dikey ya da yatay sekme şeridi', 'Tabs across the top or down the side')}</li></ul></div>
<figure>${pic('split', t('Yan yana iki sayfa: solda yürüyüş yazısı, sağda yemek tarifi; sekmeler Gezi grubunda', 'Two pages side by side, a walking story and a recipe, with their tabs in a group called Trip'))}</figure>
</section>

<section class="story side" aria-labelledby="h-shield">
<figure class="crop crop-shield">${pic('shield', t('Kalkan kartı: sitenin adı, koruma durumu ve durdurulan istek sayısı', 'The Shield card: the name of the site, its protection and how many requests were stopped'), { sizes: '(min-width: 900px) 1200px, 180vw' })}</figure>
<div class="words"><h2 id="h-shield">${t('Kim izliyor, tek bakışta', 'See who is watching')}</h2>
<p>${t('Kalkan açık gelir. Listesindeki reklam ve izleyici isteklerini, cihazından çıkmadan durdurur ve kaçını durdurduğunu adres alanında söyler.', 'Shield is on from the start. It stops the ad and tracker requests on its list before they leave your device, and the address field tells you how many.')}</p>
<p>${t('Bir site bozulursa yalnız o site için gevşetirsin. Gizli sekme, geçmişe ve oturuma hiçbir şey yazmaz.', 'If a site breaks, you ease it for that site alone. A private tab writes nothing to history or the session.')}</p>
<p class="quiet">${t('Kalkan ve gizli sekme seni anonim yapmaz: IP adresin sitelere görünür.', 'Neither makes you anonymous: sites still see your IP address.')}</p></div>
</section>

<section class="story side update" aria-labelledby="h-player">
<div class="words"><h2 id="h-player">${t('Video yanında gelsin', 'Take the video with you')}</h2>
<p>${t('Küçük oynatıcı düğmesi videonun yanında durur. Bastığında aynı video, baştan yüklenmeden ayrı bir pencerede sürer.', 'The small player button sits next to the video. Press it and the same video goes on in a window of its own, without loading again.')}</p>
<ul class="plain"><li>${t('Yerini ve boyutunu hatırlar', 'Remembers its place and size')}</li><li>${t('Üstte kalsın mı, sen seçersin', 'Stays on top only if you want it to')}</li><li>${t('Tek düğmeyle geldiği sekmeye döner', 'One button leads back to its tab')}</li></ul>
<p class="quiet">${t('Korumalı yayınlarda ve izin vermeyen sitelerde çalışmayabilir.', 'It may not work with protected streams or on sites that do not allow it.')}</p></div>
<figure>${pic('player', t('Bir sayfanın üstünde küçük oynatıcı penceresi', 'The small player window over a page'), { sizes: '(min-width: 900px) 700px, 94vw' })}</figure>
</section>

<section class="story vault" aria-labelledby="h-vault">
<div class="words"><h2 id="h-vault">${t('Kasanın anahtarı sende', 'You hold the key to the vault')}</h2>
<p>${t('Yer imleri, geçmiş, parolalar ve notlar tek bir şifreli kasada, kendi bilgisayarında durur. KUZGUN hesabı ve sunucusu yoktur.', 'Bookmarks, history, passwords and notes live in one encrypted vault on your own computer. There is no KUZGUN account and no KUZGUN server.')}</p></div>
<figure>${pic('lock', t('Kilit ekranı: KUZGUN Lykia adı, ana parola alanı ve Kasayı aç düğmesi', 'The lock screen: the name KUZGUN Lykia, a field for the master password and a button to open the vault'), { sizes: '(min-width: 900px) 760px, 94vw' })}</figure>
<dl class="facts">
<div><dt>${t('Bir kopya bozulursa', 'If a copy is damaged')}</dt><dd>${t('Kasa iki kopya halinde yazılır; ayrıca son beş sağlam anlık görüntü saklanır.', 'The vault is written as two copies, and the last five good snapshots are kept as well.')}</dd></div>
<div><dt>${t('Bilgisayar değişirse', 'If you change computers')}</dt><dd>${t('Kasanı tek bir şifreli dosyayla taşırsın.', 'You move the vault in a single encrypted file.')}</dd></div>
<div><dt>${t('Parolanı unutursan', 'If you forget the password')}</dt><dd>${t('Biz de açamayız. Önceden kurtarma parçaları oluşturduysan yeterli sayıda parçayla dönersin.', 'We cannot open it either. If you made recovery shares beforehand, enough of them bring you back.')}</dd></div>
</dl>
</section>

<section id="gorunum" class="looks" aria-labelledby="h-looks">
<div class="words"><h2 id="h-looks">${t('Gündüzü ve gecesi olan bir pencere', 'A window with a day and a night')}</h2>
<p>${t('Açık ve koyu görünüm sistemini izler. Çizgiyi sürükle: aynı pencere, aynı yer, iki ışık.', 'Light and dark follow your system. Drag the line: the same window, the same place, two lights.')}</p></div>
<div class="compare" data-compare>
<img src="${file('hero', 'light')}" width="${SHOT.w}" height="${SHOT.h}" loading="lazy" decoding="async" alt="${t('Açık görünümde yeni sekme', 'The new tab in the light look')}">
<img class="over" src="${file('hero', 'dark')}" width="${SHOT.w}" height="${SHOT.h}" loading="lazy" decoding="async" alt="${t('Koyu görünümde yeni sekme', 'The new tab in the dark look')}">
<span class="edge" aria-hidden="true"></span>
<input type="range" min="0" max="100" value="50" aria-label="${t('Açık ve koyu görünüm arasındaki sınır', 'Where light ends and dark begins')}" hidden>
</div>
<div class="wardrobe">
<div class="words"><h3>${t('Rengini seç', 'Pick a colour')}</h3>
<p>${t('Buradaki seçim yalnız resmi değiştirir. Uygulamada vurgu rengini kendin de belirleyebilirsin; yazının okunurluğu korunur.', 'Choosing here only changes the picture. In the app you can set the accent yourself, and text is kept readable.')}</p>
<form data-wardrobe hidden>
<fieldset><legend>${t('Tema', 'Theme')}</legend>${LOOKS.map(([id, look, tr, en, ground, accent], i) => `<label><input type="radio" name="look" value="look-${id}" data-src="${file(`look-${id}`, look)}" data-alt="${t(`${tr} teması`, `The ${en} theme`)}"${i ? '' : ' checked'}><svg class="chip" viewBox="0 0 28 28" width="28" height="28" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="${ground}"/><path d="M14 1a13 13 0 0 1 0 26z" fill="${accent}"/></svg><span>${t(tr, en)}</span></label>`).join('')}</fieldset>
<fieldset><legend>${t('Ortam', 'Atmosphere')}</legend>${SCENES.map(([id, tr, en]) => `<label><input type="radio" name="look" value="scene-${id}" data-scene="${id}" data-light="${file(`scene-${id}`, 'light')}" data-dark="${file(`scene-${id}`, 'dark')}" data-alt="${t(`${tr} ortamı`, `The ${en} atmosphere`)}"><span>${t(tr, en)}</span></label>`).join('')}</fieldset>
</form>
<p class="quiet">${t(`${lighter ? 'On bir' : 'On'} ortam vardır, hepsi kapalı gelir. Yalnız açık yeni sekmede çalışır; pilde ve “hareketi azalt” açıkken durağan kalır.`, `There are ${lighter ? 'eleven' : 'ten'} atmospheres and all of them start switched off. They move only on an open new tab, and stay still on battery or when you ask for less motion.`)}</p></div>
<figure><img data-wardrobe-view src="${file('look-porcelain', 'light')}" width="${SHOT.w}" height="${SHOT.h}" loading="lazy" decoding="async" alt="${t('Porselen teması', 'The Porcelain theme')}"><figcaption aria-live="polite" data-wardrobe-name>${t('Porselen teması', 'The Porcelain theme')}</figcaption></figure>
</div>
</section>

<section id="gizlilik" class="ledger" aria-labelledby="h-privacy">
<div class="words"><h2 id="h-privacy">${t('Cihazında kalan ve ağa çıkan', 'What stays, and what goes out')}</h2>
<p>${t('Bir tarayıcı ağa bağlanır. KUZGUN’un kendi kurduğu bağlantılar yazılıdır ve kapatılabilir.', 'A browser connects to the network. The connections KUZGUN makes by itself are written down and can be turned off.')}</p></div>
<div class="stays"><h3>${t('Cihazında kalır', 'Stays on your device')}</h3><ul>
<li>${t('Kasa: yer imleri, geçmiş, parolalar, notlar', 'The vault: bookmarks, history, passwords, notes')}</li>
<li>${t('Sayfa özeti ve ekrandan yazı okuma', 'Page summaries and reading text from the screen')}</li>
<li>${t('Açarsan yerel hafıza: okuduğun sayfaların şifreli kopyası', 'Local memory if you turn it on: an encrypted copy of what you read')}</li>
<li>${t('Hata raporu: kaydetmeden önce tamamını görürsün, KUZGUN göndermez', 'Problem reports: you see all of it before saving, and KUZGUN does not send it')}</li>
</ul><p class="quiet">${t('Çerezler ve önbellek Windows hesabınla korunur, kasayla şifrelenmez.', 'Cookies and the cache are protected by your Windows account, not encrypted with the vault.')}</p></div>
<div class="scroll" tabindex="0" role="region" aria-label="${t('Ağ bağlantıları', 'Network connections')}"><table>
<thead><tr><th scope="col">${t('Ne zaman', 'When')}</th><th scope="col">${t('Kime', 'To whom')}</th><th scope="col">${t('Kapatmak için', 'To turn it off')}</th></tr></thead>
<tbody>
<tr><th scope="row">${t('Arama yapınca', 'When you search')}</th><td>${t('Google veya DuckDuckGo', 'Google or DuckDuckGo')}</td><td>${t('Ayarlar’dan seçilir', 'Choose in Settings')}</td></tr>
<tr><th scope="row">${t('Güncelleme ve filtre listesi, yaklaşık 6 saatte bir', 'Updates and the filter list, about every 6 hours')}</th><td>GitHub</td><td>${t('Kendiliğinden denetle', 'Check automatically')}</td></tr>
<tr><th scope="row">${t('Adres yazarken ön bağlantı', 'Connecting ahead while you type an address')}</th><td>${t('DNS çözücün', 'Your DNS resolver')}</td><td>${t('Hızlı ön-bağlantı; gizli sekmede hiç çalışmaz', 'Quick preconnect; never runs in a private tab')}</td></tr>
<tr><th scope="row">${t('Şifreli DNS’i açarsan', 'If you turn on encrypted DNS')}</th><td>${t('Cloudflare, yanıt vermezse Google', 'Cloudflare, or Google if it does not answer')}</td><td>${t('Kapalı gelir', 'Off by default')}</td></tr>
<tr><th scope="row">${t('Yapay zekâ araçlarını kullanınca', 'When you use the AI tools')}</th><td>${t('Senin çalıştırdığın model sunucusu, kendi ağında', 'The model server you run, on your own network')}</td><td>${t('Sunucu adresi yazmazsan kapalıdır', 'Off unless you enter a server')}</td></tr>
</tbody></table></div>
<p><a href="privacy.html">${t('Bağlantıların tam listesi Gizlilik Politikası’nda', 'The full list is in the Privacy Policy')}</a></p>
</section>

<section class="gallery" aria-labelledby="h-gallery">
<div class="words"><h2 id="h-gallery">${t('Yakından bak', 'Look closer')}</h2>
<p>${t('Bir resme dokun, büyüsün. Görünüm, sayfanın açık ya da koyu seçimini izler.', 'Choose a picture to enlarge it. The look follows this page.')}</p></div>
<ul>${GALLERY.map((name) => `<li><a href="${file(name, 'light')}" data-zoom="${name}" data-light="${file(name, 'light')}" data-dark="${file(name, 'dark')}">${pic(name, captions[name][1], { sizes: '(min-width: 900px) 600px, 94vw', widths: [960] }).replace(/ srcset="[^"]*" sizes="[^"]*" width/, ` srcset="${set(name, 'light', [960])}" sizes="(min-width: 900px) 600px, 94vw" width`)}<strong>${captions[name][0]}</strong></a><p>${captions[name][1]}</p></li>`).join('\n')}</ul>
<dialog data-viewer aria-label="${t('Büyük resim', 'Enlarged picture')}"><figure><img alt="" width="${SHOT.w}" height="${SHOT.h}"><figcaption></figcaption></figure>
<div class="viewer-bar"><button type="button" data-step="-1">${t('Önceki', 'Previous')}</button><span data-count></span><button type="button" data-step="1">${t('Sonraki', 'Next')}</button><button type="button" data-close>${t('Kapat', 'Close')}</button></div></dialog>
</section>

<section id="karsilastirma" class="fit" aria-labelledby="h-fit">
<h2 id="h-fit">${t('KUZGUN sana uyar mı?', 'Is KUZGUN right for you?')}</h2>
<div class="fit-yes"><h3>${t('Uyar', 'Yes, if')}</h3><ul>
<li>${t('Verini bir hesaba bağlamadan kendi bilgisayarında tutmak istiyorsan', 'you want your data on your own computer, without an account')}</li>
<li>${t('Korumaları görmek ve site site ayarlamak istiyorsan', 'you want to see protections and set them site by site')}</li>
<li>${t('Kaynak kodunu okuyabileceğin bir tarayıcı arıyorsan', 'you want a browser whose source you can read')}</li></ul></div>
<div class="fit-no"><h3>${t('Henüz uymaz', 'Not yet, if')}</h3><ul>
<li>${t('macOS, Linux veya iPhone kullanıyorsan', 'you use macOS, Linux or an iPhone')}</li>
<li>${t('Bulut üzerinden sürekli eşitleme bekliyorsan: eşitlemeyi sen başlatırsın, aynı ağda veya şifreli dosyayla', 'you expect constant cloud sync: here you start it, over your own network or with an encrypted file')}</li>
<li>${t('Çok sayıda Chrome eklentisine bağlıysan: destek sınırlıdır, mağaza yoktur', 'you depend on many Chrome extensions: support is limited and there is no store')}</li></ul></div>
<div class="needs"><h3>${t('Şarta bağlı özellikler', 'Features with conditions')}</h3><dl>
<div><dt>${t('Parmak iziyle açma', 'Fingerprint unlock')}</dt><dd>${t('Windows Hello parmak izi okuyucusu ister. Farklı okuyucularda henüz denenmedi.', 'Needs a Windows Hello fingerprint reader. Not yet tried on a range of readers.')}</dd></div>
<div><dt>${t('Özet dışındaki yapay zekâ araçları', 'AI tools beyond summaries')}</dt><dd>${t('Kendi model sunucunu ister (örneğin Ollama). Sayfa ajanı basmadan ve yazmadan önce her seferinde sorar.', 'Need a model server of your own, such as Ollama. The page agent asks each time before it clicks or types.')}</dd></div>
<div><dt>${t('Telefona dosya aktarma', 'Sending files to a phone')}</dt><dd>${t('Aynı ağda, QR koduyla. Aktarım şifresizdir; güvenmediğin ağda kullanma.', 'On the same network, with a QR code. The transfer is not encrypted; do not use it on a network you do not trust.')}</dd></div>
<div><dt>${t('Ses ve video dönüştürme', 'Converting audio and video')}</dt><dd>${t('Bilgisayarında FFmpeg kurulu olmalıdır.', 'Needs FFmpeg on your computer.')}</dd></div></dl></div>
</section>

<section class="story side update" aria-labelledby="h-update">
<div class="words"><h2 id="h-update">${t('Güncelleme, sen hazır olunca', 'Updates, when you are ready')}</h2>
<p>${t('KUZGUN yeni sürümü arka planda bulur, imzasını doğrular ve kurmadan önce sorar. İmzası tutmayan dosya uygulanmaz. Resimdeki taşınabilir kopya kurulum yapmaz, indirme sayfasını açar.', 'KUZGUN finds a new version in the background, checks its signature and asks before installing. A file whose signature does not match is not used. The portable copy in the picture installs nothing and opens the download page.')}</p>
<p>${t('2.0.1’den gelenler kasalarını ve alışık oldukları düzeni korur; sade Lykia düzenine tek dokunuşla geçilir.', 'Coming from 2.0.1, you keep your vault and the layout you know; the simpler Lykia layout is one click away.')}</p></div>
<figure>${pic('update-ready', t('Yazılım güncelleme ekranı: güncelleme hazır, imzası doğrulandı', 'The software update screen: an update is ready and its signature was verified'), { sizes: '(min-width: 900px) 700px, 94vw' })}</figure>
</section>

<section id="indir" class="download" aria-labelledby="h-download">
<h2 id="h-download">${t(`${product} indir`, `Download ${product}`)}</h2>
<p>${t(`Kararlı sürüm, ${day}. Windows 10 ve 11, 64 bit; Microsoft Edge WebView2 bileşeni gerekir ve çoğu bilgisayarda hazır gelir.`, `Stable version, ${day}. Windows 10 and 11, 64-bit. Needs the Microsoft Edge WebView2 runtime, which most computers already have.`)}</p>
<ul class="files">
${row('setup', t('Kurulum programı', 'Installer'), t('Çoğu kişi için. Yeni sürümü kendi bulur, kurmadan sorar.', 'For most people. Finds new versions and asks before installing.'))}
${row('msi', t('MSI paketi', 'MSI package'), t('Toplu kurulum için. Kurulum ekranı Türkçedir.', 'For managed installs. Its setup screens are in Turkish.'))}
${row('portable', t('Taşınabilir ZIP', 'Portable ZIP'), t('Kurulum istemez, verisini kendi klasöründe tutar. Yeni sürümü haber verir ama kurmaz.', 'Nothing to install; keeps its data in its own folder. It tells you about new versions but does not install them.'))}
</ul>
<div class="notes">
<div><h3>${t('İmza durumu', 'Signature status')}</h3><p>${t('Paketlerde henüz Windows kod imzalama sertifikası yok; Windows bu yüzden bilinmeyen yayımcı uyarısı gösterebilir. Uygulama içi güncellemeler ayrıca Ed25519 imzasıyla denetlenir.', 'The packages do not yet carry a Windows code-signing certificate, so Windows may warn about an unknown publisher. Updates inside the app are checked separately with an Ed25519 signature.')}</p></div>
<div><h3>${t('İndirdiğin dosyayı denetle', 'Check your download')}</h3><p>${t('PowerShell’de çalıştır ve çıkan özeti yukarıdakiyle karşılaştır. Aynı değilse dosyayı açma, sil.', 'Run this in PowerShell and compare the result with the digest above. If they differ, do not open the file; delete it.')}</p><pre><code>Get-FileHash .\\${of('setup')?.name ?? t('dosya', 'file')} -Algorithm SHA256</code></pre><p>${of('sums') ? `<a href="${at('SHA256SUMS.txt')}">SHA256SUMS.txt</a>` : ''}</p></div>
<div><h3>Android</h3><p>${t('Android uygulaması deneme aşamasındadır. APK’lar geçici bir anahtarla imzalıdır; sonraki sürüme güncellenemeyebilir.', 'The Android app is experimental. Its APKs are signed with a temporary key and may not update to the next version.')} <a href="${REPO}/releases/tag/v2.0.1">${t('2.0.1 dosyalarını gör', 'See the 2.0.1 files')}</a></p></div>
</div>
</section>

<section id="yenilikler" class="news" aria-labelledby="h-news">
<h2 id="h-news">${out ? t('KUZGUN Lykia’da yeni', 'New in KUZGUN Lykia') : t('Sırada: KUZGUN Lykia', 'Next: KUZGUN Lykia')}</h2>
<p>${out && !foundation ? t('Üçüncü kuşak yayımlandı. Eski sürümden gelenler Ayarlar’daki Yazılım güncelleme’den geçer.', 'The third generation is out. If you have an earlier version, update from Software update in Settings.') : out && steady ? t('Son güncelleme hataları giderdi: Ayarlar’da pencere yerinde kalır, YouTube’da ilk video beklemez, ses göstergesi yanıp sönmez. Eski sürümden gelenler Ayarlar’daki Yazılım güncelleme’den geçer.', 'The latest update fixes faults: the window stays put in Settings, the first video on YouTube is not held back, and the sound mark no longer flickers. If you have an earlier version, update from Software update in Settings.') : out && lighter ? t('Son güncelleme KUZGUN’u hafifletti: menüler çabuk açılır, sekmeler bilgisayarı daha az yorar. Eski sürümden gelenler Ayarlar’daki Yazılım güncelleme’den geçer.', 'The latest update makes KUZGUN lighter: menus open sooner and tabs ask less of the computer. If you have an earlier version, update from Software update in Settings.') : out ? t('Son güncelleme küçük oynatıcıyı, kimliği ve günlük kullanımı ele aldı. Eski sürümden gelenler Ayarlar’daki Yazılım güncelleme’den geçer.', 'The latest update looks after the small player, the identity and everyday use. If you have an earlier version, update from Software update in Settings.') : t('Üçüncü kuşak hazırlanıyor ve henüz indirilemez. Bu sayfadaki görüntüler ondan. Kararlı sürümü bugün kurarsan Lykia yayımlanınca kasanla birlikte geçersin.', 'The third generation is being prepared and cannot be downloaded yet. The pictures on this page are from it. Install the stable version today and you can move over with your vault when Lykia is released.')}</p>
<ul class="plain two">
${lighter ? `<li>${t('Kapalı’dan kendi ayarına yedi hareket profili', 'Seven motion profiles, from Off to your own')}</li>
<li>${t('Sekmenin geçmişi, sonraya saklanan gruplar ve geri alınan işlemler', 'The history of a tab, groups kept for later and actions you can take back')}</li>
<li>${t('Açılmayan sayfada nedenini söyleyen kart', 'A card that says why a page did not open')}</li>
` : ''}${foundation ? `<li>${t('Yerini, boyutunu ve sekmesini bilen küçük oynatıcı', 'A small player that knows its place, its size and its tab')}</li>
<li>${t('Yeni kuzgun işareti ve yenilenen Porselen ile Gece yarısı', 'The new raven mark, with Porcelain and Midnight redrawn')}</li>
<li>${t('Bağlantı gelince kendiliğinden açılan sayfalar', 'Pages that open by themselves once the connection is back')}</li>
<li>${t('Kalkan’da sitenin sertifika bilgisi', 'A site’s certificate, shown in Shield')}</li>
` : ''}<li>${t('Adres alanını ve sekmeleri birleştiren tek satırlık çubuk', 'A single row that joins the address field and the tabs')}</li>
<li>${t(`On iki tema, kendi duvar kâğıdın ve ${lighter ? 'on bir' : 'on'} ortam`, `Twelve themes, your own wallpaper and ${lighter ? 'eleven' : 'ten'} atmospheres`)}</li>
<li>${t('Site izinlerini “bu kez” verebilme', 'Site permissions you can grant just this once')}</li>
<li>${t('Çizim, karartma ve PDF işaretleme', 'Drawing, redaction and PDF markup')}</li>
</ul>
<p>${out ? `<a href="${REPO}/releases/tag/v${release.version}">${t('Sürüm notlarının tamamı', 'Full release notes')}</a>` : `<a href="${REPO}/releases">${t('Yayımlanan sürümler', 'Published versions')}</a>`}</p>
</section>

<section id="yol-haritasi" class="road" aria-labelledby="h-road">
<h2 id="h-road">${t('Üzerinde çalıştıklarımız', 'What we are working on')}</h2>
<p>${t('Bunlar henüz tamamlanmadı ve tarih sözü vermiyoruz.', 'None of this is finished, and we do not promise dates.')}</p>
<ul class="plain two">
<li>${t('Windows kod imzalama sertifikası', 'A Windows code-signing certificate')}</li>
<li>${t('Şifrelemenin bağımsız incelemesi', 'An independent review of the encryption')}</li>
<li>${t('Android için kalıcı imza anahtarı ve daha çok cihazda deneme', 'A permanent Android signing key and testing on more devices')}</li>
<li>${t('Ekran okuyucularla kullanıcı denemeleri', 'Trials with people who use screen readers')}</li>
</ul>
</section>

<section id="sss" class="faq" aria-labelledby="h-faq">
<h2 id="h-faq">${t('Sık sorulanlar', 'Questions')}</h2>
${faq(t('Ücretli mi?', 'Does it cost anything?'), t(`Hayır. KUZGUN ücretsizdir ve <a href="${REPO}/blob/main/LICENSE">AGPL-3.0</a> lisanslı özgür yazılımdır.`, `No. KUZGUN is free of charge, and free software under the <a href="${REPO}/blob/main/LICENSE">AGPL-3.0</a> license.`))}
${faq(t('Kendi motoru mu var?', 'Does it have its own engine?'), t('Hayır. Windows’ta sayfaları Microsoft Edge WebView2 çizer; motorun güvenlik güncellemeleri Microsoft’tan gelir. KUZGUN’un payı kasa, Kalkan ve arayüzdür. Motorun SmartScreen adres denetimi, adresler Microsoft’a sorulmasın diye kapalıdır; bu yüzden onun zararlı site uyarılarını da almazsın.', 'No. On Windows, pages are drawn by Microsoft Edge WebView2, and the engine’s security updates come from Microsoft. KUZGUN’s own part is the vault, Shield and the interface. The engine’s SmartScreen address check is off so that addresses are not sent to Microsoft, which also means you do not get its warnings about harmful sites.'))}
${faq(t('Beni anonim yapar mı?', 'Does it make me anonymous?'), t('Hayır. İzlenmeyi zorlaştırır ama IP adresini gizlemez ve VPN değildir.', 'No. It makes tracking harder, but it does not hide your IP address and it is not a VPN.'))}
${faq(t('Parolalarımı başka tarayıcıdan taşıyabilir miyim?', 'Can I bring my passwords from another browser?'), t('Evet. Eski tarayıcından CSV olarak dışa aktarıp KUZGUN’da o dosyayı seçersin. Yer imleri ve açık sekmeler Chrome, Edge, Brave ve Firefox’tan doğrudan alınır. İşin bitince CSV dosyasını sil; içinde parolaların açık yazılıdır.', 'Yes. Export them from your old browser as a CSV file and choose that file in KUZGUN. Bookmarks and open tabs are read directly from Chrome, Edge, Brave and Firefox. Delete the CSV afterwards; your passwords are readable in it.'))}
${faq(t('Her açılışta parola yazmam gerekir mi?', 'Do I have to type a password every time?'), t('Hayır, sen seçersin. Standart kullanımda parola sorulmaz; kasa yine şifrelidir ama bu Windows hesabını kullanabilen herkes KUZGUN’u da açabilir. Korumalı kullanımda ana parola istenir. Standart kullanımda bir kurtarma kodu al: Windows hesabın veya bilgisayarın değişirse kasanı o açar. Ayarlardan birinden ötekine geçebilirsin. Taşınabilir sürüm her zaman parola ister.', 'No, that is your choice. Standard use asks for no password; the vault is still encrypted, but anyone who can use this Windows account can open KUZGUN too. Protected use asks for a master password. In Standard use, make a recovery code: it opens your vault if your Windows account or computer changes. You can change between them in the settings. The portable version always asks for a password.'))}
${faq(t('Kaldırırsam kasam silinir mi?', 'Is my vault deleted if I uninstall?'), t('Kendiliğinden silinmez. Kaldırma programı ayrıca sorar ve hazır seçili yanıt “Hayır”dır.', 'Not by itself. The uninstaller asks separately, and the answer already selected is “No”.'))}
${faq(t('Yardımı nereden alırım?', 'Where do I get help?'), t(`Hata ve soruların için <a href="${REPO}/issues">GitHub’da kayıt aç</a>. Parola, kasa dosyası veya kişisel bilgi ekleme. Güvenlik açığını herkese açık yazma, <a href="${REPO}/security/advisories/new">özel bildir</a>.`, `<a href="${REPO}/issues">Open an issue on GitHub</a> for problems and questions. Do not attach passwords, vault files or personal details. Do not post a vulnerability in public; <a href="${REPO}/security/advisories/new">report it privately</a>.`))}
</section>`;
}
