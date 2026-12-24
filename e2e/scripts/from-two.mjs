// From 2.0.1 to this version and back, with both programs: node scripts/from-two.mjs <2.0.1 test program> [this version's test program]
// The first makes a synthetic vault, the second opens it, then 2.0.1 opens what going back leaves. Nothing real is touched.
import assert from 'node:assert/strict';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

const [two, three = join(ROOT, '..', 'target', 'debug', 'kuzgun-desktop.exe')] = process.argv.slice(2);
if (!two) throw Error('Which 2.0.1 program?');
const PASSWORD = 'Synthetic-Move!740';
const app = await startStandalone(PASSWORD, { name: 'from-two', program: two });
const step = (text) => console.log('ok ', text);
const swap = async (program) => {
  app.stop();
  await until('the program file is free', () => { copyFileSync(program, app.exe); return true; }, { timeout: 15000, interval: 500 });
  await app.restart(undefined, { crash: true });
  return (await app.call('app_info')).version;
};
/** Everything the user would miss, read the same way from either version. */
const belongings = async () => {
  const { data } = await app.call('vault_snapshot');
  const login = (await app.call('passwords_list', { query: '' }))[0];
  const note = (await app.call('notes_list'))[0];
  const { preset, mode, accent, glass_opacity, glass_blur, site_tint } = data.theme;
  const { compact_bar, vertical_tabs, search_engine, history_enabled, sleep_minutes, auto_lock, shortcuts } = data.settings;
  return {
    bookmarks: data.bookmarks.map((b) => [b.title, b.url, b.folder]),
    history: data.history.map((h) => h.url),
    pins: data.pins,
    snoozed: data.snoozed.map((s) => s.url),
    login: [login.title, login.username, (await app.call('passwords_reveal', { id: login.id })).password],
    note: [note.title, await app.call('notes_get', { id: note.id })],
    cards: (await app.call('cards_list')).map((c) => c.label),
    look: { preset, mode, accent, glass_opacity, glass_blur, site_tint },
    settings: { compact_bar, vertical_tabs, search_engine, history_enabled, sleep_minutes, auto_lock, shortcuts },
  };
};

try {
  const old = await app.call('app_info');
  assert.equal(old.version, '2.0.1');
  await app.restart();
  const { data } = await app.call('vault_snapshot');
  await app.call('vault_update_settings', { settings: { ...data.settings, vertical_tabs: true, shortcuts: { ...data.settings.shortcuts, launcher: 'Ctrl+Alt+K' } } });
  await app.call('vault_update_theme', { theme: { ...data.theme, accent: '#38BDF8', glass_blur: 12 } });
  await app.call('vault_add_bookmark', { title: 'Örnek', url: 'https://ornek.invalid/ı', folder: 'İş' });
  await app.call('history_record', { url: 'https://gecmis.invalid/', title: 'Geçmiş' });
  await app.call('snooze_tab', { url: 'https://sonra.invalid/', title: 'Sonra', wakeMs: Date.now() + 9e8 });
  await app.call('passwords_add', { input: { title: 'Örnek', url: 'https://ornek.invalid', username: 'ada', password: 'yapay-Parola-1', totp_secret: null, notes: '' } });
  await app.call('notes_save', { id: null, title: 'Not', body: 'Şifreli ğüşiöç' });
  await app.call('cards_add', { input: { label: 'Deneme', holder: 'ADA', number: '4111111111111111', exp_month: 12, exp_year: 2030 } });
  await app.restart();
  const before = await belongings();
  step('2.0.1 made a vault with a bookmark, history, login, note, card, snoozed tab, its look and keys');

  assert.equal(await swap(three), (await app.call('app_info')).version);
  assert.match((await app.call('app_info')).version, /^3\./);
  assert.deepEqual(await belongings(), before);
  const now = (await app.call('vault_snapshot')).data;
  assert.equal(now.whats_new, true);
  assert.equal(now.theme.wallpaper.id, '');
  step('3.0 opens it with everything in place, the old look unchanged, and says once what is new');

  await app.call('vault_add_bookmark', { title: 'Yeni', url: 'https://yeni.invalid/', folder: '' });
  await app.restart();
  assert.equal((await belongings()).bookmarks.length, before.bookmarks.length + 1);
  step('what is added in 3.0 is still there after a restart');

  assert.equal(await app.call('e2e_go_back'), true);
  assert.equal(await swap(two), '2.0.1');
  assert.deepEqual(await belongings(), before);
  step('2.0.1 opens the vault that going back leaves, as it was before the update');

  assert.match(await swap(three), /^3\./);
  assert.deepEqual(await belongings(), before);
  step('and 3.0 takes it over once more');
} finally {
  app.stop();
}
