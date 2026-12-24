// The static site as a whole: self-contained, links that resolve, both languages complete, pages in step with their sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../tools/build.mjs';
import { render } from '../tools/build-legal.mjs';
import { home } from '../tools/home.mjs';
import { pinned, withStatus } from '../tools/pin-release.mjs';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(join(site, name), 'utf8').replace(/\r\n/g, '\n');
const pages = ['', 'en'].flatMap((folder) => readdirSync(join(site, folder)).filter((n) => n.endsWith('.html')).map((n) => (folder ? `${folder}/${n}` : n)));
const release = JSON.parse(read('release.json'));
const ids = (html) => [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);

test('every page is what its sources say', () => {
  for (const [name, text] of Object.entries(build())) assert.equal(read(name), text, `run: node website/tools/build.mjs (${name} is stale)`);
});

test('the Markdown subset renders tables, lists and links safely', () => {
  const html = render('| A | B |\n|---|---|\n| **x** | <https://a.example/> |\n\n* one\n  more\n* <script>\n\n[z](../../LICENSE)');
  assert.match(html, /<th>A<\/th><th>B<\/th>/);
  assert.match(html, /<td><strong>x<\/strong><\/td><td><a href="https:\/\/a\.example\/">/);
  assert.match(html, /<li>one more<\/li>\n<li>&lt;script&gt;<\/li>/);
  assert.match(html, /href="https:\/\/github\.com\/itsemreyldz\/kuzgun\/blob\/main\/LICENSE"/);
});

