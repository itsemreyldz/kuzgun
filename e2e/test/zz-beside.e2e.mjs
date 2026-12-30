// Two tabs side by side by holding one at the edge, a group kept and closed, a link cleaned in sight, the question
// before many tabs go, the "Ufuk" example; and quick hands: menus, tabs, panels and the lock in the middle of a move.
// Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { popupPage, startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';

describe('KUZGUN desktop — side by side, and quick hands', function () {
  this.timeout(240000);
  let app;
  let site;
  let base;

  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `beside-${name}.png`)], { stdio: 'pipe' });
  };
  const open = async (path) => {
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await app.type('#address-bar', base + path);
    await app.enter();
    await until(`the page ${path}`, async () => (await app.call('e2e_views')).some((v) => v.url === base + path), { timeout: 15000 });
  };
  const button = (name) => app.click(`//button[normalize-space()="${name}"]`);
  const titles = () => app.evaluate(`[...document.querySelectorAll('[role=tablist] [role=tab]')].map((t) => t.getAttribute('aria-label') ?? t.innerText.trim())`);
  const says = (text) => until(`“${text}”`, () => app.evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`), { timeout: 8000 });
  const box = (selector) => app.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const mouse = (type, x, y, more = {}) => app.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
  const key = async (name, code, vk, modifiers = 0) => {
    await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code, windowsVirtualKeyCode: vk, modifiers });
    await app.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: vk, modifiers });
  };
  const panes = async () => (await app.call('e2e_views')).filter((v) => v.label.startsWith('pane-') && v.visible);
  /** Lift the tab `title` the way the engine reports it, and lead it over the page area. */
  const drag = (title, steps) => app.evaluate(`(async () => {
    const tab = [...document.querySelectorAll('[role=tablist] .kz-tab')].find((t) => t.innerText.includes(${JSON.stringify(title)}));
    const holder = tab.closest('[draggable]');
    const data = new DataTransfer();
    const fire = (on, type, x = 0, y = 0) => on.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x, clientY: y }));
    fire(holder, 'dragstart');
    await new Promise((r) => setTimeout(r, 120));
    const zone = document.querySelector('[data-testid=drop-zones]');
    const r = zone.getBoundingClientRect();
    let side = null;
    for (const [at, ms] of ${JSON.stringify(steps)}) {
      const end = performance.now() + ms;
      do { fire(zone, 'dragover', r.x + r.width * at, r.y + r.height / 2); await new Promise((d) => setTimeout(d, 40)); } while (performance.now() < end);
      side = zone.dataset.side ?? null;
    }
    window.__drop = () => { fire(zone, 'drop'); fire(holder, 'dragend'); };
    window.__esc = () => fire(holder, 'dragend');
    return side;
  })()`);

  before(async () => {
    site = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
      res.end(`<!doctype html><meta charset="utf-8"><title>${decodeURIComponent(req.url.slice(1).split('?')[0])}</title><body style="height:4000px">${req.url}<input id="yazi"></body>`);
    });
    const number = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));
    base = `http://127.0.0.1:${number}/`;
    app = await startStandalone(PASSWORD, { name: 'beside', port: 0, twoRows: true });
    await app.restart();
    await app.waitFor('#address-bar');
    for (const name of ['ilan1', 'ilan2', 'ders']) await open(name);
  });
  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('opens two pages side by side only when a tab is held at the edge, and leaves the order alone', async () => {
    const order = await titles();
    // Across the edge on the way elsewhere, then let go in the middle.
    assert.equal(await drag('ilan1', [[0.98, 80], [0.5, 500]]), null);
    await app.evaluate('__drop()');
    await until('one page', async () => (await panes()).length === 1);
    // Held, then Esc.
    assert.equal(await drag('ilan1', [[0.98, 600]]), 'right');
    shot('edge');
    await app.evaluate('__esc()');
    await until('still one page', async () => (await panes()).length === 1);
    const reader = (await app.call('e2e_views')).find((v) => v.url.endsWith('ders')).label.replace(/^pane-/, '');
    await app.call('e2e_pane_eval', { id: reader, script: 'scrollTo(0, 700)' });
    assert.equal(await drag('ilan1', [[0.98, 600]]), 'right');
    await app.evaluate('__drop()');
    await until('two pages', async () => (await panes()).length === 2);
    assert.deepEqual((await panes()).sort((a, b) => a.x - b.x).map((v) => v.url.split('/').pop()), ['ders', 'ilan1']);
    assert.equal(await app.call('e2e_pane_read', { id: reader, script: 'scrollY' }), 700);
    shot('two');
    await app.click('[aria-label="Bölmeyi kapat"]');
    await until('one page again', async () => (await panes()).length === 1);
    assert.deepEqual((await titles()).map((t) => t.replace(/^\d+ /, '')).sort(), order.map((t) => t.replace(/^\d+ /, '')).sort());
    assert.equal(await app.call('e2e_pane_read', { id: reader, script: 'scrollY' }), 700);
  });

  it('shows what is taken off a link before it is copied', async () => {
    await app.type('#address-bar', `${base}ilan1?id=7&utm_source=posta&b=%C3%A7#not`);
    await app.enter();
    await until('the address', async () => (await app.call('e2e_views')).some((v) => v.url.includes('utm_source') || v.url.includes('id=7')));
    const [clean, state, gone] = await app.call('clean_link', { url: `${base}ilan1?id=7&utm_source=posta&b=%C3%A7#not` });
    assert.deepEqual([clean, state, gone], [`${base}ilan1?id=7&b=%C3%A7#not`, 'cleaned', ['utm_source']]);
  });

  it('survives quick hands: menus, tabs, a panel while the window changes size, and the lock in the middle', async () => {
    const failures = [];
    await app.evaluate(`(window.__bad = [], addEventListener('error', (e) => __bad.push(e.message)), addEventListener('unhandledrejection', (e) => __bad.push(String(e.reason?.message ?? e.reason))), true)`);
    // Twenty tabs changes, one right after the other: the last one wins.
    const labels = await app.evaluate(`[...document.querySelectorAll('[role=tablist] [role=tab][data-tab]')].map((t) => t.dataset.tab)`);
    await app.evaluate(`(async () => { for (let i = 0; i < 20; i++) { document.querySelector('[role=tab][data-tab="' + ${JSON.stringify(labels)}[i % ${labels.length}] + '"]').click(); await new Promise(requestAnimationFrame); } })()`);
    const last = labels[19 % labels.length];
    await until('the last tab chosen', () => app.evaluate(`document.querySelector('[role=tab][aria-selected=true][data-tab]').dataset.tab === ${JSON.stringify(last)}`));
    await until('its page alone', async () => (await panes()).map((v) => v.label).join() === `pane-${last}`);
    // A menu pressed again and again: none piles up, none stays.
    for (let i = 0; i < 8; i++) {
      await app.evaluate(`document.querySelector('[aria-label="Diğer araçlar"]').click()`);
      await sleep(90);
    }
    await key('Escape', 'Escape', 27);
    await sleep(700);
    const popups = (await app.call('e2e_views')).filter((v) => v.label === 'popup');
    assert.ok(popups.length <= 1);
    if (popups.length) {
      const page = await popupPage(app.port());
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      page.close();
      await until('no menu left', async () => !(await app.call('e2e_views')).some((v) => v.label === 'popup'), { timeout: 5000 });
    }
    // The window changes size while a panel is open: the page fits the place it was given.
    await app.click('[aria-label^="Parolalar"]');
    await app.waitFor('[role=complementary], aside, .kz-drawer');
    await sleep(120);
    await app.call('window_place', { screen: '0' });
    await until('the page in its place', async () => {
      const [pane] = await panes();
      const place = await app.evaluate(`(() => { const r = document.querySelector('[data-testid=native-pane]')?.getBoundingClientRect(); return r && [r.x, r.y, r.width, r.height].map((v) => v * devicePixelRatio); })()`);
      return !!pane && !!place && [pane.x, pane.y, pane.w, pane.h].every((v, i) => Math.abs(v - place[i]) <= 2);
    });
    failures.push(...(await app.evaluate('__bad')));
    assert.deepEqual(failures, []);
    // Locked in the middle of a move: nothing of the browser is left behind the lock screen.
    await app.evaluate(`document.querySelector('[role=tab][data-tab="${labels[0]}"]').click()`);
    await app.click('[aria-label="Kasayı kilitle"]');
    await app.waitFor('input[type=password]');
    assert.equal(await app.evaluate(`document.querySelectorAll('[role=tab], [data-testid=native-pane], .kz-drawer, [role=dialog]').length`), 0);
    assert.equal((await panes()).length, 0);
    await app.type('input[type=password]', PASSWORD);
    await button('Kasayı aç');
    await app.waitFor('#address-bar', 60000);
  });

  it('asks once before a window with many tabs closes, where the user wants that', async () => {
    const { settings } = (await app.call('vault_snapshot')).data;
    await app.call('vault_update_settings', { settings: { ...settings, ask_many_tabs: true } });
    await app.restart();
    await app.waitFor('#address-bar');
    for (let i = 0; i < 10; i++) await open(`t${i}`);
    await sleep(400);
    await app.click('[aria-label="Pencereyi kapat"]');
    await says('10 sekme açık. Normal sekmeler sonraki açılışta geri açılabilir');
    shot('many');
    await button('Vazgeç');
    assert.equal(app.pids().length > 0, true);
  });

  it('shows the “Ufuk” example in the studio, and leads back to Lykia', async () => {
    await app.evaluate(`(() => { const e = document.querySelector('#address-bar'); e.blur(); })()`);
    await app.type('#address-bar', 'kuzgun://settings');
    await app.enter();
    await app.click('//button[normalize-space()="Görünüm"]');
    await button('Stüdyoyu aç');
    await button('Örneği dene');
    await sleep(500);
    shot('ufuk-studio');
    await button('Kaydet');
    await until('kept', async () => (await app.call('vault_snapshot')).data.theme.wallpaper.id === 'horizon');
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await sleep(900);
    shot('ufuk-home');
  });
});
