// An address the user gives, or a link they press, is not lost to KUZGUN's own messages, and no message makes a page ask
// whether to leave it. Up to 3.0.2 a page spoke to the shell by a navigation in its own place, which ends the one under
// way. Runs without WebDriver.
import assert from 'node:assert/strict';
import http from 'node:http';
import { sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const SLOW = 1500;
const VERY_SLOW = 7000;
/** Probes text sizes again and again, as YouTube does, and counts how often it is told that it is being left. It has text it does not want to lose. */
const PROBING = `<!doctype html><title>ev</title><input id="yazi" style="position:fixed;left:0;top:0;width:300px;height:80px"><a id="git" href="/hedef?link">git</a><canvas id="c"></canvas><script>
  window.told = 0; addEventListener('beforeunload', (e) => { told++; if (location.search === '?yazi') e.preventDefault(); });
  const pen = c.getContext('2d'); setInterval(() => { pen.font = (10 + Math.random() * 9) + 'px serif'; pen.measureText('kuzgun'); }, 100);
</script>`;

describe('KUZGUN desktop — leaving a page', function () {
  this.timeout(120000);
  let app;
  let server;
  let base;
  before(async () => {
    server = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      if (req.url.startsWith('/hedef')) return void setTimeout(() => res.end('<!doctype html><title>hedef</title>hedef'), req.url.includes('uzun') ? VERY_SLOW : SLOW);
      if (req.url.startsWith('/bos')) return void setTimeout(() => res.writeHead(204).end(), 300);
      // This site's own rules let no page of it ask for a new window.
      if (req.url.startsWith('/dar')) res.setHeader('content-security-policy', 'sandbox allow-scripts allow-same-origin');
      res.end(PROBING);
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${server.address().port}`;
    app = await startStandalone('Synthetic-Moving!5180', { name: 'moving', port: 9396 });
    await app.restart();
    await app.waitFor('#address-bar');
    // What the shell says about the page, as the interface hears it.
    await app.evaluate(`(async () => { window.__heard = []; const { invoke, transformCallback } = window.__TAURI_INTERNALS__; await invoke('plugin:event|listen', { event: 'kuzgun://pane', target: { kind: 'Any' }, handler: transformCallback((e) => window.__heard.push(e.payload.kind)) }); return true; })()`);
  });
  after(() => {
    app?.stop();
    server?.closeAllConnections();
    server?.close();
  });

  const active = () => app.evaluate(`document.querySelector('[role="tab"][data-tab][aria-selected="true"]').dataset.tab`);
  const read = async (script) => app.call('e2e_pane_read', { id: await active(), script });
  const bar = () => app.evaluate(`document.querySelector('#address-bar').value`);
  const give = async (path) => {
    await app.type('#address-bar', base + path);
    await app.enter();
  };
  const at = (path) => until(path, async () => (await read('document.readyState === "complete" && location.pathname + location.search').catch(() => '')) === path, { timeout: 6000 });
  const probes = async () => (await app.call('shield_events_since', { after: 0 })).filter((e) => e.kind === 'fingerprint').length;
  const heard = () => app.evaluate(`window.__heard.filter((k) => k === 'loaded').length`);

  it('says once that a page is loaded, however much it reports', async () => {
    await give('/ev?1');
    await at('/ev?1');
    await until('a first report', async () => (await probes()) > 0, { timeout: 5000 });
    await sleep(2500);
    assert.equal(await heard(), 1);
    assert.equal(await read('told'), 0, 'the page was told that it is being left');
  });

  it('goes to the address given while the page reports', async () => {
    await give('/hedef?adres');
    await at('/hedef?adres');
    assert.equal(await bar(), `${base}/hedef?adres`);
  });

  it('follows a link pressed while the page reports', async () => {
    await give('/ev?2');
    await at('/ev?2');
    await sleep(700);
    await read('(git.click(), true)');
    await at('/hedef?link');
  });

  it('does not make a page with unsaved text ask whether to leave', async () => {
    await give('/ev?yazi');
    await at('/ev?yazi');
    const id = await active();
    // The engine asks only once a person has touched the page.
    for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id, method: 'Input.dispatchMouseEvent', params: { type, x: 60, y: 30, button: 'left', clickCount: 1 } });
    await app.call('e2e_pane_cdp', { id, method: 'Input.insertText', params: { text: 'yarım' } });
    const before = await probes();
    await until('another report', async () => (await probes()) > before, { timeout: 8000 });
    // While such a question is open the page answers nothing.
    const answer = await Promise.race([read('[told, yazi.value]'), sleep(4000).then(() => 'no answer')]);
    assert.deepEqual(answer, [0, 'yarım']);
    await read('(yazi.remove(), history.replaceState(null, "", "/ev?bitti"), true)');
  });

  it('hears a page whose site forbids new windows', async () => {
    await give('/dar');
    await at('/dar');
    const before = await probes();
    // Nobody waits for a report: the page gives the answer five seconds.
    await until('a report', async () => (await probes()) > before, { timeout: 9000 });
    const id = await active();
    const press = (type, y) => app.call('e2e_pane_cdp', { id, method: 'Input.dispatchMouseEvent', params: { type, x: 500, y, button: 'right', buttons: type === 'mouseReleased' ? 0 : 2, clickCount: 1 } });
    await press('mousePressed', 300);
    await until('the ring of commands', async () => (await app.evaluate(`window.__heard.filter((k) => k === 'ring').length`)) === 1, { timeout: 3000 });
    await press('mouseReleased', 300);
  });

  // There a report still travels in the page's own place. It waits while the page is being left.
  it('goes to the address given, and follows a link, on such a site too', async () => {
    // The answer takes longer than the time between two reports, so that one falls due meanwhile.
    for (const pressed of [false, true]) {
      await give(`/dar?${pressed}`);
      await at(`/dar?${pressed}`);
      const before = await probes();
      await until('a report', async () => (await probes()) > before, { timeout: 9000 });
      const to = `/hedef?uzun${pressed ? '-link' : ''}`;
      if (pressed) await read(`(git.href = '${to}', git.click(), true)`);
      else await give(to);
      await until(to, async () => (await read('location.pathname + location.search').catch(() => '')) === to, { timeout: VERY_SLOW + 3000 });
    }
  });

  it('shows where it is when the new address brings no page, and goes on hearing the page', async () => {
    await give('/ev?3');
    await at('/ev?3');
    await give('/bos');
    await until('the address of the page that stayed', async () => (await bar()) === `${base}/ev?3`, { timeout: 4000 });
    const before = await probes();
    await until('another report', async () => (await probes()) > before, { timeout: 8000 });
    await give('/hedef?son');
    await at('/hedef?son');
  });
});
