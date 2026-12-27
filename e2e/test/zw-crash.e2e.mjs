// One page's process ends: only that tab shows a notice, the other tab keeps running, and
// reloading brings the page back. Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
let app;
let site;
let port;

const views = () => app.call('e2e_views');
const paneOf = async (host) => {
  const v = await until(`a page on ${host}`, async () => (await views()).find((x) => x.label.startsWith('pane-') && x.url.includes(host) && x.url.includes(`${port}`)), { timeout: 30000, interval: 300 });
  return v.label.replace(/^pane-/, '');
};
const read = async (id, expression) => (await app.call('e2e_pane_cdp', { id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })).result?.value;
const open = async (url) => {
  await app.type('#address-bar', url);
  await app.enter();
};
const noticeOn = () => app.evaluate(`!!document.querySelector('[data-testid="error-page"]')`);

describe('KUZGUN desktop — one page process fails', function () {
  this.timeout(240000);
  let first;
  let second;

  before(async () => {
    site = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(`<!doctype html><meta charset="utf-8"><title>${req.headers.host}</title><body>sayfa ${req.headers.host}</body>`);
    });
    port = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));
    app = await startStandalone(PASSWORD, { name: 'crash', port: 0, twoRows: true });
    await app.restart();
    await open(`http://127.0.0.1:${port}/`);
    first = await paneOf('127.0.0.1');
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    // "localhost" is another site, so the engine gives it a process of its own.
    await open(`http://localhost:${port}/`);
    second = await paneOf('localhost');
  });

  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('ends the process of the tab in front: a notice appears, the other page lives on', async () => {
    assert.notEqual(first, second);
    await app.call('pane_end_renderer', { id: second });
    await until('the notice', noticeOn, { timeout: 20000 });
    assert.equal(await read(first, 'document.body.textContent'), `sayfa 127.0.0.1:${port}`, 'the other page still answers');
    const report = await app.call('health_report', { faults: [] });
    assert.match(report, / \| page \| (ended|crashed|stopped) 0x[0-9a-f]+/);
    assert.ok(!report.includes('localhost') && !report.includes('127.0.0.1'), 'the note names no page');
  });

  it('loads the page again from the notice, and the notice goes', async () => {
    await app.click('//button[normalize-space()="Yeniden dene"]');
    await until('the notice is gone', async () => !(await noticeOn()), { timeout: 20000 });
    await until('the page answers again', async () => (await read(second, 'document.body.textContent').catch(() => '')) === `sayfa localhost:${port}`, { timeout: 20000 });
  });
});

describe('KUZGUN desktop — a page stops answering', function () {
  this.timeout(240000);
  let id;
  let server;
  let where;
  let shell;

  before(async () => {
    server = createServer((_, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><meta charset="utf-8"><title>donar</title><body style="margin:0"><button style="width:300px;height:300px">x</button><p id="m">canlı</p></body>');
    });
    where = await new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));
    shell = await startStandalone(PASSWORD, { name: 'frozen', port: 0, twoRows: true });
    await shell.restart();
    await shell.type('#address-bar', `http://127.0.0.1:${where}/`);
    await shell.enter();
    id = (await until('the page', async () => (await shell.call('e2e_views')).find((x) => x.label.startsWith('pane-') && x.url.includes(`${where}`)), { timeout: 30000, interval: 300 })).label.replace(/^pane-/, '');
  });

  after(() => {
    shell?.stop();
    server?.closeAllConnections();
    server?.close();
  });

  it('offers to end the page, and it is back after that', async () => {
    // A loop that never ends, then input the page cannot handle: the engine's hang monitor reports it.
    shell.call('e2e_pane_cdp', { id, method: 'Runtime.evaluate', params: { expression: 'while (true) {}', userGesture: true } }).catch(() => {});
    const click = (type) => shell.call('e2e_pane_cdp', { id, method: 'Input.dispatchMouseEvent', params: { type, x: 100, y: 100, button: 'left', clickCount: 1 } }).catch(() => {});
    await until('the notice for a page that stopped answering', async () => {
      await click('mousePressed');
      await click('mouseReleased');
      return shell.evaluate(`document.querySelector('[data-testid="error-page"] h1')?.textContent === 'Sayfa yanıt vermiyor'`);
    }, { timeout: 60000, interval: 2000 });
    assert.match(await shell.call('health_report', { faults: [] }), / \| page \| frozen /);
    await shell.click('//button[normalize-space()="Sayfayı sonlandır ve yeniden yükle"]');
    await until('the notice is gone', async () => !(await shell.evaluate(`!!document.querySelector('[data-testid="error-page"]')`)), { timeout: 30000 });
    await until('the page answers again', async () => ((await shell.call('e2e_pane_cdp', { id, method: 'Runtime.evaluate', params: { expression: 'document.getElementById("m")?.textContent', returnByValue: true } }).catch(() => ({}))).result?.value) === 'canlı', { timeout: 30000, interval: 500 });
  });
});
