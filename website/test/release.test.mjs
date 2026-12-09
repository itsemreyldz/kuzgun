import { test } from 'node:test';
import assert from 'node:assert/strict';
import { API_URL, describeRelease, formatSize, loadRelease, parseChecksums } from '../assets/release.js';

const HASH = (c) => c.repeat(64);
const asset = (name, extra = {}) => ({
  name,
  size: 7_654_321,
  browser_download_url: `https://github.com/itsemreyldz/kuzgun/releases/download/v0.2.0/${name}`,
  ...extra,
});
const release = (overrides = {}) => ({
  tag_name: 'v0.2.0',
  published_at: '2026-12-01T10:00:00Z',
  html_url: 'https://github.com/itsemreyldz/kuzgun/releases/tag/v0.2.0',
  body: '',
  assets: [
    asset('KUZGUN_0.2.0_x64-setup.exe', { digest: `sha256:${HASH('a')}` }),
    asset('KUZGUN_0.2.0_x64-setup.exe.sig'),
    asset('KUZGUN_0.2.0_x64_tr-TR.msi', { digest: `sha256:${HASH('b')}` }),
    asset('KUZGUN-portable-0.2.0.zip', { digest: `sha256:${HASH('c')}` }),
    asset('latest.json'),
  ],
  ...overrides,
});
const reply = (status, body) => async () => ({ ok: status < 300, status, json: async () => body });

test('asks the public releases API of this repository', () => {
  assert.equal(API_URL, 'https://api.github.com/repos/itsemreyldz/kuzgun/releases/latest');
});

test('lists the three downloads with the digest GitHub computed', () => {
  const r = describeRelease(release());
  assert.equal(r.version, 'v0.2.0');
  assert.deepEqual(r.files.map((f) => [f.kind, f.sha256]), [
    ['setup', HASH('a')],
    ['msi', HASH('b')],
    ['portable', HASH('c')],
  ]);
});

test('lists one Android file per processor type, but never one signed with a one-time key', () => {
  const r = describeRelease(
    release({
      assets: [
        asset('KUZGUN_2.0.0_arm64.apk', { digest: `sha256:${HASH('1')}` }),
        asset('KUZGUN_2.0.0_armv7.apk', { digest: `sha256:${HASH('2')}` }),
        asset('KUZGUN_2.0.0_x86_64.apk', { digest: `sha256:${HASH('3')}` }),
        asset('KUZGUN_2.0.0_arm64_temporary-key.apk'),
      ],
    }),
  );
  assert.deepEqual(r.files.map((f) => [f.kind, f.name, f.sha256]), [
    ['apk-arm64', 'KUZGUN_2.0.0_arm64.apk', HASH('1')],
    ['apk-armv7', 'KUZGUN_2.0.0_armv7.apk', HASH('2')],
    ['apk-x86_64', 'KUZGUN_2.0.0_x86_64.apk', HASH('3')],
  ]);
  assert.equal(describeRelease(release({ assets: [asset('KUZGUN_2.0.0_arm64_temporary-key.apk')] })), null);
});

test('falls back to the checksum list in the release notes', () => {
  const body = `Notlar\n\n\`\`\`\n${HASH('D')} *KUZGUN_0.2.0_x64-setup.exe\r\n${HASH('e')}  KUZGUN-portable-0.2.0.zip\n\`\`\`\n`;
  const r = describeRelease(release({ body, assets: [asset('KUZGUN_0.2.0_x64-setup.exe'), asset('KUZGUN-portable-0.2.0.zip'), asset('KUZGUN_0.2.0_x64_tr-TR.msi')] }));
  assert.deepEqual(r.files.map((f) => f.sha256), [HASH('d'), null, HASH('e')]);
});

test('ignores downloads that do not come from this repository', () => {
  const evil = asset('KUZGUN_9_x64-setup.exe', { browser_download_url: 'https://evil.example/KUZGUN_9_x64-setup.exe' });
  assert.equal(describeRelease(release({ assets: [evil] })), null);
  assert.equal(describeRelease({}), null);
});

test('reads both checksum line styles and nothing else', () => {
  const map = parseChecksums(`${HASH('1')}  a.zip\n${HASH('2')} *b.exe\nnot a line\n${'3'.repeat(63)}  short.msi`);
  assert.deepEqual([...map], [['a.zip', HASH('1')], ['b.exe', HASH('2')]]);
});

test('tells apart no release, a broken answer and a release', async () => {
  assert.equal((await loadRelease(reply(404, {}))).state, 'none');
  assert.equal((await loadRelease(reply(403, {}))).state, 'error');
  assert.equal((await loadRelease(async () => { throw new Error('offline'); })).state, 'error');
  assert.equal((await loadRelease(reply(200, release()))).state, 'ok');
  assert.equal((await loadRelease(reply(200, release({ assets: [] })))).state, 'none');
});

test('writes sizes the Turkish way', () => {
  assert.equal(formatSize(7_654_321), '7,3 MB');
  assert.equal(formatSize(512), '1 KB');
});
