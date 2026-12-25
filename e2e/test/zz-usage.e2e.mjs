// Standart and Korumalı in the real window: opening without a password, changing the mode both ways, being cut off
// in the middle of a change, and a vault whose key Windows no longer gives (another account or computer).
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Synthetic-Usage!3022';
const MARK = 'https://kalmali.example/';
const button = (name) => `//button[normalize-space()="${name}"]`;
const lockPassword = '#master-password';

describe('KUZGUN desktop — opening with and without a password', function () {
  this.timeout(120000);
  let app;
  const seen = {};

  before(async () => {
    app = await startStandalone(PASSWORD, {
      name: 'usage',
      env: { KUZGUN_E2E_STANDARD: '1' },
      beforeCreate: async (shell) => {
        await shell.waitFor('#ob-h0');
        await shell.click('main footer button');
        await shell.waitFor('#ob-h1');
        seen.undecided = await shell.evaluate(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Devam').disabled`);
        await shell.click('[data-way=standard] input');
        await shell.click(button('Devam'));
        await shell.waitFor('#ob-h2', 30000);
        await shell.click(button('KUZGUN’u başlat'));
        await shell.waitFor('#address-bar');
      },
    });
  });
  after(() => app?.stop());

  const usage = () => app.call('usage_status');
  const vault = (...name) => join(app.data, 'vault', ...name);
  const kept = async () => (await app.call('vault_snapshot'))?.data.bookmarks.some((b) => b.url === MARK);
  const cold = (crash = false) => app.restart(undefined, { open: false, crash });
  const open = () => app.waitFor('#address-bar', 20000);
  const shown = (selector) => app.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const text = () => app.evaluate('document.body.innerText');
  const settings = async () => {
    await app.type('#address-bar', 'kuzgun://settings');
    await app.enter();
    await app.waitFor('[data-testid=settings]');
    await app.click(button('Gizlilik ve güvenlik'));
    await app.waitFor('[data-testid=usage]');
  };
  const withPassword = async (word) => {
    await app.type(lockPassword, word);
    await app.click(button('Kasayı aç'));
  };

  it('asks one thing in the first run and then opens by itself, also after it was cut off', async () => {
    assert.equal(seen.undecided, true, 'nothing is chosen for the user');
    assert.deepEqual(await usage(), { mode: 'standard', offered: true, has_password: false, has_code: false });
    await app.call('vault_add_bookmark', { title: 'Kalmalı', url: MARK, folder: '' }).catch(async () => app.call('vault_add_bookmark', { title: 'Kalmalı', url: MARK }));
    assert.equal(await kept(), true);
    for (const crash of [false, true]) {
      await cold(crash);
      await open();
      assert.equal(await kept(), true);
    }
  });

  it('keeps no readable key in its files', () => {
    const files = readdirSync(vault());
    assert.ok(files.includes('device.bin'), files.join());
    for (const f of files.filter((f) => /\.(bin|vault|kv|dat)$|vault/i.test(f))) assert.ok(!readFileSync(vault(f)).includes('kalmali.example'), `${f} is readable`);
  });

  it('locks by hand, shows nothing of the vault, and opens with one press', async () => {
    await app.evaluate(`(async () => { const b = document.querySelector('[aria-label="Kasayı kilitle"]'); b.click(); })()`);
    await app.waitFor(button('KUZGUN’u aç'));
    assert.equal(await shown(lockPassword), false);
    assert.match(await text(), /bu Windows hesabını kullanan herkes açabilir/);
    assert.equal(await app.call('vault_snapshot'), null);
    await assert.rejects(app.call('vault_unlock', { password: '' }));
    await app.click(button('KUZGUN’u aç'));
    await open();
    assert.equal(await kept(), true);
  });

  it('gets a password in the settings; the old key is worth nothing afterwards', async () => {
    copyFileSync(vault('device.bin'), join(app.data, 'old.bin'));
    await settings();
    await app.click('[data-way=protected] input');
    await app.type('//label[normalize-space()="Yeni ana parola"]/../input', PASSWORD);
    await app.type('//label[normalize-space()="Yeni ana parola (tekrar)"]/../input', PASSWORD);
    await app.click(button('Korumalı kullanıma geç'));
    await app.waitFor('[data-testid=usage][data-mode=protected]', 30000);
    assert.equal(existsSync(vault('device.bin')), false);
    await cold();
    await app.waitFor(lockPassword);
    await withPassword('Synthetic-Wrong!1');
    await until('the refusal', async () => /Parola yanlış/.test(await text()));
    // Somebody puts the old key back.
    copyFileSync(join(app.data, 'old.bin'), vault('device.bin'));
    await cold();
    await app.waitFor(lockPassword);
    assert.equal((await usage()).mode, 'protected');
    await assert.rejects(app.call('usage_open'));
    await withPassword(PASSWORD);
    await open();
    assert.equal(await kept(), true);
  });

  it('goes back to Standart only with the password', async () => {
    await settings();
    await app.click('[data-way=standard] input');
    const field = '//label[normalize-space()="Onay için ana parolanız"]/../input';
    await app.type(field, 'Synthetic-Wrong!1');
    await app.click(button('Standart kullanıma geç'));
    await until('the refusal', async () => /Parola yanlış/.test(await text()));
    assert.equal((await usage()).mode, 'protected');
    await app.type(field, PASSWORD);
    await app.click(button('Standart kullanıma geç'));
    await app.waitFor('[data-testid=usage][data-mode=standard]', 30000);
    await cold();
    await open();
    assert.equal((await usage()).has_password, true, 'the password stays the way back');
  });

  it('is in one mode or the other, whole, wherever a change is cut off', async () => {
    const ended = [];
    let stayed = 0;
    for (const wait of [0, 4, 12, 30, 60, 100, 160, 260]) {
      const was = (await usage()).mode;
      // Known before, so that the end comes at that moment and not after a search for it.
      const [pid] = app.pids();
      const change = was === 'standard' ? ['usage_to_protected', { password: PASSWORD }] : ['usage_to_standard', { password: PASSWORD }];
      void app.call(...change).catch(() => {});
      await sleep(wait);
      process.kill(pid);
      await cold(true);
      const { mode } = await usage();
      if (mode === 'protected') await withPassword(PASSWORD);
      await open();
      assert.equal(await kept(), true, `cut off after ${wait} ms`);
      ended.push(`${was} ${wait} ms: ${mode}`);
      if (mode === was) stayed++;
    }
    assert.ok(stayed, 'at least one change was really cut off');
    console.log(`      ${ended.join(' | ')}`);
  });

  it('opens with the password or the code where Windows does not give the key', async () => {
    if ((await usage()).mode === 'protected') await app.call('usage_to_standard', { password: PASSWORD });
    const code = await app.call('usage_code');
    const spoil = () => {
      const file = readFileSync(vault('device.bin'));
      file[file.length - 40] ^= 1;
      writeFileSync(vault('device.bin'), file);
    };
    spoil();
    await cold();
    await app.waitFor(button('Kurtarma koduyla aç'));
    assert.match(await text(), /başka bir Windows hesabından/);
    assert.equal(await shown(lockPassword), true, 'its password still opens it');
    await app.click(button('Kurtarma koduyla aç'));
    const field = '//label[normalize-space()="Kurtarma kodu"]/../input';
    await app.type(field, code.replace(/.$/, code.endsWith('0') ? '1' : '0'));
    await app.click(button('Kasayı aç'));
    await until('the slip is noticed', async () => /yazım hatası/.test(await text()), { timeout: 20000 });
    await app.type(field, code.toLowerCase());
    await app.click(button('Kasayı aç'));
    await app.waitFor('#address-bar', 30000);
    assert.equal(await kept(), true);
    await cold();
    await open();
    // With its password on such an account the vault asks for it from then on.
    spoil();
    await cold();
    await withPassword(PASSWORD);
    await open();
    assert.equal((await usage()).mode, 'protected');
  });

  it('sets a vault aside that nothing here opens, and starts anew', async () => {
    await app.call('usage_to_standard', { password: PASSWORD });
    await assert.rejects(app.call('usage_set_aside'), 'not while it can be opened');
    // A vault that never had a password, on another account and without its code.
    app.stop();
    const fresh = await startStandalone(PASSWORD, {
      name: 'usage-aside',
      env: { KUZGUN_E2E_STANDARD: '1' },
      beforeCreate: async (shell) => {
        await shell.waitFor('#ob-h0');
        await shell.evaluate(`window.__TAURI_INTERNALS__.invoke('usage_create')`);
      },
    });
    app = fresh;
    const file = readFileSync(vault('device.bin'));
    file[file.length - 40] ^= 1;
    writeFileSync(vault('device.bin'), file);
    await cold();
    await app.click(button('Kodum yok: yeni kasayla başla'));
    await app.click(button('Yeni kasayla başla'));
    await app.waitFor('#ob-h0');
    assert.ok(existsSync(join(app.data, 'vault-kenarda-1', 'device.bin')), 'the old one is whole');
    assert.equal(existsSync(vault()), false);
  });
});
