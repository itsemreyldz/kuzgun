// Needs the desktop to itself: it presses real keys, which Windows gives to the window in front.
// A page that goes full screen has the whole window; the interface comes back when it leaves.
// Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
let app;
let site;
let sitePort;

const views = () => app.call('e2e_views');
const view = async (label) => (await views()).find((v) => v.label === label);
const chrome = () => app.evaluate(`({ address: !!document.getElementById('address-bar'), tabs: document.querySelectorAll('[role="tab"]').length })`);
const run = (id, expression) =>
  app.call('e2e_pane_cdp', { id, method: 'Runtime.evaluate', params: { expression, userGesture: true, awaitPromise: true, returnByValue: true } });

describe('KUZGUN desktop — a page in full screen', function () {
  this.timeout(180000);
  let pane;

  before(async () => {
    site = createServer((_, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><meta charset="utf-8"><title>video</title><body style="margin:0;background:#123">canlı sayfa</body>');
    });
    sitePort = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));
    app = await startStandalone(PASSWORD, { name: 'fullscreen', port: 0, twoRows: true });
    await app.restart(); // from the first start to the ordinary lock screen, and in
    await app.type('#address-bar', `http://127.0.0.1:${sitePort}/`);
    await app.enter();
    const shown = await until('the page is shown', async () => (await views()).find((v) => v.label.startsWith('pane-') && v.visible && v.url.includes(`${sitePort}`)), { timeout: 30000, interval: 300 });
    pane = shown.label.replace(/^pane-/, '');
  });

  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('gives the page the whole window, interface hidden', async () => {
    const before = await chrome();
    assert.equal(before.address, true);
    assert.ok(before.tabs > 0);
    const windowed = await view('pane-' + pane);
    await run(pane, 'document.documentElement.requestFullscreen()');
    await until('the interface stepped aside', async () => !(await chrome()).address, { timeout: 15000 });
    assert.equal((await chrome()).tabs, 0, 'no tab strip');
    // The operating-system window grows after the interface steps aside, so the page is measured against the
    // window until it covers it (a single early sample caught the page between the two sizes).
    let seen = '';
    await until('the page covers the window', async () => {
      const v = await view('pane-' + pane);
      const main = await view('main');
      seen = JSON.stringify([v, main]);
      return v.visible && v.y === 0 && v.h > windowed.h && v.w >= main.w - 2 && v.h >= main.h - 2;
    }, { timeout: 15000 }).catch((error) => {
      throw new Error(`the page covers the window: ${seen} (${error.message})`);
    });
  });

  it('brings the interface back when the page leaves full screen', async () => {
    await run(pane, 'document.exitFullscreen()');
    await until('the interface is back', async () => (await chrome()).address, { timeout: 15000 });
    assert.ok((await chrome()).tabs > 0);
    const back = await until('the page is below the bars again', async () => {
      const v = await view('pane-' + pane);
      return v.visible && v.y > 0 ? v : null;
    }, { timeout: 15000 });
    assert.ok(back.y > 40);
  });

  it('leaves full screen when another tab is brought forward', async () => {
    await run(pane, 'document.documentElement.requestFullscreen()');
    await until('full screen', async () => !(await chrome()).address, { timeout: 15000 });
    await app.call('e2e_ctrl_press', { id: pane, vk: 0x54 });
    await until('the interface is back', async () => (await chrome()).address, { timeout: 15000 });
    await until('the page itself left full screen', async () => (await run(pane, '!!document.fullscreenElement')).result?.value === false, { timeout: 8000 });
  });
});
