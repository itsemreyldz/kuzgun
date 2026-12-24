// Writes the whole site from its sources: node website/tools/build.mjs
// The output is committed, so hosting needs no build step; a test says when it is out of date.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { legal } from './build-legal.mjs';
import { frame, LANGS, ORIGIN, pathOf } from './frame.mjs';
import { home } from './home.mjs';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');

export function build() {
  const release = JSON.parse(readFileSync(join(site, 'release.json'), 'utf8'));
  const pages = {};
  for (const lang of LANGS) {
    const t = (tr, en) => (lang === 'tr' ? tr : en);
    pages[`${lang === 'tr' ? '' : `${lang}/`}index.html`] = frame({
      lang,
      page: '',
      title: t('KUZGUN — Tarayıcın sana ait', 'KUZGUN — Your browser belongs to you'),
      description: t('Windows için açık kaynaklı tarayıcı. Yer imlerin, geçmişin ve parolaların kendi cihazındaki şifreli kasada kalır; hesap ve sunucu yoktur.', 'An open-source browser for Windows. Bookmarks, history and passwords stay in an encrypted vault on your own device, with no account and no server.'),
      body: home(lang, release),
    });
  }
  Object.assign(pages, legal());
  // Served for any address, so its links start at the root.
  pages['404.html'] = frame({ lang: 'tr', page: '404.html', title: 'Sayfa bulunamadı — KUZGUN', description: 'Aradığınız sayfa burada değil.', body: '<section class="lost"><h1>Sayfa bulunamadı</h1><p class="lead">Bu adreste bir sayfa yok.<br><span lang="en">There is no page at this address.</span></p><p class="actions"><a class="button primary" href="index.html">Ana sayfa</a><a class="button" lang="en" hreflang="en" href="en/index.html">Home page</a></p></section>' })
    .replace(/<link rel="(?:canonical|alternate)"[^>]*>\n/g, '')
    .replace('<meta name="referrer"', '<meta name="robots" content="noindex">\n<meta name="referrer"')
    .replaceAll('href="en/404.html"', 'href="en/index.html"')
    .replace(/(href|src)="(?!https?:|#|\/)([^"]+)"/g, '$1="/$2"')
    .replaceAll('"/index.html', '"/');
  const served = ['', 'privacy', 'terms'];
  pages['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${served.flatMap((p) => LANGS.map((l) => `<url><loc>${ORIGIN}${pathOf(l, p)}</loc>${LANGS.map((o) => `<xhtml:link rel="alternate" hreflang="${o}" href="${ORIGIN}${pathOf(o, p)}"/>`).join('')}</url>`)).join('\n')}\n</urlset>\n`;
  pages['robots.txt'] = `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`;
  return pages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, text] of Object.entries(build())) {
    mkdirSync(dirname(join(site, name)), { recursive: true });
    writeFileSync(join(site, name), text);
  }
}