test('every local reference exists and nothing is loaded from elsewhere', () => {
  for (const page of pages) {
    const html = read(page);
    const local = (url) => (url.startsWith('/') ? join(site, url) : join(site, dirname(page), url));
    const loaded = [...html.matchAll(/(?:<script[^>]*src|<img[^>]*src|<link rel="(?:icon|stylesheet)"[^>]*href|data-(?:src|light|dark))="([^"]+)"/g)].map((m) => m[1]).filter((u) => /\.\w+$/.test(u) || u.includes('/assets/'));
    for (const [, set] of html.matchAll(/srcset="([^"]+)"/g)) loaded.push(...set.split(', ').map((s) => s.split(' ')[0]));
    assert.ok(loaded.length > 2, page);
    for (const url of loaded) {
      assert.doesNotMatch(url, /^(https?:)?\/\//, `${page}: remote resource ${url}`);
      assert.ok(existsSync(local(url)), `${page}: missing ${url}`);
    }
    for (const [, href] of html.matchAll(/<a[^>]*href="([^"]+)"/g)) {
      if (/^https:/.test(href)) continue;
      const [file, anchor] = href.split('#');
      const target = !file ? page : file.endsWith('/') ? join(dirname(file === './' ? page : join(dirname(page), file, 'x')), 'index.html') : file.startsWith('/') ? file.slice(1) : join(dirname(page), file);
      assert.ok(existsSync(join(site, target)), `${page}: broken link ${href}`);
      if (anchor) assert.ok(ids(read(target)).includes(anchor), `${page}: no #${anchor}`);
    }
  }
  assert.doesNotMatch(read('assets/style.css'), /https?:\/\/|url\(/);
  assert.doesNotMatch(read('assets/app.js') + read('assets/theme.js'), /fetch\(|https?:\/\/|XMLHttpRequest/);
});

test('a page may load only its own files, and says which language it is in', () => {
  for (const page of pages) {
    const html = read(page);
    assert.match(html, page.startsWith('en/') ? /<html lang="en">/ : /<html lang="tr">/, page);
    const policy = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
    assert.equal(policy, "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'", page);
    assert.doesNotMatch(html, / style="| on\w+="|<script>/, `${page}: the policy forbids inline code`);
    assert.equal([...html.matchAll(/<h1[ >]/g)].length, 1, page);
    assert.deepEqual(ids(html).filter((id, i, all) => all.indexOf(id) !== i), [], `${page}: an id twice`);
    for (const [img] of html.matchAll(/<img[^>]*>/g)) assert.match(img, /alt="/, `${page}: ${img.slice(0, 80)}`);
  }
});

test('both languages have the same sections, and old addresses still lead somewhere', () => {
  const [tr, en] = ['index.html', 'en/index.html'].map((p) => ids(read(p)));
  assert.deepEqual(tr, en);
  for (const id of ['yenilikler', 'ozellikler', 'karsilastirma', 'indir', 'yol-haritasi']) assert.ok(tr.includes(id), id);
  const words = read('en/index.html').replace(/<head>[\s\S]*?<\/head>|<[^>]+>/g, ' ').replaceAll('Türkçe', '');
  assert.deepEqual(words.match(/\S*[ğışİĞŞ]\S*/g) ?? [], [], 'Turkish left in the English page');
});

test('only a published stable release is offered, with the digests GitHub gives', () => {
  assert.match(release.version, /^\d+\.\d+\.\d+$/);
  for (const page of ['index.html', 'en/index.html']) {
    const html = read(page);
    for (const [, version, file] of html.matchAll(/releases\/download\/v([^/]+)\/([^"]+)"/g)) {
      assert.equal(version, release.version);
      assert.ok(release.files.some((f) => f.name === file), file);
    }
    for (const f of release.files.filter((x) => x.kind !== 'sums')) assert.ok(html.includes(f.sha256), f.name);
  }
  // Before Lykia is out, the page says so; afterwards it no longer calls it a preview.
  assert.match(home('tr', { ...release, lykia: false }), /henüz indirilemez/);
  assert.doesNotMatch(home('tr', { ...release, lykia: true }), /henüz indirilemez|ön izlemesini/);
});

test('a draft, a prerelease or a release with a file missing is refused', () => {
  const asset = (name) => ({ name, size: 1, state: 'uploaded', digest: `sha256:${'a'.repeat(64)}` });
  const assets = ['KUZGUN_3.0.0_x64-setup.exe', 'KUZGUN_3.0.0_x64_tr-TR.msi', 'KUZGUN-portable-3.0.0.zip', 'SHA256SUMS.txt', 'latest.json'].map(asset);
  const good = { tag_name: 'v3.0.0', draft: false, prerelease: false, published_at: '2027-01-02T03:04:05Z', assets };
  assert.deepEqual({ ...pinned(good), files: pinned(good).files.length }, { version: '3.0.0', date: '2027-01-02', lykia: true, files: 4 });
  for (const bad of [{ draft: true }, { prerelease: true }, { tag_name: 'v3.0.0-rc.1' }, { assets: assets.slice(1) }, { assets: [{ ...assets[0], digest: null }, ...assets.slice(1)] }]) {
    assert.throws(() => pinned({ ...good, ...bad }));
  }
});

test('nothing on the site tells people to get past a security warning', () => {
  for (const page of pages) assert.doesNotMatch(read(page), /yine de çalıştır|run anyway|more info →/i, page);
});

test('the site stays light', () => {
  const size = (name) => statSync(join(site, name)).size;
  assert.ok(size('assets/style.css') + size('assets/app.js') + size('assets/theme.js') < 40_000);
  for (const lang of ['tr', 'en']) for (const look of ['light', 'dark']) assert.ok(size(`assets/shots/${lang}-${look}/hero-1600.webp`) < 220_000, `${lang} ${look}`);
});

test('the README files say which version is out, and only that', () => {
  const pin = JSON.parse(read('release.json'));
  for (const [file, lang] of [['README.md', 'en'], ['README.tr.md', 'tr']]) {
    const text = readFileSync(join(site, '..', file), 'utf8').replaceAll('\r\n', '\n');
    assert.equal(withStatus(text, pin, lang), text, `${file}: run node website/tools/pin-release.mjs v${pin.version}`);
    assert.match(withStatus(text, { version: '3.0.0', lykia: true }, lang), /KUZGUN Lykia \(3\.0\.0\)/);
    // Every picture the page shows is in the repository.
    for (const [, src] of text.matchAll(/(?:src|srcset)="([^"]+)"/g)) assert.ok(existsSync(join(site, '..', src)), `${file}: ${src}`);
  }
});
