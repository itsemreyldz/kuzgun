// What every page of the site shares: head, bar and foot, in Turkish and English.
export const ORIGIN = 'https://kuzgun.itsemreyldz.workers.dev';
export const REPO = 'https://github.com/itsemreyldz/kuzgun';
export const LANGS = ['tr', 'en'];
export const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const RAVEN = 'M0.75 43.5C3.25 27 8.75 14.5 17.75 8.25C21.25 5.75 25 5 28.5 5.5C29.65 5.7 30.75 6.3 31.75 7.15C37.75 8 43.25 11.5 47.25 19C40.5 17.5 34.5 17.5 28 19.25L43.75 21.5C39.5 24.75 34.75 26 30 25.5L31.25 31.75L25.75 29.75L25.5 36.5L20.25 34C18.5 38.75 15.25 41.75 10.75 43.5Z';
export const raven = (size) => `<svg viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="${RAVEN}"/></svg>`;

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
<a class="brand" href="${home || './'}">${raven(26)}<span>KUZGUN</span></a>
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
<p class="brand">${raven(22)}<span>KUZGUN</span></p>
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
