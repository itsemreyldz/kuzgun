// Updates from a signed server on this computer, in copies that believe they are installed: found, fetched, checked,
// refused, retried. The test build starts no installer; it says what one did.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHOTS, sleep, until } from './helpers.mjs';
import { startReleases } from './releases.mjs';
import { startStandalone } from './standalone.mjs';

const NOTES = `# Türkçe
## Yenilikler
- Yeni sekmeye kar, yağmur ve daha sekiz ortam geldi.
- Güncellemeler artık çalışırken iner, hazır olunca size sorulur.
## Güvenlik
- İndirilen kurulum dosyası iki ayrı imzayla denetlenir.
# English
## New
- Snow, rain and eight more scenes for the new tab.
## Security
- The installer is checked against two signatures.
`;
const NEWER = '99.0.0';
const BETA = '//div[normalize-space(text())="Beta sürümleri"]/../../button[@role="switch"]';

/** Pictures of the screen as it is, light and dark. */
async function pictures(app, name) {
  mkdirSync(SHOTS, { recursive: true });
  for (const look of ['light', 'dark']) {
    await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: look }] });
    await until(`${look} look`, () => app.evaluate(`document.documentElement.dataset.mode === '${look}'`));
    await sleep(700);
    const { result } = await app.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(SHOTS, `guncelleme-${name}-${look}.png`), Buffer.from(result.data, 'base64'));
  }
  await app.send('Emulation.setEmulatedMedia', { features: [] });
}

const status = (app) => app.call('update_status');
const settled = (app) => until('the updater rests', async () => { const s = await status(app); return ['checking', 'downloading', 'verifying'].includes(s.stage) ? null : s; }, { timeout: 30000 });
/** Ask by hand and wait for the end of whatever that starts. */
const ask = async (app) => (await app.call('update_check'), settled(app));
const words = (app) => app.evaluate(`document.querySelector('[data-testid="update-page"]')?.innerText ?? ''`);
const says = (app, text) => until(`the page says “${text}”`, async () => (await words(app)).includes(text));
const press = (app, name) => app.click(`//button[normalize-space(.)="${name}"]`);
async function openPage(app) {
  await app.type('#address-bar', 'kuzgun://settings');
  await app.enter();
  await app.waitFor('[data-testid="settings"]');
  await app.click('//nav//button[normalize-space(.)="Yazılım güncelleme"]');
  await app.waitFor('[data-testid="update-page"]');
}

describe('KUZGUN desktop — updates from a signed server', function () {
  this.timeout(240000);
  let releases, app;
  const plan = (next) => {
    for (const k of Object.keys(releases.plan)) delete releases.plan[k];
    Object.assign(releases.plan, { version: NEWER, notes: NOTES }, next);
  };

  before(async () => {
    releases = await startReleases({ version: '0.0.1' });
    app = await startStandalone('update-test-passphrase', { name: 'updates', env: { ...releases.env, KUZGUN_E2E_UPDATE_RUN: 'fail', KUZGUN_E2E_METERED: '0' } });
    await app.restart();
    await openPage(app);
  });
  after(async () => {
    app?.stop();
    await releases?.close();
  });

  it('says "up to date" with the hour of the check, and offers nothing older', async () => {
    await press(app, 'Şimdi denetle');
    await says(app, 'KUZGUN Lykia güncel.');
    assert.match(await words(app), /Son denetim: /);
    assert.equal(releases.fetched(), 0);
    await pictures(app, 'guncel');
  });

  it('does not say so when the answer is wrong', async () => {
    plan({ version: '0.0.1', forge: 'manifest' });
    assert.deepEqual([(await ask(app)).stage, (await status(app)).reason], ['failed', 'signature']);
    await says(app, 'İmza doğrulanamadı');
    plan({ status: 500 });
    assert.deepEqual([(await ask(app)).stage, (await status(app)).reason], ['failed', 'manifest']);
    assert.ok(!(await words(app)).includes('KUZGUN Lykia güncel.'));
  });

  it('keeps a beta release from who did not ask for one', async () => {
    plan({ version: '0.0.1', beta: '99.1.0-beta.1' });
    assert.equal((await ask(app)).stage, 'current');
    await app.click(BETA);
    const found = await until('the beta release', async () => { const s = await ask(app); return s.version ? s : null; });
    assert.deepEqual([found.version, found.stage], ['99.1.0-beta.1', 'ready']);
    await app.click(BETA);
    await until('stable again', async () => (await ask(app)).stage === 'current');
  });

  it('refuses a package that is damaged, or signed by somebody else', async () => {
    plan({ damage: true });
    assert.deepEqual([(await ask(app)).stage, (await status(app)).reason], ['failed', 'integrity']);
    await says(app, 'silindi');
    plan({ forge: 'package' });
    assert.deepEqual([(await ask(app)).stage, (await status(app)).reason], ['failed', 'signature']);
    await says(app, 'dosya kullanılmadı');
    await pictures(app, 'imza');
    await assert.rejects(app.call('update_install', { version: NEWER }), /changed/);
  });

  it('survives a connection that ends half-way, and goes on when asked', async () => {
    plan({ cut: 0.5 });
    assert.deepEqual([(await ask(app)).stage, (await status(app)).reason], ['failed', 'network']);
    await says(app, 'yarıda kaldı');
    plan({});
    await press(app, 'Yeniden dene');
    await says(app, 'Güncelleme hazır.');
    const before = releases.fetched();
    assert.equal((await ask(app)).stage, 'ready');
    assert.equal(releases.fetched(), before, 'the same version is not fetched twice');
  });

  it('shows the news and the technical version only when asked', async () => {
    assert.ok(!(await words(app)).includes(NEWER));
    assert.match(await words(app), /Güvenlik düzeltmesi içerir/);
    await pictures(app, 'hazir');
    await press(app, 'Yenilikleri göster');
    await app.waitFor('[role=dialog]');
    assert.match(await app.evaluate(`document.querySelector('[role=dialog]').innerText`), /Yeni sekmeye kar/);
    await pictures(app, 'yenilikler');
    await app.evaluate(`[...document.querySelectorAll('[role=dialog] button')].at(-1).click()`);
    await press(app, 'Ayrıntıları göster');
    await says(app, NEWER);
  });

  it('keeps the running version when the installer does not start', async () => {
    await press(app, 'Yeniden başlat ve güncelle');
    await says(app, 'Kurulum tamamlanmadı');
    assert.equal((await status(app)).reason, 'installer');
    assert.equal(await app.evaluate(`!!document.querySelector('[data-testid="browser"]')`), true);
  });

  it('shows a real share of a slow download and stops it when asked', async () => {
    plan({ version: '99.0.1', slow: 160 });
    void app.call('update_check').catch(() => {});
    const shares = new Set();
    await until('the bar moves', async () => {
      const now = await app.evaluate(`document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')`);
      if (now) shares.add(Number(now));
      return shares.size > 3;
    });
    await pictures(app, 'iniyor');
    await press(app, 'İndirmeyi durdur');
    const s = await settled(app);
    assert.equal(s.stage, 'found');
    await pictures(app, 'bulundu');
  });

  it('tells "no connection" from "up to date"', async () => {
    await releases.close();
    assert.equal((await ask(app)).stage, 'offline');
    await says(app, 'Denetlenemedi: bağlantı yok.');
    await app.waitFor('//button[normalize-space(.)="Yeniden dene"]');
    await pictures(app, 'cevrimdisi');
  });
});

