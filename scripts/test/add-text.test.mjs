import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const real = fileURLToPath(new URL('../../shared-ui/src/locales', import.meta.url));
const LANGS = ['en', 'de', 'ru', 'es', 'fr'];
const parts = (root, lang) => readdirSync(join(root, lang)).filter((f) => /^part\d+\.ts$/.test(f)).sort((a, b) => parseInt(a.slice(4)) - parseInt(b.slice(4)));
const read = (root, lang, file) => readFileSync(join(root, lang, file), 'utf8');
const keys = (text) => [...text.matchAll(/^ {2}("(?:\\.|[^"\\])*"): /gm)].map((m) => m[1]);

test('adding a text writes one clean line per dictionary, in a new part when the last is full', () => {
  const root = mkdtempSync(join(tmpdir(), 'kz-text-'));
  try {
    cpSync(real, root, { recursive: true });
    const input = join(root, 'input.json');
    for (const word of ['Deneme metni', 'İkinci deneme metni']) {
      writeFileSync(input, JSON.stringify({ [word]: ['a', 'b', 'c', 'd', 'e'] }));
      execFileSync(process.execPath, [fileURLToPath(new URL('../add-text.mjs', import.meta.url)), input, root]);
      for (const lang of LANGS) {
        const last = parts(root, lang).at(-1);
        assert.match(read(root, lang, last), new RegExp(`\\n {2}"${word}": "[a-e]",\\r?\\n\\};`));
        assert.doesNotMatch(read(root, lang, last), /,,\r?\n/);
        assert.ok(read(root, lang, 'index.ts').includes(`from './${last.slice(0, -3)}';`), `${lang}: ${last} is part of the dictionary`);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('no text is kept twice: a copy would only make the program larger', () => {
  for (const lang of LANGS) {
    const all = parts(real, lang).flatMap((f) => keys(read(real, lang, f)));
    const twice = all.filter((k, i) => all.indexOf(k) !== i);
    assert.deepEqual(twice, [], lang);
  }
});
