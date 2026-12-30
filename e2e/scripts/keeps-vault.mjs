// Does a vault of the last version open here whole, and is it still whole when that version opens it again? Both programs
// are real, the vault is synthetic:   node scripts/keeps-vault.mjs <program of the last version> [this version's program]
// Everything the interface is given of the vault is compared, not a chosen part: a field that is lost or changed fails.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

process.env.KUZGUN_E2E_ALONE ??= '1';
const [old, now = join(ROOT, '..', 'target', 'debug', 'kuzgun-desktop.exe')] = process.argv.slice(2);
if (!old) throw Error('Which program of the last version?');
const PASSWORD = 'Synthetic-Keeps!3110';
const app = await startStandalone(PASSWORD, { name: 'keeps-vault', program: old });
const sum = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const swap = async (program) => {
  app.stop();
  await until('the program file is free', () => { copyFileSync(program, app.exe); return true; }, { timeout: 15000, interval: 500 });
  assert.equal(sum(app.exe), sum(program), 'the other program stands in its place');
  await app.restart(undefined, { crash: true });
};
const all = async () => {
  const { data } = await app.call('vault_snapshot');
  const notes = await app.call('notes_list');
  const logins = await app.call('passwords_list', { query: '' });
  return {
    data,
    notes: await Promise.all(notes.map(async (n) => [n.title, await app.call('notes_get', { id: n.id })])),
    cards: await app.call('cards_list'),
    logins: await Promise.all(logins.map(async (l) => [l.title, l.username, await app.call('passwords_reveal', { id: l.id })])),
  };
};
/** What is not the same, by its path. */
const differ = (a, b, path = '') => {
  if (Object.is(a, b)) return [];
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return [`${path}: ${JSON.stringify(a)?.slice(0, 80)} → ${JSON.stringify(b)?.slice(0, 80)}`];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => differ(a[k], b[k], path ? `${path}.${k}` : k));
};

try {
  const version = async () => (await app.call('app_info')).version;
  const { data } = await app.call('vault_snapshot');
  await app.call('vault_update_settings', { settings: { ...data.settings, compact_bar: false, show_status_bar: true, vertical_tabs: true, sleep_minutes: 45, homepage: 'https://ev.invalid/', auto_update: false, toolbar: ['passwords', 'palette', 'lock'], shortcuts: { ...data.settings.shortcuts, launcher: 'Ctrl+Alt+K' } } });
  await app.call('vault_update_theme', { theme: { ...data.theme, mode: 'obsidian', preset: 'midnight', light_preset: 'porcelain', accent: '#E5597A', accent_auto: false, corners: 'round' } });
  for (let n = 0; n < 40; n++) await app.call('vault_add_bookmark', { title: `Örnek ığüşöç ${n}`, url: `https://ornek${n}.invalid/ı?q=${n}`, folder: n % 3 ? 'İş' : '' });
  for (let n = 0; n < 60; n++) await app.call('history_record', { url: `https://gecmis${n}.invalid/`, title: `Geçmiş ${n}` });
  for (let n = 0; n < 8; n++) await app.call('passwords_add', { input: { title: `Hesap ${n}`, url: `https://ornek${n}.invalid`, username: `ada${n}`, password: `yapay-Parola-ğ-${n}`, totp_secret: n ? null : 'JBSWY3DPEHPK3PXP', notes: 'satır 1\nsatır 2' } });
  for (let n = 0; n < 5; n++) await app.call('notes_save', { id: null, title: `Not ${n}`, body: `# Başlık ${n}\n${'uzun metin '.repeat(400)}` });
  await app.restart();
  await sleep(1500);
  const before = await all();
  const from = await version();
  console.log(`${from}: ${before.data.bookmarks.length} bookmarks, ${before.data.history.length} visits, ${before.logins.length} logins, ${before.notes.length} notes, ${Object.keys(before.data.settings).length} settings`);
  await swap(now);
  await sleep(1500);
  const found = differ(before, await all());
  // A setting this version has brought along is neither lost nor changed.
  const after = found.filter((d) => !/: undefined → /.test(d));
  const here = await version();
  console.log(`${from} → ${here}: ${after.length} difference(s), ${found.length - after.length} new setting(s)`, after.slice(0, 12));
  await swap(old);
  await sleep(1500);
  const back = differ(before, await all());
  console.log(`${here} → ${from}: ${back.length} difference(s)`, back.slice(0, 12));
  process.exitCode = after.length + back.length ? 1 : 0;
} finally {
  app.stop();
}
