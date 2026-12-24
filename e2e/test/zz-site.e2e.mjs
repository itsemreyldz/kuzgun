// What one site may use and what it keeps, in the real window with a synthetic camera. Runs without WebDriver.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN desktop — one site', function () {
  this.timeout(240000);
  let app;
  let site;
  let micGiven = 0;

  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `site-${name}.png`)], { stdio: 'pipe' });
  };
  const panes = async () => (await app.call('e2e_views')).filter((v) => v.label.startsWith('pane-'));
  const read = (id, script) => app.call('e2e_pane_read', { id, script });
  const ready = (part) => until(`a loaded page at ${part}`, async () => {
    const v = (await panes()).find((x) => x.visible && x.url.includes(part));
    const id = v?.label.slice('pane-'.length);
    return id && (await read(id, `document.readyState === 'complete' && location.href.includes(${JSON.stringify(part)})`).catch(() => false)) ? id : null;
  }, { timeout: 25000, interval: 250 });
  /** Asks the way a site does; the tracks stay open under `window.kayit`. */
  const ask = async (id, what) => {
    await read(id, `(window.sonuc = null, navigator.mediaDevices.getUserMedia(${JSON.stringify(what)}).then((s) => { (window.kayit ??= []).push(s); window.sonuc = 'granted'; }, (e) => { window.sonuc = e.name; }), true)`);
    return until('an answer', () => read(id, 'window.sonuc'), { timeout: 8000 });
  };
  const chip = () => app.evaluate(`document.querySelector('[data-testid="permission-chip"]')?.getAttribute('aria-label') ?? ''`);
  const card = async () => {
    await app.click('//button[@aria-label="Kalkan denetimi"]');
    await app.waitFor('//section[@aria-label="Site izinleri"]');
  };

  before(async () => {
    site = await startSite();
    // Without this the test engine says yes to everything by itself.
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'site', port: 0, env: { KUZGUN_E2E_CHECK_PERMISSIONS: '1' } });
    await app.restart();
    await app.waitFor('#address-bar');
    await app.type('#address-bar', `${site.url}makale`);
    await app.enter();
    await ready('/makale');
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  it('refuses the camera first, and gives it for the time the user picks', async () => {
    const id = await ready('/makale');
    assert.equal(await ask(id, { video: true }), 'NotAllowedError');
    await until('the refusal beside the address', async () => (await chip()) === 'Kamera istendi ve engellendi', { timeout: 5000 });
    await app.click('//button[@data-testid="permission-chip"]');
    await app.click('//button[@aria-label="Kamera izni ver"]');
    await sleep(300);
    shot('ask');
    await app.click('//div[@role="group"][@aria-label="Kamera izninin süresi"]//button[contains(., "10 dakika")]');
    await until('the permission beside the address', async () => /^Kamera izni açık: \d\d:\d\d saatine kadar$/.test(await chip()), { timeout: 5000 });
    await app.click('//button[@aria-label="Kapat"]');
    assert.equal(await ask(await ready('/makale'), { video: true }), 'granted');
    assert.equal(await ask(id, { audio: true }), 'NotAllowedError', 'the microphone was not part of it');
    // Runs out while the other tests go on.
    const origin = new URL(site.url).origin;
    await app.call('site_grant', { tab: id, origin, what: 'microphone', minutes: 1 });
    micGiven = Date.now();
    await assert.rejects(app.call('site_grant', { tab: id, origin: 'https://elsewhere.example', what: 'camera', minutes: 1 }), 'a page that moved on gets nothing');
  });

  it('takes the camera back by closing the page that uses it', async () => {
    const id = await ready('/makale');
    assert.equal(await read(id, `window.kayit[0].getVideoTracks()[0].readyState`), 'live');
    await card();
    await sleep(300);
    shot('given');
    await app.click('//button[@aria-label="Kamera iznini geri al"]');
    await app.click('//button[@aria-label="Kapat"]');
    const again = await until('a page made anew', async () => {
      const now = await ready('/makale');
      return (await read(now, 'typeof window.kayit')) === 'undefined' ? now : null;
    }, { timeout: 15000 });
    assert.equal(await ask(again, { video: true }), 'NotAllowedError');
  });

  it('leaves the Shield off for a while on this site only', async () => {
    const id = await ready('/makale');
    const ad = (source) => app.call('shield_check', { url: 'https://doubleclick.net/x.js', sourceUrl: source, resourceType: 'script' }).then((v) => JSON.stringify(v).toLowerCase().includes('block'));
    assert.equal(await ad(site.url), true);
    await card();
    await app.click('//p[contains(., "Kısa süreliğine kapat")]/following-sibling::button[contains(., "10 dakika")]');
    await app.waitFor('//p[contains(., "saatine kadar kapalı")]');
    assert.deepEqual([await ad(site.url), await ad('https://news.example/')], [false, true]);
    await sleep(300);
    shot('pause');
    await app.click('//button[contains(., "Şimdi aç")]');
    await until('the shield back', () => ad(site.url), { timeout: 5000 });
    await app.click('//button[@aria-label="Kapat"]');
    assert.ok(id);
  });

  it('erases what the site keeps after saying what goes, and nothing of another site', async () => {
    const other = site.url.replace('127.0.0.1', 'localhost');
    const keep = `document.cookie = 'oturum=1; Max-Age=600; Path=/', localStorage.setItem('not', 'x'.repeat(5000)), true`;
    const kept = `[document.cookie.includes('oturum=1'), localStorage.getItem('not') !== null]`;
    await app.type('#address-bar', `${other}second`);
    await app.enter();
    await read(await ready('localhost'), keep);
    await app.type('#address-bar', `${site.url}makale?veri=1`);
    await app.enter();
    const id = await ready('/makale?veri=1');
    await read(id, keep);
    await app.click('//button[@aria-label="Kalkan denetimi"]');
    await app.click('//button[@aria-expanded="false"][normalize-space()="Site verisi"]');
    await app.waitFor('//p[contains(., "1 çerez, 4,9 KB yerel veri")]');
    await app.click('//section[@aria-label="Site verisi"]//button[contains(., "Site verisini sil")]');
    assert.deepEqual(await read(id, kept), [true, true], 'nothing goes before the answer');
    await sleep(300);
    shot('erase');
    await app.click('//div[@role="group"][@aria-label="Site verisini sil"]//button[text()="Sil"]');
    await until('an empty site', async () => JSON.stringify(await read(await ready('/makale?veri=1'), kept)) === '[false,false]', { timeout: 20000 });
    await app.type('#address-bar', `${other}second`);
    await app.enter();
    assert.deepEqual(await read(await ready('localhost'), kept), [true, true], 'the other site keeps its own');
  });

  it('ends a permission by itself when its time is over', async () => {
    await app.type('#address-bar', `${site.url}makale?son=1`);
    await app.enter();
    await ready('/makale?son=1');
    await until('the permission still beside the address', async () => (await chip()).includes('Mikrofon izni açık'), { timeout: 5000 });
    await until('the end of the minute', async () => !(await chip()).includes('Mikrofon izni açık'), { timeout: Math.max(5000, micGiven + 66000 - Date.now()), interval: 500 });
    assert.ok(Date.now() - micGiven >= 59000, 'not before its time');
    assert.equal(await ask(await ready('/makale?son=1'), { audio: true }), 'NotAllowedError');
  });
});
