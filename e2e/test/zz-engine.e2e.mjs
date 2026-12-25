// Parts of the engine end while KUZGUN runs. The graphics and network parts come back unseen; the engine
// of an account of its own takes only its tabs along, and they say so. Runs without WebDriver.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { pickInPopup, sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN desktop — a part of the engine ends', function () {
  this.timeout(180000);
  let app;
  let site;
  let base;
  let first;
  const views = async () => (await app.call('e2e_views')).filter((v) => v.label.startsWith('pane-'));
  const front = async (path) => (await until(`the page ${path}`, async () => (await views()).find((v) => v.visible && v.url === base + path), { timeout: 20000 })).label.slice(5);
  const read = async (id, expression) => (await app.call('e2e_pane_cdp', { id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })).result?.value;
  const notice = () => app.evaluate(`document.querySelector('[data-testid="error-page"] h1')?.innerText ?? ''`);
  /** Every engine process of this copy: its own children, and theirs. */
  const engine = () => {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', `ConvertTo-Json -Compress @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | select ProcessId,ParentProcessId,CommandLine)`], { encoding: 'utf8', maxBuffer: 1e8 });
    const all = JSON.parse(out || '[]');
    const roots = all.filter((p) => app.pids().includes(p.ParentProcessId)).map((p) => p.ProcessId);
    return all.filter((p) => roots.includes(p.ProcessId) || roots.includes(p.ParentProcessId)).map((p) => ({ pid: p.ProcessId, root: roots.includes(p.ProcessId), line: p.CommandLine ?? '' }));
  };
  const go = async (path) => {
    await app.type('#address-bar', base + path);
    await app.enter();
    return front(path);
  };

  before(async () => {
    site = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><title>Motor ${req.url}</title><input id="yazi"><p>${req.url}`);
    });
    base = `http://127.0.0.1:${await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)))}`;
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'engine', port: 0 });
    await app.restart();
    await app.waitFor('#address-bar');
    first = await go('/bir');
  });
  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('keeps the page and what was typed when the graphics and network parts end', async () => {
    await read(first, `document.getElementById('yazi').value = 'yarım kalan'`);
    const [kuzgun] = app.pids();
    for (const part of ['--type=gpu-process', 'NetworkService']) {
      const found = engine().find((p) => p.line.includes(part));
      assert.ok(found, part);
      process.kill(found.pid);
      await sleep(1500);
    }
    assert.equal(await read(first, `document.getElementById('yazi').value`), 'yarım kalan');
    assert.deepEqual([app.pids(), await notice()], [[kuzgun], '']);
  });

  it('says that the tab of another account has stopped, and opens it again', async () => {
    const before = engine().filter((p) => p.root).map((p) => p.pid);
    await app.click('[aria-label="Sekmeler ve çalışma alanları"]');
    for (const line of ['Ayrı hesapla sekme', 'Geçici sekme']) await pickInPopup(line, (script) => app.call('e2e_popup_read', { script }));
    await until('the new tab', () => app.evaluate(`document.querySelectorAll('[role="tab"][data-tab]').length === 2`));
    const other = await go('/hesap');
    const own = engine().filter((p) => p.root && !before.includes(p.pid));
    assert.equal(own.length, 1, 'an engine of its own');
    process.kill(own[0].pid);
    assert.equal(await until('the notice', notice, { timeout: 15000 }), 'Sayfa kapandı');
    assert.equal(await read(first, `document.getElementById('yazi').value`), 'yarım kalan', 'the other tab is as it was');
    await app.click('//button[normalize-space()="Yeniden dene"]');
    const back = await front('/hesap');
    assert.equal(back, other, 'the same tab');
    assert.equal(await until('drawn', () => read(back, 'document.title').catch(() => null)), 'Motor /hesap');
    assert.equal(await notice(), '');
  });
});
