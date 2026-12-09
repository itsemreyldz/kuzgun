// The static site as a whole: self-contained, links that resolve, legal pages in step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, render } from '../tools/build-legal.mjs';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(join(site, name), 'utf8').replace(/\r\n/g, '\n');
const pages = readdirSync(site).filter((n) => n.endsWith('.html'));

test('the legal pages match PRIVACY.md and TERMS.md', () => {
  for (const [name, html] of Object.entries(build())) {
    assert.equal(read(name), html, `run: node website/tools/build-legal.mjs (${name} is stale)`);
  }
});

test('the Markdown subset renders tables, lists and links safely', () => {
  const html = render('| A | B |\n|---|---|\n| **x** | <https://a.example/> |\n\n* one\n  more\n* <script>');
  assert.match(html, /<th>A<\/th><th>B<\/th>/);
  assert.match(html, /<td><strong>x<\/strong><\/td><td><a href="https:\/\/a\.example\/">/);
  assert.match(html, /<li>one more<\/li>\n<li>&lt;script&gt;<\/li>/);
});

test('every local reference exists and nothing is loaded from elsewhere', () => {
  for (const page of pages) {
    const html = read(page);
    // Scripts, styles, images and icons are all our own files.
    for (const [, url] of html.matchAll(/(?:<script[^>]*src|<img[^>]*src|<link[^>]*href|<source[^>]*src|<video[^>]*poster)="([^"]+)"/g)) {
      assert.doesNotMatch(url, /^(https?:)?\/\//, `${page}: remote resource ${url}`);
      assert.ok(existsSync(join(site, url)), `${page}: missing ${url}`);
    }
    for (const [, href] of html.matchAll(/<a[^>]*href="([^"]+)"/g)) {
      if (/^https:/.test(href) || href === '/') continue;
      const [file, anchor] = href.split('#');
      const target = file || page;
      assert.ok(existsSync(join(site, target)), `${page}: broken link ${href}`);
      if (anchor) assert.match(read(target), new RegExp(`id="${anchor}"`), `${page}: no #${anchor}`);
    }
  }
  const css = read('assets/style.css');
  for (const [, url] of css.matchAll(/url\('([^']+)'\)/g)) assert.ok(existsSync(join(site, 'assets', url)), url);
  assert.doesNotMatch(css, /https?:\/\//);
});

test('every page declares its language and a content security policy', () => {
  for (const page of pages) {
    assert.match(read(page), /<html lang="tr">/, page);
    assert.match(read(page), /Content-Security-Policy/, page);
  }
});

test('the roadmap marks nothing unreleased as shipped', () => {
  const roadmap = JSON.parse(read('roadmap.json'));
  assert.deepEqual(
    roadmap.items.map((i) => [i.title.split(' — ')[0], i.status]),
    [['KUZGUN 1.0', 'shipped'], ['KUZGUN 2.0', 'active'], ['Wormhole P2P', 'planned'], ['KUZGUN Mind', 'planned'], ['Gömülü Tor', 'planned']],
  );
});
