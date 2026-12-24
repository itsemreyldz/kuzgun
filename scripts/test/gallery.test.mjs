import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build, markdown, pairScreens } from '../gallery.mjs';

test('screens are matched by name, and what is missing stays visible', () => {
  const rows = pairScreens({ light: ['38-geçmiş.png'], dark: [] }, { light: ['39-geçmiş.png', '40-yeni.png'], dark: ['39-geçmiş.png'] });
  assert.deepEqual(rows[0], { look: 'light', name: 'geçmiş', before: '38-geçmiş.png', after: '39-geçmiş.png' });
  assert.deepEqual(rows.find((r) => r.look === 'dark' && r.name === 'yeni'), { look: 'dark', name: 'yeni', before: null, after: null });
});

test('report tables and lists are kept, and markup in them is only text', () => {
  const html = markdown('# A\n\n| b | c |\n|---|---|\n| <img> | `d` |\n\n- bir\n  iki\n- üç');
  assert.match(html, /<th>b<\/th>/);
  assert.match(html, /&lt;img&gt;/);
  assert.match(html, /<li>bir iki<\/li><li>üç<\/li>/);
});

test('the page asks for nothing from outside and carries every section', () => {
  const root = mkdtempSync(join(tmpdir(), 'kz-gallery-'));
  try {
    mkdirSync(join(root, '04-after-light'));
    writeFileSync(join(root, '04-after-light', '01-deneme.png'), '');
    const { html, data } = build(root);
    assert.doesNotMatch(html, /https?:\/\//);
    assert.doesNotMatch(html, /\{\{/);
    assert.equal(data.screens.length, 2);
    assert.equal(data.screens.filter((s) => !s.after).length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
