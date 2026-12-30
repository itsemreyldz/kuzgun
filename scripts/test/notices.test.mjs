import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the notices name every part of the interface and every crate the shell asks for', () => {
  const notices = read('THIRD-PARTY-NOTICES.txt');
  const { packages } = JSON.parse(read('shared-ui/package-lock.json'));
  for (const name of Object.keys(packages[''].dependencies)) assert.ok(notices.includes(`${name} ${packages[`node_modules/${name}`].version} |`), `run: node scripts/notices.mjs (${name})`);
  const lock = read('Cargo.lock').replace(/\r\n/g, '\n');
  const versions = (name) => [...lock.matchAll(new RegExp(`name = "${name}"\\nversion = "([^"]+)"`, 'g'))].map((m) => m[1]);
  for (const name of ['tauri', 'argon2', 'chacha20poly1305', 'ed25519-dalek', 'ureq', 'webview2-com', 'rusqlite', 'scraper']) {
    assert.ok(versions(name).some((v) => notices.includes(`${name} ${v} |`)), `run: node scripts/notices.mjs (${name})`);
  }
  assert.doesNotMatch(notices, /[A-Z]:\\Users\\/, 'no path of the computer it was made on');
});

test('the notices carry the texts of what is linked in from others, and no part without a licence', () => {
  const notices = read('THIRD-PARTY-NOTICES.txt');
  assert.doesNotMatch(notices, /NO LICENCE STATED/);
  for (const [who, line] of [['QuickJS', 'Fabrice Bellard'], ['the WebView2 loader', 'Copyright (C) Microsoft Corporation. All rights reserved.'], ['wasmi', 'Robin Freyler'], ['webview2-rs', 'Bill Avery'], ['the Dropbox allocator', 'Dropbox, Inc.'], ['MPL parts', 'Mozilla Public License Version 2.0']]) {
    assert.ok(notices.includes(line), `run: node scripts/notices.mjs (${who})`);
  }
});

test('both kinds of package carry them', () => {
  assert.equal(JSON.parse(read('desktop-client/src-tauri/tauri.conf.json')).bundle.resources['../../THIRD-PARTY-NOTICES.txt'], 'THIRD-PARTY-NOTICES.txt');
  assert.match(read('desktop-client/scripts/make-portable.ps1'), /'THIRD-PARTY-NOTICES\.txt'/);
});
