import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const folder = (lang) => fileURLToPath(new URL(`../../shared-ui/src/locales/${lang}/`, import.meta.url));
const parts = (lang) => readdirSync(folder(lang)).map((f) => /^part(\d+)\.ts$/.exec(f)?.[1]).filter(Boolean);
const last = (lang) => `${folder(lang)}part${Math.max(...parts(lang).map(Number))}.ts`;

test('adding a text writes one clean line per dictionary', () => {
  const langs = ['en', 'de', 'ru', 'es', 'fr'];
  const before = langs.map((l) => readFileSync(last(l), 'utf8'));
  const input = join(tmpdir(), `kz-text-${process.pid}.json`);
  writeFileSync(input, JSON.stringify({ 'Deneme metni': ['a', 'b', 'c', 'd', 'e'] }));
  try {
    execFileSync(process.execPath, [fileURLToPath(new URL('../add-text.mjs', import.meta.url)), input]);
    for (const lang of langs) {
      const text = readFileSync(last(lang), 'utf8');
      assert.match(text, /\n {2}"Deneme metni": "[a-e]",\r?\n\};/);
      assert.doesNotMatch(text, /,,\r?\n/);
    }
  } finally {
    langs.forEach((l, i) => writeFileSync(last(l), before[i]));
    rmSync(input, { force: true });
  }
});
