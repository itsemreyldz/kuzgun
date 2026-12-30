// Small faults of everyday hands: a menu at the edge of the screen, Escape and what lies under it, a double click, the
// wheel over a panel, the narrowest window, and the last message at the lock. Without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { popupPage, startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';

describe('KUZGUN desktop — small faults of everyday hands', function () {
  this.timeout(240000);
  let app;
  let site;
  let base;
  const asked = [];
  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `edges-${name}.png`)], { stdio: 'pipe' });
  };
  const key = async (page, name, code, vk) => {
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code, windowsVirtualKeyCode: vk });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: vk });
  };
  const pane = async () => (await app.call('e2e_views')).find((v) => v.label.startsWith('pane-') && v.visible);
  const id = (v) => v.label.slice('pane-'.length);
  const noPopup = () => until('no menu left', async () => !(await app.call('e2e_views')).some((v) => v.label === 'popup'), { timeout: 5000 });
  const size = (width, height) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'resize.ps1'), '-ProcessId', String(app.pids()[0]), '-Width', String(width), '-Height', String(height)], { stdio: 'pipe' });

  before(async () => {
    site = createServer((req, res) => {
      asked.push(req.url);
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
      res.end(`<!doctype html><meta charset="utf-8"><title>Uzun sayfa</title><body style="height:6000px">${req.url}</body>`);
    });
    const number = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));
    base = `http://127.0.0.1:${number}/`;
    app = await startStandalone(PASSWORD, { name: 'edges', port: 0, twoRows: true });
    await app.restart();
    await app.waitFor('#address-bar');
    await app.type('#address-bar', base + 'uzun');
    await app.enter();
    await until('the page', async () => (await pane())?.url === base + 'uzun', { timeout: 15000 });
  });
  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('keeps a menu inside the screen when its button stands at the very edge', async () => {
    await app.call('window_place', { screen: '0' });
    await sleep(500);
    await app.click('[aria-label="Diğer araçlar"]');
    const page = await popupPage(app.port());
    await until('its lines', () => page.evaluate(`document.querySelectorAll('[role=menuitem]').length > 3`));
    await sleep(300);
    const at = await page.evaluate(`({ x: screenX, y: screenY, r: screenX + innerWidth, b: screenY + innerHeight, sx: screen.availLeft, sy: screen.availTop, sr: screen.availLeft + screen.availWidth, sb: screen.availTop + screen.availHeight })`);
    assert.ok(at.x >= at.sx - 1 && at.y >= at.sy - 1 && at.r <= at.sr + 1 && at.b <= at.sb + 1, JSON.stringify(at));
    shot('menu');
    await key(page, 'Escape', 'Escape', 27);
    await noPopup();
  });

  it('closes one layer with one Escape, and gives the keyboard back', async () => {
    await app.click('[aria-label^="Parolalar"]');
    await app.waitFor('aside');
    await app.evaluate(`document.querySelector('[aria-label="Diğer araçlar"]').focus()`);
    await app.click('[aria-label="Diğer araçlar"]');
    const page = await popupPage(app.port());
    await until('the menu', () => page.evaluate(`document.querySelectorAll('[role=menuitem]').length > 3`));
    await key(page, 'Escape', 'Escape', 27);
    await noPopup();
    await sleep(500);
    assert.equal(await app.evaluate(`!!document.querySelector('aside')`), true, 'the panel under the menu stays');
    assert.equal(await app.evaluate(`document.activeElement?.getAttribute('aria-label')`), 'Diğer araçlar');
    await key(app, 'Escape', 'Escape', 27);
    await until('the panel goes with the next one', () => app.evaluate(`!document.querySelector('aside')`));
  });

  it('does a thing once for a double click', async () => {
    const twice = (selector) => app.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.click(); e.click(); })()`);
    const before = asked.filter((u) => u === '/uzun').length;
    await twice('[aria-label="Yenile"]');
    await sleep(1200);
    const loads = asked.filter((u) => u === '/uzun').length - before;
    assert.ok(loads >= 1 && loads <= 2, `${loads} loads`);
    // The star: a second click must not make a second bookmark.
    await twice('[aria-label*="ekle" i][aria-label*="yer im" i], [aria-label*="Yer imlerine ekle"]').catch(() => assert.fail('no star'));
    await sleep(900);
    const { data } = await app.call('vault_snapshot');
    assert.ok(data.bookmarks.filter((k) => k.url === base + 'uzun').length <= 1, 'one bookmark at the most');
    await key(app, 'Escape', 'Escape', 27);
  });

  it('leaves the page where it is while the wheel turns over a panel', async () => {
    await app.click('[aria-label^="Parolalar"]');
    await app.waitFor('aside');
    const spot = await app.evaluate(`(() => { const r = document.querySelector('aside').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.bottom - 40 }; })()`);
    for (let i = 0; i < 5; i++) await app.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...spot, deltaX: 0, deltaY: 300 });
    await sleep(400);
    assert.equal(await app.call('e2e_pane_read', { id: id(await pane()), script: 'scrollY' }), 0);
    assert.equal(await app.evaluate('document.scrollingElement.scrollTop'), 0);
    await key(app, 'Escape', 'Escape', 27);
    await until('the panel gone', () => app.evaluate(`!document.querySelector('aside')`));
  });

  it('cuts nothing off the top bar in the narrowest window', async () => {
    size(640, 480);
    await until('the narrowest window', async () => (await app.evaluate('innerWidth')) < 700, { timeout: 5000 });
    await sleep(500);
    const width = await app.evaluate('innerWidth');
    const out = await app.evaluate(`[...document.querySelectorAll('header button, header input')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && !e.closest('[role=tablist]') && (r.left < -1 || r.right > innerWidth + 1); }).map((e) => e.getAttribute('aria-label') || e.id)`);
    shot('narrow');
    assert.deepEqual(out, [], `at ${width}`);
    const field = await app.evaluate(`document.querySelector('#address-bar').getBoundingClientRect().width`);
    assert.ok(field >= 120, `the address field is ${field} wide at ${width}`);
    // The lock and the menu are never what gives way.
    for (const name of ['Kasayı kilitle', 'Diğer araçlar', 'Kalkan denetimi']) assert.ok(await app.evaluate(`(document.querySelector('header [aria-label="${name}"]')?.getBoundingClientRect().width ?? 0) > 20`), name);
    size(1200, 800);
  });

  it('takes the last message along when it locks', async () => {
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await app.type('#address-bar', base + 'banka');
    await app.enter();
    await until('the page', async () => (await pane())?.url === base + 'banka', { timeout: 15000 });
    await app.evaluate(`window.__TAURI_INTERNALS__.invoke('e2e_menu_pick', { id: ${JSON.stringify(id(await pane()))}, action: 'basket' })`);
    await until('the message', () => app.evaluate(`document.body.innerText.includes('Sepete eklendi')`));
    await app.click('[aria-label="Kasayı kilitle"]');
    await app.waitFor('input[type=password]');
    assert.equal(await app.evaluate(`document.body.innerText.includes('Sepete eklendi')`), false);
  });
});
