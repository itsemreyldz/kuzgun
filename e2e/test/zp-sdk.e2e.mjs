// Split-key recovery, third-party packages and the quick launcher in the real window.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { findSetting, closeSettings, invoke, ROOT, SHOTS, session, shot, sleep, toggleSetting, tool, typeAddress, until, visiblePanes, typeInPalette } from './helpers.mjs';
import { PICK_DIR, unlock } from './hooks.mjs';
import { startSite } from './server.mjs';

// The password the first-run test chose, and the one recovery sets.
const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const NEW_PASSWORD = 'Yeni-Kurtarma-9!qXz';

const $ = (selector) => session.browser.$(selector);
const press = async (selector) => {
  const element = await $(selector);
  await element.waitForClickable({ timeout: 15000 });
  await element.click();
};
const aside = (text) => press(`//aside//button[normalize-space()="${text}"]`);
const field = async (label, value) => (await $(`//label[normalize-space()="${label}"]/../input`)).setValue(value);
const settings = async (text) => (await findSetting(`//section[@data-testid="settings"]//button[normalize-space()="${text}"]`), press(`//section[@data-testid="settings"]//button[normalize-space()="${text}"]`));

let site;
let store;

describe('KUZGUN desktop — recovery parts, packages and the quick bar', function () {
  before(async () => {
    site = await startSite();
    // The repository's own store folder, as GitHub would serve it.
    store = createServer((req, res) => {
      try {
        res.end(readFileSync(join(ROOT, '..', 'store', basename(req.url))));
      } catch {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise((done) => store.listen(0, '127.0.0.1', done));
    writeFileSync(join(PICK_DIR, 'store.txt'), `http://127.0.0.1:${store.address().port}/`);
  });
  after(() => {
    rmSync(join(PICK_DIR, 'store.txt'), { force: true });
    store.close();
    site.close();
  });

  it('brings the window back from the tray while a page is open', async () => {
    await typeAddress(new URL('/makale', site.url).href);
    await until('the article', async () => (await visiblePanes()).some((v) => v.title), { timeout: 30000 });
    await invoke('plugin:window|minimize', { label: 'main' });
    await until('minimized', () => invoke('plugin:window|is_minimized', { label: 'main' }));
    await invoke('e2e_tray', { id: 'show' });
    await until('restored', async () => !(await invoke('plugin:window|is_minimized', { label: 'main' })), { timeout: 8000 });
  });

  it('sets a new password with two of three recovery parts', async () => {
    await tool('Ayarlar');
    await settings('Parçalar oluştur');
    await field('Onay için ana parolanız', PASSWORD);
    await settings('Parçaları oluştur');
    await $('[data-testid="share"]').waitForDisplayed({ timeout: 90000 });
    const parts = await session.browser.execute(() => [...document.querySelectorAll('[data-testid="share"]')].map((e) => e.textContent));
    assert.equal(parts.length, 3);
    await settings('Parçaları sakladım');
    await closeSettings();

    await press('[aria-label="Kasayı kilitle"]');
    await press('button=Parolamı unuttum: kurtarma parçalarıyla aç');
    await field('Parça 1', parts[2].toLowerCase());
    await field('Parça 2', parts[0]);
    await field('Yeni ana parola', NEW_PASSWORD);
    await field('Yeni ana parola (tekrar)', NEW_PASSWORD);
    await press('button=Aç ve parolayı değiştir');
    await $('[data-testid="browser"]').waitForDisplayed({ timeout: 120000 });

    assert.equal(await invoke('shares_status'), null, 'used parts are void');
    await press('[aria-label="Kasayı kilitle"]');
    await unlock(NEW_PASSWORD);
    // The suites that follow open the vault with the first password.
    await invoke('vault_change_password', { newPassword: PASSWORD });
  });

  it('installs a tool from the store and runs it on the open page', async () => {
    await typeAddress(new URL('/makale', site.url).href);
    await until('the article', async () => (await visiblePanes()).some((v) => v.title), { timeout: 30000 });
    await press('[aria-label="Komut paleti"]');
    await typeInPalette('Yerleşik eklentiler');
    await press('//aside//button[@role="tab" and normalize-space()="Mağaza"]');
    await aside('Mağazayı getir');
    await aside('İncele: Okuma süresi');
    await press('//section[@aria-label="Yükleme onayı"]//button[normalize-space()="Yükle"]');
    await aside('Aç: Okuma süresi');
    await aside('Çalıştır');
    const answer = await $('[data-testid="tool-answer"]');
    await answer.waitForDisplayed({ timeout: 15000 });
    assert.match(await answer.getText(), /sözcük, yaklaşık \d+ dakika/);
    await shot('magaza-arac');
    await aside('Yüklü paketler');
  });

  it('paints the interface with a theme from the store, and back', async () => {
    const ground = () => session.browser.execute(() => getComputedStyle(document.documentElement).getPropertyValue('--kz-bg').trim().toLowerCase());
    const before = await ground();
    await aside('İncele: Gece mavisi');
    await press('//section[@aria-label="Yükleme onayı"]//button[normalize-space()="Yükle"]');
    await aside('Temayı kullan');
    await until('the new ground', async () => (await ground()) === '#08101f');
    await shot('magaza-tema');
    await aside('Temayı kapat');
    await until('the old ground', async () => (await ground()) === before);
    await press('[aria-label="Paneli kapat"]');
  });

  const NOTICE = '//section[@data-testid="settings"]//div[@role="alert"]';
  const status = () => invoke('launcher_status');
  const windows = async () => (await session.browser.getWindowHandles()).length;
  const holder = (...args) => ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'hold-keys.ps1'), ...args];
  /** The keys open the bar from anywhere, and close it again. */
  const keysWork = async () => {
    const before = await windows();
    await invoke('e2e_launcher_keys');
    await until('the quick bar window', async () => (await windows()) === before + 1, { timeout: 20000 });
    await invoke('e2e_launcher_keys');
    await until('the window is gone', async () => (await windows()) === before, { timeout: 8000 });
  };

  it('takes Alt+Space when Windows gives it, and says so when another program has it', async () => {
    const free = /FREE=True/.test(execFileSync('powershell', holder('-Probe'), { encoding: 'utf8' }));
    console.log(`      (Alt+Space is ${free ? 'free' : 'held by another program'} on this computer)`);
    await tool('Ayarlar');
    await toggleSetting('Hızlı çubuk');
    if (free) {
      await until('the keys are ours', async () => (await status()).listening, { timeout: 8000 });
      assert.equal(await (await $(NOTICE)).isExisting(), false);
      await keysWork();
    } else {
      await (await $(NOTICE)).waitForDisplayed({ timeout: 8000 });
      assert.equal((await status()).listening, false);
    }
    await toggleSetting('Hızlı çubuk');
    await until('no keys are held', async () => !(await status()).listening, { timeout: 8000 });
    await closeSettings();
  });

  it('names the conflict, moves to free keys with one press and gives them back', async () => {
    // Whoever holds the keys on this computer, from here on somebody does.
    const other = spawn('powershell', holder(), { stdio: ['pipe', 'pipe', 'inherit'] });
    let output = '';
    other.stdout.on('data', (d) => (output += d));
    try {
      await until('another program has the keys', () => /FREE=/.test(output), { timeout: 20000 });
      await tool('Ayarlar');
      await toggleSetting('Hızlı çubuk');
      await (await $(NOTICE)).waitForDisplayed({ timeout: 8000 });
      assert.match(await (await $(NOTICE)).getText(), /Alt\+Space başka bir programda kayıtlı/);
      await (await $(NOTICE)).scrollIntoView({ block: 'center' });
      await shot('hizli-cubuk-cakisma');
      const { spare } = await status();
      assert.ok(spare, 'free keys are offered');
      await press(`${NOTICE}//button`);
      await until('the new keys are ours', async () => (await status()).listening, { timeout: 8000 });
      await (await $(NOTICE)).waitForExist({ timeout: 5000, reverse: true });
      await shot('hizli-cubuk-tus');
      await keysWork();
      const kept = (await invoke('vault_snapshot')).data.settings;
      assert.deepEqual([kept.launcher, kept.shortcuts.launcher], [true, spare], 'kept in the vault');
      await press('[aria-label="Hızlı çubuğu aç varsayılana dönsün"]');
      await (await $(NOTICE)).waitForDisplayed({ timeout: 8000 });
      await toggleSetting('Hızlı çubuk');
      await until('no keys are held', async () => !(await status()).listening, { timeout: 8000 });
      await closeSettings();
    } finally {
      other.stdin.end('quit\n');
      await new Promise((done) => (other.exitCode === null ? other.once('exit', done) : done()));
    }
  });

  it('searches and calculates in the quick bar, and gives it no other power', async () => {
    await invoke('vault_add_bookmark', { title: 'Kuzgun Arama Denemesi', url: new URL('/makale', site.url).href, folder: '' });

    const main = await session.browser.getWindowHandle();
    const before = new Set(await session.browser.getWindowHandles());
    await invoke('e2e_launcher_toggle');
    const handle = await until('the quick bar window', async () => (await session.browser.getWindowHandles()).find((h) => !before.has(h)), { timeout: 20000 });
    await session.browser.switchToWindow(handle);
    const box = await $('[aria-label="Hızlı çubuk"]');
    await box.waitForDisplayed({ timeout: 20000 });
    // Only as tall as what it shows: nothing found yet, so no empty room under the field.
    const height = () => session.browser.execute(() => innerHeight);
    const short = await until('the bar without results', async () => ((h) => h < 160 && h)(await height()), { timeout: 5000 });
    await box.setValue('arama deneme');
    await $('//li[@role="option"]//span[normalize-space()="Kuzgun Arama Denemesi"]').waitForDisplayed({ timeout: 8000 });
    await until('the bar grows with its results', async () => (await height()) > short + 20, { timeout: 5000 });
    await box.setValue('(12+8)*2,5');
    assert.equal(await (await $('[data-testid="launcher-sum"]')).getText(), '= 50');
    // The engine's own picture: screen protection keeps the window out of screenshots.
    await session.browser.saveScreenshot(join(SHOTS, 'hizli-cubuk.png'));

    // This window may call its own commands and nothing else.
    for (const [cmd, args] of [['passwords_list', { query: '' }], ['vault_snapshot', {}]]) {
      await assert.rejects(invoke(cmd, args), /forbidden/, `${cmd} must be refused`);
    }
    await assert.rejects(invoke('plugin:window|close', { label: 'main' }), /not allowed/);
    await session.browser.execute(() => void window.__TAURI_INTERNALS__.invoke('spotlight_close'));
    await session.browser.switchToWindow(main);
    await until('the window is gone', async () => (await session.browser.getWindowHandles()).length === before.size, { timeout: 8000 });
    await sleep(100);
  });
});