describe('KUZGUN desktop — updates that wait and updates that arrived', function () {
  this.timeout(240000);
  let releases, app;

  before(async () => {
    releases = await startReleases({ version: NEWER, notes: NOTES });
    app = await startStandalone('update-test-passphrase', { name: 'updates-metered', env: { ...releases.env, KUZGUN_E2E_UPDATE_RUN: 'ends', KUZGUN_E2E_METERED: '1' } });
    await app.restart();
  });
  after(async () => {
    app?.stop();
    await releases?.close();
  });

  it('leaves the download to the user on a metered connection', async () => {
    const s = await ask(app);
    assert.deepEqual([s.stage, s.metered, releases.fetched()], ['found', true, 0]);
    assert.equal(await app.evaluate(`document.querySelector('[aria-label="Diğer araçlar"]').hasAttribute('data-news')`), true);
    await openPage(app);
    await says(app, 'Bağlantınız ölçülü olduğu için');
    await press(app, 'Şimdi güncelle');
    await says(app, 'Güncelleme hazır.');
    assert.equal(releases.fetched(), 1);
  });

  it('says after the restart that the old version is still the one that runs', async () => {
    await app.restart(() => press(app, 'Yeniden başlat ve güncelle'));
    const s = await until('the news of the start', async () => { const x = await status(app); return x.reason ? x : null; });
    assert.deepEqual([s.stage, s.reason], ['failed', 'installer']);
  });

  it('tells once what an update that arrived has brought', async () => {
    const { version } = await app.call('app_info');
    const journal = { checked_ms: Date.now(), started: { version, from: '2.0.1', date: '2026-12-24T09:00:00Z', notes: NOTES, at_ms: Date.now(), tries: 1 } };
    writeFileSync(join(app.data, 'updates.json'), JSON.stringify(journal));
    await app.restart();
    await app.waitFor('[data-testid="just-updated"]', 20000);
    await pictures(app, 'geldi');
    await app.click('//section[@data-testid="just-updated"]//button[normalize-space(.)="Yenilikleri göster"]');
    await app.waitFor('[role=dialog]');
    await app.evaluate(`[...document.querySelectorAll('[role=dialog] button')].at(-1).click()`);
    await until('it is gone', () => app.evaluate(`!document.querySelector('[data-testid="just-updated"]')`));
    await app.restart();
    await sleep(1500);
    assert.equal(await app.evaluate(`!!document.querySelector('[data-testid="just-updated"]')`), false);
  });
});
