// From 3.0.1 to this version and back, with both programs: node scripts/from-three.mjs <3.0.1 test program> [this version's test program]
// What someone with a master password keeps, and what 3.0.1 does with a vault that opens by itself. Nothing real is touched.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

process.env.KUZGUN_E2E_ALONE ??= '1';
const [old, now = join(ROOT, '..', 'target', 'debug', 'kuzgun-desktop.exe')] = process.argv.slice(2);
if (!old) throw Error('Which 3.0.1 program?');
const PASSWORD = 'Synthetic-Three!3022';
const app = await startStandalone(PASSWORD, { name: 'from-three', program: old, env: { KUZGUN_E2E_STANDARD: '1' } });
const step = (text) => console.log('ok ', text);
const swap = async (program) => {
  app.stop();
  await until('the program file is free', () => { copyFileSync(program, app.exe); return true; }, { timeout: 15000, interval: 500 });
  await app.restart(undefined, { crash: true, open: false });
};
const vault = (name) => join(app.data, 'vault', name);
const shown = (selector) => app.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
const settled = () => until('the lock screen or the browser', async () => (await shown('#master-password')) || (await shown('#address-bar')), { timeout: 20000 });
const open = async () => {
  await app.waitFor('#master-password');
  await app.type('#master-password', PASSWORD);
  await app.click('//button[normalize-space()="Kasayı aç"]');
  await app.waitFor('#address-bar', 20000);
};
const belongings = async () => {
  const { data } = await app.call('vault_snapshot');
  const [login] = await app.call('passwords_list', { query: '' });
  return { bookmarks: data.bookmarks.map((b) => [b.title, b.url]), history: data.history.map((h) => h.url), login: (await app.call('passwords_reveal', { id: login.id })).password, settings: data.settings, theme: data.theme };
};
/** The settings the older version knows: a newer one may add some. */
const same = (seen, before) => {
  for (const part of ['settings', 'theme']) for (const key of Object.keys(before[part])) assert.deepEqual(seen[part][key], before[part][key], `${part}.${key}`);
  assert.deepEqual([seen.bookmarks, seen.history, seen.login], [before.bookmarks, before.history, before.login]);
};

try {
  assert.equal((await app.call('app_info')).version, '3.0.1');
  await app.call('vault_add_bookmark', { title: 'Örnek', url: 'https://ornek.invalid/ı', folder: '' });
  await app.call('history_record', { url: 'https://gecmis.invalid/', title: 'Geçmiş' });
  await app.call('passwords_add', { input: { title: 'Örnek', url: 'https://ornek.invalid', username: 'ada', password: 'yapay-Parola-1', totp_secret: null, notes: '' } });
  await app.restart(undefined, { open: false });
  await open();
  const before = await belongings();
  step('3.0.1 made a vault with a password');

  await swap(now);
  await settled();
  assert.equal(await shown('#master-password'), true, 'it still asks');
  assert.deepEqual([(await app.call('usage_status')).mode, existsSync(vault('device.bin'))], ['protected', false]);
  await open();
  same(await belongings(), before);
  step('this version still asks for the password; everything is in place and no key was written');

  await app.call('usage_to_standard', { password: PASSWORD });
  await swap(old);
  await open();
  same(await belongings(), before);
  step('3.0.1 opens a vault in Standart use with its password');

  // Its automatic lock "session" seals the password for this Windows account: that choice is carried on as it is.
  rmSync(vault('device.bin'), { force: true });
  await app.call('session_enable', { password: PASSWORD });
  await app.call('vault_update_settings', { settings: { ...before.settings, auto_lock: 'session' } });
  await swap(now);
  await app.waitFor('#address-bar', 20000);
  assert.equal((await app.call('usage_status')).mode, 'protected');
  same(await belongings(), { ...before, settings: { ...before.settings, auto_lock: 'session' } });
  step('who chose "until I sign out of Windows" in 3.0.1 keeps exactly that');

  // A vault that never had a password, met by 3.0.1.
  app.stop();
  await until('its folder is free', () => { rmSync(join(app.data, 'vault'), { recursive: true, force: true }); return true; }, { timeout: 15000, interval: 500 });
  await app.restart(undefined, { crash: true, open: false });
  await app.waitFor('#ob-h0');
  await app.call('usage_create');
  await app.call('vault_add_bookmark', { title: 'Parolasız', url: 'https://parolasiz.invalid/', folder: '' });
  await swap(old);
  await app.waitFor('#master-password');
  for (const password of ['', PASSWORD]) await assert.rejects(app.call('vault_unlock', { password }));
  await swap(now);
  await app.waitFor('#address-bar', 20000);
  assert.equal((await app.call('vault_snapshot')).data.bookmarks[0].title, 'Parolasız');
  step('3.0.1 cannot open a vault without a password and does it no harm');
} finally {
  app.stop();
}
