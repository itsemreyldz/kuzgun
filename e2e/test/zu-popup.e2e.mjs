// Menus float in a window of their own, so the page under them is never hidden.
// Runs without WebDriver (msedgedriver forces every webview into one profile folder).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { connect, startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const PORT = 9377;
let app;
let site;
let sitePort;

const views = () => app.call('e2e_views');
const view = async (label) => (await views()).find((v) => v.label === label);

/** The DevTools handle of the popup window, once it exists. */
async function popupPage(port = PORT) {
  const handle = await until(
    'the popup page',
    async () => {
      const all = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      for (const t of all.filter((t) => t.type === 'page' && t.url.includes('tauri.localhost'))) {
        const page = await connect(t.webSocketDebuggerUrl);
        if (await page.evaluate("'__KZ_POPUP__' in window").catch(() => false)) return page;
        page.close();
      }
      return null;
    },
    { timeout: 30000, interval: 500 },
  );
  return handle;
}

const open = (kind, payload) => app.call('popup_open', { kind, anchor: { x: 20, y: 70, w: 30, h: 30 }, payload });
const MENU = { label: 'Deneme menüsü', items: [{ id: 'a', label: 'Birinci' }, { id: 'b', label: 'İkinci' }] };

describe('KUZGUN desktop — the popup window', function () {
  this.timeout(180000);

  before(async () => {
    site = createServer((_, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><meta charset="utf-8"><title>sayfa</title><body style="background:#fff">canlı sayfa</body>');
    });
    sitePort = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));
    app = await startStandalone(PASSWORD, { name: 'popup', port: PORT, twoRows: true });
    await app.call('panes_sync', { panes: [{ id: 'standalone', url: `http://127.0.0.1:${sitePort}/`, private: false, rect: { x: 0, y: 81, w: 1000, h: 600 } }] });
    await until('the page is shown', async () => (await view('pane-standalone'))?.visible, { timeout: 30000 });
  });

  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('opens a menu above the page without hiding the page', async () => {
    const before = await view('pane-standalone');
    await open('menu', MENU);
    const page = await popupPage();
    try {
      await until('the menu is drawn', () => page.evaluate("!!document.querySelector('[role=menu]') && document.body.innerText.includes('Birinci')"), { timeout: 15000 });
      const popup = await view('popup');
      assert.ok(popup?.visible, 'the popup window is shown');
      const after = await view('pane-standalone');
      assert.equal(after.visible, true, 'the page is still shown');
      assert.deepEqual([after.x, after.y, after.w, after.h], [before.x, before.y, before.w, before.h], 'and has not moved');
    } finally {
      page.close();
    }
  });

  it('reports the chosen line to the main window and goes away', async () => {
    await app.evaluate(`(() => {
      window.__got = [];
      const id = window.__TAURI_INTERNALS__.transformCallback((e) => window.__got.push(e.payload));
      return window.__TAURI_INTERNALS__.invoke('plugin:event|listen', { event: 'kuzgun://popup-action', target: { kind: 'Any' }, handler: id });
    })()`);
    await sleep(600); // the close of the first test's popup must not count as a fresh click
    await open('menu', MENU);
    const page = await popupPage();
    try {
      await until('the menu is drawn', () => page.evaluate("document.body.innerText.includes('İkinci')"), { timeout: 15000 });
      await page.evaluate("[...document.querySelectorAll('[role=menuitem]')].find((b) => b.textContent.includes('İkinci')).click()");
    } finally {
      page.close();
    }
    await until('the choice arrived', async () => (await app.evaluate('window.__got.length')) === 1, { timeout: 10000 });
    assert.deepEqual(await app.evaluate('window.__got[0]'), { do: 'menu', id: 'b' });
    await until('the popup is gone', async () => !(await view('popup')), { timeout: 10000 });
    assert.equal((await view('pane-standalone')).visible, true);
  });

  it('searches in the palette above the page and reports the row chosen', async () => {
    await sleep(600);
    await open('palette', {
      rows: [
        { id: 'tab:1', group: 'Açık sekmeler', title: 'Canlı sayfa', detail: '127.0.0.1' },
        { id: 'cmd:Yeni sekme', group: 'Komutlar', title: 'Yeni sekme', keys: 'Ctrl T' },
        { id: 'bm:9', group: 'Yer imleri', title: 'Harita', detail: 'harita.test' },
      ],
    });
    const page = await popupPage();
    try {
      await until('the palette is drawn', () => page.evaluate("!!document.querySelector('[role=combobox]')"), { timeout: 15000 });
      assert.equal((await view('pane-standalone')).visible, true, 'the page is still shown');
      await page.evaluate(`(() => {
        const box = document.querySelector('[role=combobox]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, 'harita');
        box.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await until('one row left', async () => (await page.evaluate("document.querySelectorAll('[role=option]').length")) === 1);
      await page.evaluate("document.querySelector('[role=option]').click()");
    } finally {
      page.close();
    }
    await until('the choice arrived', async () => (await app.evaluate('window.__got.length')) === 2, { timeout: 10000 });
    assert.deepEqual(await app.evaluate('window.__got[1]'), { do: 'palette', id: 'bm:9' });
    await until('the popup is gone', async () => !(await view('popup')), { timeout: 10000 });
  });

  it('keeps a replacement menu alive when the previous owner cleans up late', async () => {
    const previous = await open('menu', { ...MENU, label: 'Önceki menü' });
    assert.ok(Number.isInteger(previous));
    const current = await open('menu', MENU);
    assert.ok(Number.isInteger(current));
    assert.notEqual(current, previous);
    try {
      await app.call('popup_close', { serial: previous });
      const context = await app.call('popup_context');
      assert.equal(context.kind, 'menu');
      assert.equal(context.payload.label, MENU.label);
      assert.ok((await view('popup'))?.visible);
    } finally {
      await app.call('popup_close', { serial: current });
    }
    await until('only the current owner closes its menu', async () => !(await view('popup')));
  });

  it('refuses every other command from the popup window', async () => {
    await sleep(600);
    await open('menu', MENU);
    const page = await popupPage();
    try {
      const refused = await page.evaluate(`window.__TAURI_INTERNALS__.invoke('vault_snapshot').then(() => 'allowed', (e) => String(e?.message ?? e))`);
      assert.match(refused, /forbidden/);
      const allowed = await page.evaluate(`window.__TAURI_INTERNALS__.invoke('popup_context').then((c) => c.kind, () => 'refused')`);
      assert.equal(allowed, 'menu');
    } finally {
      page.close();
      await app.call('popup_close');
    }
  });
});

describe('KUZGUN desktop — a menu and the rest of the desktop', function () {
  this.timeout(180000);
  // This copy runs as a user's does: nothing keeps its menus open.
  before(async () => {
    app = await startStandalone(PASSWORD, { name: 'popup-focus', port: PORT + 1, twoRows: true, env: { KUZGUN_E2E_KEEP_MENUS: undefined } });
    await app.restart(); // from the first start, through the lock screen, to the browser
  });
  after(() => app?.stop());

  it('goes away when the user turns to another program, and the button opens it again', async () => {
    const button = '[aria-label="Diğer araçlar"]';
    const expanded = () => app.evaluate(`document.querySelector('${button}').getAttribute('aria-expanded')`);
    const inFront = async () => {
      await app.click(button);
      const page = await popupPage(PORT + 1);
      try {
        await until('the menu is drawn and has the keyboard', () => page.evaluate("!!document.querySelector('[role=menu]') && document.hasFocus()"), { timeout: 15000 });
      } finally {
        page.close();
      }
      assert.equal(await expanded(), 'true');
    };
    await inFront();
    const program = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'fake-game.ps1')], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let output = '';
    program.stdout.on('data', (d) => (output += d));
    try {
      await until('another window on screen', () => /FOREGROUND=(True|False)/.test(output), { timeout: 20000 });
      assert.match(output, /FOREGROUND=True/, 'and in front');
      await until('the popup is gone', async () => !(await view('popup')), { timeout: 5000 });
      await until('the button knows', async () => (await expanded()) === 'false', { timeout: 5000 });
    } finally {
      program.stdin.end('quit\n');
      await new Promise((done) => (program.exitCode === null ? program.once('exit', done) : done()));
    }
    await app.call('e2e_tray', { id: 'show' });
    await sleep(600);
    await inFront();
    await app.call('popup_close');
  });
});
