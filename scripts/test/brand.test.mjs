import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decode, iconFor, layers } from '../brand.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const text = (path) => readFileSync(root + path, 'utf8');
const drawing = (path) => / d="([^"]+)"/.exec(text(path))[1];
/** Every drawing of the approved mark; their eyes differ by size. */
const approved = readdirSync(root + 'brand/telek-09').filter((f) => /^(Gece|Obsidyen)(-\d+)?\.svg$/.test(f)).map((f) => drawing('brand/telek-09/' + f));

test('the icon of the program holds the approved pixels at every size', () => {
  const ours = readFileSync(root + 'desktop-client/src-tauri/icons/icon.ico');
  const theirs = layers(readFileSync(root + 'brand/telek-09/Obsidyen.ico'));
  assert.deepEqual(theirs.map((l) => l.w), [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]);
  assert.equal(ours.readUInt16LE(4), theirs.length);
  theirs.forEach((layer, i) => {
    const at = ours.readUInt32LE(18 + i * 16);
    if (layer.w === 256) return assert.deepEqual(decode(ours.subarray(at)).data, layer.data);
    for (let y = 0; y < layer.h; y++) for (let x = 0; x < layer.w; x++) {
      const p = at + 40 + ((layer.h - 1 - y) * layer.w + x) * 4;
      const q = (y * layer.w + x) * 4;
      assert.deepEqual([ours[p + 2], ours[p + 1], ours[p], ours[p + 3]], [...layer.data.subarray(q, q + 4)]);
    }
  });
});

test('a size without a drawing of its own takes the next one up', () => {
  assert.equal(iconFor(30), text('brand/telek-09/Obsidyen-32.svg'));
  assert.equal(iconFor(16), text('brand/telek-09/Obsidyen-16.svg'));
  assert.equal(iconFor(1024), text('brand/telek-09/Obsidyen.svg'));
});

test('site, Android and favicon carry the approved mark', () => {
  for (const path of ['shared-ui/public/kuzgun-icon.svg', 'website/assets/kuzgun-icon.svg', 'assets/kuzgun-icon.svg']) assert.equal(text(path), text('brand/telek-09/Obsidyen.svg'));
  const site = text('website/tools/frame.mjs');
  assert.ok(site.includes(drawing('brand/telek-09/Gece-24.svg')));
  for (const [, d] of text('brand/telek-09/Gece-Yazi.svg').matchAll(/ d="([^"]+)"/g)) assert.ok(site.includes(d));
  for (const file of ['ic_launcher_foreground', 'ic_stat_kuzgun']) {
    const path = /pathData="([^"]+)"/.exec(text(`android-client/app/src/main/res/drawable/${file}.xml`))[1];
    assert.ok(approved.includes(path), file);
  }
});

test('the raven that came before is gone', () => {
  const before = ['M0.75 43.5C3.25', 'M0.25 44C2.25'];
  for (const path of ['core-vault/src/page_scripts/search_cockpit.js', 'shared-ui/src/features/brand/paths.ts', 'website/tools/frame.mjs', 'website/index.html', 'website/en/index.html']) for (const old of before) assert.ok(!text(path).includes(old), path);
});
