// Needs the desktop to itself: it presses real keys, which Windows gives to the window in front.
// What everybody expects of a browser, in the real window: larger and smaller pages, the search bar and the print
// preview from the menu, and a question before closing deletes a file. Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { pickInMore, ROOT, sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const PLUS = 0xbb;
const ZERO = 0x30;

describe('KUZGUN desktop — everyday', function () {
  this.timeout(180000);
  let app;
  let server;
  let base;
  const panes = async () => (await app.call('e2e_views')).filter((v) => v.label.startsWith('pane-') && v.visible);
  const read = async (script) => app.call('e2e_pane_read', { id: (await panes())[0].label.slice(5), script });
  const ratio = () => read('Math.round(devicePixelRatio * 100)');
  const chip = () => app.evaluate(`document.querySelector('[data-testid="page-zoom"]')?.textContent ?? ''`);
  const go = async (path) => {
    await app.type('#address-bar', `${base}${path}`);
    await app.enter();
    await until(`the page ${path}`, async () => (await panes()).length === 1 && (await read(`document.readyState === 'complete' && location.pathname === ${JSON.stringify(path)}`)), { interval: 150 });
  };
  const pick = async (name) => {
    await until('no popup', async () => !(await app.call('e2e_views')).some((v) => v.label === 'popup' && v.visible));
    await sleep(400);
    await app.click('[aria-label="Diğer araçlar"]');
    await pickInMore(name, (script) => app.call('e2e_popup_read', { script }));
  };
  /** The window as Windows shows it, native pages included. */
  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `everyday-${name}.png`)], { stdio: 'pipe' });
  };
  /** The windows of the engine itself: a picture of KUZGUN's windows does not hold them. */
  const engineWindows = () => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'engine-windows.ps1'), '-ProcessId', String(app.pids()[0])], { encoding: 'utf8' }).split('\n').filter((l) => l.includes('Chrome_WidgetWin_1'));
  /** As the taskbar or Alt+F4 asks for it. */
  const wmClose = () => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${app.pids()[0]}).CloseMainWindow()`], { stdio: 'pipe' });
  const dialog = () => app.evaluate(`document.querySelector('[role="dialog"]')?.innerText ?? ''`);
  const file = async (name) => {
    await read(`location.href = '/indir/${name}'`);
    await until('the notice', () => app.evaluate(`(document.querySelector('.kz-toast')?.textContent ?? '').startsWith('${name} indi.')`), { interval: 100 });
  };

  before(async () => {
    server = http.createServer((q, r) => {
      if (q.url.startsWith('/indir/')) {
        r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${q.url.slice(7)}"` });
        return r.end('deneme');
      }
      r.setHeader('content-type', 'text/html; charset=utf-8');
      r.end(`<!doctype html><title>Gündelik ${q.url}</title><p>aranan sözcük</p>`);
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${server.address().port}`;
    app = await startStandalone('Synthetic-Everyday!5180', { name: 'everyday' });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(async () => {
    app?.stop();
    server?.closeAllConnections();
    server?.close();
  });

  it('draws a page larger from the menu and by the key, says so, and brings it back', async () => {
    await go('/bir');
    const own = await ratio();
    assert.equal(await chip(), '', 'an ordinary page says nothing of its size');
    await pick('Sayfayı büyüt');
    await until('110 percent', async () => (await ratio()) === Math.round(own * 1.1));
    await until('the size beside the address', async () => (await chip()) === '%110');
    const id = (await panes())[0].label.slice(5);
    await app.call('e2e_ctrl_press', { id, vk: PLUS });
    await until('the engine\'s own key goes on from there', async () => (await ratio()) === Math.round(own * 1.25));
    // A site keeps its size, another one starts at its own, and the way back finds it again.
    await go('/iki');
    await until('the size stays', async () => (await ratio()) === Math.round(own * 1.25) && (await chip()) === '%125');
    const here = base;
    base = base.replace('127.0.0.1', 'localhost');
    await go('/uc');
    await until('another site is not resized', async () => (await ratio()) === own && (await chip()) === '');
    base = here;
    await go('/dort');
    await until('found again', async () => (await ratio()) === Math.round(own * 1.25) && (await chip()) === '%125');
    shot('zoom');
    await app.click('[data-testid="page-zoom"]');
    await until('its own size', async () => (await ratio()) === own && (await chip()) === '');
    await app.call('e2e_ctrl_press', { id, vk: PLUS });
    await until('larger again', async () => (await ratio()) > own);
    await app.call('e2e_ctrl_press', { id, vk: ZERO });
    await until('Ctrl+0', async () => (await ratio()) === own && (await chip()) === '');
  });

  it('opens the search bar of the engine and its print preview from the menu', async () => {
    await pick('Sayfada bul');
    // The bar is a small window of the engine's own, over the page.
    await until('the search bar', () => engineWindows().length === 1, { interval: 500 });
    await pick('Yazdır');
    await sleep(1200);
    shot('print');
    assert.equal(await app.evaluate(`document.querySelector('.kz-toast')?.textContent ?? ''`), '', 'no refusal');
    // The preview covers the page like a dialog; Escape in it gives the page back.
    await go('/uc');
  });

  it('says that a file is only temporary, and asks before closing deletes it', async () => {
    await file('rapor.bin');
    const [running] = app.pids();
    await sleep(400);
    shot('arrived');
    wmClose();
    await until('the question', async () => /Kapatmadan önce[^]*indirme: 1/.test(await dialog()));
    await sleep(400);
    shot('closing');
    await app.click('//button[normalize-space()="Vazgeç"]');
    await until('no question', async () => (await dialog()) === '');
    assert.deepEqual(app.pids(), [running], 'KUZGUN stays');
    // Its own button asks the same thing.
    await app.click('[aria-label="Pencereyi kapat"]');
    await until('the question again', async () => (await dialog()) !== '');
    await app.click('//button[normalize-space()="İndirileni kaydet ve kapat"]');
    await until('KUZGUN has gone', () => app.pids().length === 0, { timeout: 15000 });
    const kept = join(app.data, 'Downloads', 'rapor.bin');
    assert.ok(existsSync(kept), 'the file is where files are kept');
  });

  it('closes at once when nothing would be lost, and on a second wish when the question is not answered', async () => {
    await app.restart();
    await app.waitFor('#address-bar');
    await go('/dort');
    await app.click('[aria-label="Pencereyi kapat"]');
    await until('KUZGUN has gone', () => app.pids().length === 0, { timeout: 15000 });
    await app.restart();
    await app.waitFor('#address-bar');
    await go('/bes');
    await file('ikinci.bin');
    wmClose();
    await until('the question', async () => (await dialog()) !== '');
    // A double click is one wish.
    wmClose();
    await sleep(300);
    assert.equal(app.pids().length, 1);
    await sleep(1000);
    wmClose();
    await until('KUZGUN has gone', () => app.pids().length === 0, { timeout: 15000 });
    assert.ok(!readdirSync(join(app.data, 'Downloads')).includes('ikinci.bin'), 'what was not kept is gone');
  });
});
