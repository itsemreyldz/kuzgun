// What every page of the site shares: head, bar and foot, in Turkish and English.
export const ORIGIN = 'https://kuzgun.itsemreyldz.workers.dev';
export const REPO = 'https://github.com/itsemreyldz/kuzgun';
export const LANGS = ['tr', 'en'];
export const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Telek 09 at the sizes the bar and the foot use, and the name in its own letters: copies of brand/telek-09 (a test compares).
const MARK = 'M6 47Q7 36 12 29L29 18L15 20Q25 2 48 2C44 19 26 37 6 47ZM1 95Q7 81 9 61Q26 50 44 32C54 22 59 17 73 20C82 25 99 24 100 48C85 40 62 46 62 67Q62 82 83 95Q53 95 38 64Q17 87 1 95ZM56.5767 31.25a3.84 3.84 0 1 0 7.68 0a3.84 3.84 0 1 0 -7.68 0Z';
const LETTERS = [
  [0, 'M0 43V25L10 16L0 20Q0 0 18 0V17Q18 30 0 43ZM0 100V57Q10 50 18 42L59 0H82L43 43Q58 69 87 100H62Q44 80 31 57L18 70V100Z'],
  [101, 'M0 0H18V59C18 76 27 85 42 85C57 85 66 76 66 59V0H84V60C84 87 68 101.5 42 101.5C16 101.5 0 87 0 60Z'],
  [206, 'M0 0H80V13L24 84H81V100H0V87L56 16H0Z'],
  [305, 'M96 24L81 33C75 22 65 15 51 15C32 15 18 30 18 50C18 71 32 85 52 85C68 85 79 76 82 62H51V46H100V52C100 82 81 101.5 51 101.5C21 101.5 0 80 0 50C0 20 22 -1.5 51 -1.5C73 -1.5 88 7 96 24Z'],
  [425, 'M0 0H18V59C18 76 27 85 42 85C57 85 66 76 66 59V0H84V60C84 87 68 101.5 42 101.5C16 101.5 0 87 0 60Z'],
  [535, 'M0 100V0H17L71 70V0H89V100H72L18 30V100Z'],
];
export const mark = (size) => `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="${MARK}"/></svg>`;
export const word = (height) => `<svg viewBox="0 -2 624 104" width="${height * 6}" height="${height}" role="img" aria-label="KUZGUN" focusable="false">${LETTERS.map(([x, d]) => `<path fill="currentColor" fill-rule="evenodd" transform="translate(${x} 0)" d="${d}"/>`).join('')}</svg>`;

/** Where a page of one language lives; Turkish is at the root. */
export const pathOf = (lang, page = '') => (lang === 'tr' ? `/${page}` : `/${lang}/${page}`);

/**
 * One page. `page` is '' for the front page, else a file name; `up` leads from the page to the root of the site.
 * Links are relative, so the folder also opens from any other place.
 */
export function frame({ lang, page, title, description, body, scripts = true, kind = '' }) {
  const t = (tr, en) => (lang === 'tr' ? tr : en);
  const up = lang === 'tr' ? '' : '../';
  const home = page ? 'index.html' : '';
  const other = lang === 'tr' ? 'en' : 'tr';
  const toOther = (lang === 'tr' ? 'en/' : '../') + (page || 'index.html');
  const links = [
    ['#ozellikler', t('Özellikler', 'Features')],
    ['#gorunum', t('Görünüm', 'Appearance')],
    ['#gizlilik', t('Gizlilik', 'Privacy')],
    ['#indir', t('İndir', 'Download')],
  ].map(([to, name]) => `<a href="${home}${to}">${name}</a>`).join('\n');
  const source = `<a href="${REPO}">GitHub</a>`;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${ORIGIN}${pathOf(lang, page.replace(/\.html$/, ''))}">
${LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${ORIGIN}${pathOf(l, page.replace(/\.html$/, ''))}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${ORIGIN}${pathOf('en', page.replace(/\.html$/, ''))}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="KUZGUN">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:url" content="${ORIGIN}${pathOf(lang, page.replace(/\.html$/, ''))}">
<meta property="og:locale" content="${t('tr_TR', 'en_US')}">
<meta property="og:image" content="${ORIGIN}/assets/share-${lang}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${t('KUZGUN Lykia: Tarayıcın sana ait', 'KUZGUN Lykia: Your browser, on your terms')}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${up}assets/kuzgun-icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}assets/style.css">
<script src="${up}assets/theme.js"></script>
${scripts ? `<script src="${up}assets/app.js" defer></script>` : ''}
</head>
<body${kind ? ` class="${kind}"` : ''}>
<a class="skip" href="#content">${t('İçeriğe geç', 'Skip to content')}</a>
<header class="bar">
<div class="bar-in">
<a class="brand" href="${home || './'}">${mark(28)}${word(13)}</a>
<nav class="wide" aria-label="${t('Site', 'Site')}">
${links}
${source}
</nav>
<div class="choices">
<button type="button" class="theme" data-theme-switch data-light="${t('Açık görünüme geç', 'Switch to light')}" data-dark="${t('Koyu görünüme geç', 'Switch to dark')}" hidden><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 3a7 7 0 0 1 0 14z" fill="currentColor"/></svg></button>
<a class="lang" data-language href="${toOther}" lang="${other}" hreflang="${other}">${other === 'en' ? 'English' : 'Türkçe'}</a>
<details class="menu"><summary>${t('Menü', 'Menu')}</summary><nav aria-label="${t('Site menüsü', 'Site menu')}">
${links}
${source}
</nav></details>
</div>
</div>
</header>
<main id="content">
${body}
</main>
<footer class="foot">
<div class="foot-in">
<p class="brand">${mark(24)}${word(11)}</p>
<nav aria-label="${t('Alt bağlantılar', 'Footer')}">
<a href="${home}#yenilikler">${t('Yenilikler', 'What’s new')}</a>
<a href="${REPO}">${t('Kaynak kodu', 'Source code')}</a>
<a href="${REPO}/blob/main/LICENSE">${t('Lisans', 'License')}</a>
<a href="${REPO}/issues">${t('Hata bildir', 'Report a bug')}</a>
<a href="${REPO}/security/advisories/new">${t('Güvenlik açığını özel bildir', 'Report a vulnerability privately')}</a>
<a href="privacy.html">${t('Gizlilik Politikası', 'Privacy Policy')}</a>
<a href="terms.html">${t('Kullanım Şartları', 'Terms of Use')}</a>
</nav>
<p class="quiet">${t('Bu site çerez, analitik ve üçüncü taraf dosyası kullanmaz.', 'This site uses no cookies, analytics or third-party files.')}</p>
</div>
</footer>
</body>
</html>
`;
}
