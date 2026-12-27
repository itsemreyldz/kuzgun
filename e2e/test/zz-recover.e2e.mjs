// What comes back after KUZGUN was cut off, once and twice. Runs without WebDriver.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until, RUN } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN desktop — after a crash', function () {
  this.timeout(240000);
  let app;
  let site;
  const file = join(RUN, 'recover', 'KuzgunData', 'last-run.json');
  const pages = async () => (await app.call('e2e_views')).filter((v) => v.label.startsWith('pane-')).map((v) => v.url);
  const card = () => app.evaluate(`document.querySelector('[data-testid="recovery"]')?.innerText ?? ''`);
  const press = (name) => app.click(`//button[normalize-space()="${name}"]`);
  const visit = async (path) => {
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await app.type('#address-bar', site.url + path);
    await app.enter();
    await until(`the page ${path}`, async () => (await pages()).includes(site.url + path), { timeout: 15000 });
  };
  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `recover-${name}.png`)], { stdio: 'pipe' });
  };

  before(async () => {
    site = await startSite();
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'recover', port: 0, twoRows: true });
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, restore_session: true } });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  it('says nothing after an ordinary end, and keeps no address outside the vault', async () => {
    assert.equal(await card(), '');
    await visit('makale');
    await visit('second');
    await until('the session with its front', () => existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).front === 1, { timeout: 10000 });
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))).sort(), ['cut_off', 'front']);
  });

  it('asks after a crash and does not begin with the page that was in front', async () => {
    await app.restart(undefined, { crash: true });
    await until('the card', async () => /son kez düzgün kapanmadı/.test(await card()), { timeout: 10000 });
    assert.match(await card(), /İkinci Sayfa[\s\S]*Kapanırken öndeydi/);
    assert.deepEqual(await pages(), [], 'nothing was loaded');
    await sleep(400);
    shot('once');
    await press('Seçilenleri aç');
    await until('the other page', async () => (await pages()).includes(`${site.url}makale`), { timeout: 15000 });
    assert.ok(!(await pages()).includes(`${site.url}second`));
  });

  it('loads nothing by itself after a second crash in a row', async () => {
    // The session has to be saved with the tab in front.
    await until('the front', () => JSON.parse(readFileSync(file, 'utf8')).front !== null, { timeout: 10000 });
    await app.restart(undefined, { crash: true });
    await until('the card', async () => /Üst üste 2 kez/.test(await card()), { timeout: 10000 });
    shot('twice');
    await press('Seçilenleri aç');
    await until('the tab', () => app.evaluate(`document.querySelectorAll('[role="tab"][data-tab]').length > 1`), { timeout: 5000 });
    await sleep(1500);
    assert.deepEqual(await pages(), []);
  });

  it('has a note of each, which can be read, deleted and switched off', async () => {
    const report = () => app.call('health_report', { faults: [] });
    const runs = async () => (await report()).split('\n').filter((l) => / \| run \| /.test(l));
    // Two in the same minute are one note.
    assert.ok([1, 2].includes((await runs()).length));
    assert.match((await runs())[0], /^\d{4}-\d\d-\d\d \d\d:\d\d \| \d+\.\d+\.\d+/);
    assert.ok(!(await report()).includes('127.0.0.1'), 'no address of a page');
    await app.call('health_notes_clear');
    assert.deepEqual([await app.call('health_notes'), (await report()).includes('Unexpected stops')], [[true, 0], false]);
    await app.call('health_notes_keep', { on: false });
    await app.restart(undefined, { crash: true });
    await until('the card', async () => /son kez|Üst üste/.test(await card()), { timeout: 10000 });
    assert.deepEqual(await app.call('health_notes'), [false, 0]);
    await app.call('health_notes_keep', { on: true });
  });

  it('forgets the crashes with the next ordinary end', async () => {
    await app.restart();
    await sleep(1000);
    assert.equal(await card(), '');
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).cut_off, 0);
  });
});
