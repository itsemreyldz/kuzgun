// A marked text translated by the user's own model, two advertisements side by side with the price of a square metre,
// a private tab that is not watched, and less decoration while memory is short. Without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { popupPage, startStandalone } from './standalone.mjs';

const home = (title, price, net, gross, rooms) =>
  `<title>${title}</title><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: title, offers: { price, priceCurrency: 'TRY' } })}</script>` +
  `<ul><li><strong>m² (Brüt)</strong>&nbsp;<span>${gross}</span></li><li><strong>m² (Net)</strong><span>${net}</span></li><li><strong>Oda Sayısı</strong><span>${rooms}</span></li><li><a href="/">Ana</a><a href="/x">Diğer</a></li></ul>`;
const PAGES = {
  '/ev1': home('Birinci daire', '4000000', '100', '120', '3+1'),
  '/ev2': home('İkinci daire', '3000000', '60', '80', '2+1'),
  '/yazi': '<title>yazi</title><p id="p" style="font-size:22px">The raven waits for the morning.</p><input id="gizli" value="gizli not">',
};

describe('KUZGUN desktop — marked text, advertisements, short memory', function () {
  this.timeout(240000);
  let app;
  let site;
  let base;
  const asked = [];

  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `listing-${name}.png`)], { stdio: 'pipe' });
  };
  const pane = (path) => until(`the page ${path}`, async () => (await app.call('e2e_views')).find((v) => v.visible && v.url === base + path), { timeout: 20000 });
  const open = async (path) => {
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await app.type('#address-bar', base + path);
    await app.enter();
    return pane(path);
  };
  const id = (v) => v.label.slice('pane-'.length);
  const button = (name) => app.click(`//button[normalize-space()="${name}"]`);
  const text = () => app.evaluate(`document.querySelector('[role=dialog]')?.innerText ?? ''`);
  const palette = async (name) => {
    await app.click('[aria-label="Komut paleti"]');
    const page = await popupPage(app.port());
    await until('the palette', () => page.evaluate(`!!document.querySelector('[role=combobox]')`));
    await page.evaluate(`(() => { const e = document.querySelector('[role=combobox]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${name}'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until('its row', () => page.evaluate(`document.querySelector('[role=option]')?.innerText.includes('${name}')`));
    await page.evaluate(`document.querySelector('[role=combobox]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  };
  /** Mark the text of an element and press it with the right button. */
  const mark = async (v, selector) => {
    const at = await app.call('e2e_pane_read', { id: id(v), script: `(() => {
      const el = document.querySelector('${selector}');
      if (el.select) el.focus(), el.select(); else getSelection().selectAllChildren(el);
      const r = el.getBoundingClientRect();
      return { x: r.x + 30, y: r.y + r.height / 2 };
    })()` });
    for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id: id(v), method: 'Input.dispatchMouseEvent', params: { type, ...at, button: 'right', clickCount: 1 } });
  };

  before(async () => {
    site = createServer((req, res) => {
      if (req.url.startsWith('/v1/')) {
        let body = '';
        req.on('data', (d) => (body += d));
        req.on('end', () => {
          if (req.url.endsWith('/chat/completions')) asked.push(body);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(req.url.endsWith('/models') ? { data: [{ id: 'sinama' }] } : { choices: [{ message: { content: '[[1]] Kuzgun sabahı bekler.' } }] }));
        });
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
      res.end(`<!doctype html><meta charset="utf-8">${PAGES[req.url] ?? ''}`);
    });
    const number = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));
    base = `http://127.0.0.1:${number}`;
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'listing', port: 0, twoRows: true });
    const { data } = await app.call('vault_snapshot');
    await app.call('local_config_set', { config: { ...data.local, ai_endpoint: base, ai_model: 'sinama' } });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('offers to translate marked text, but not what stands in a field', async () => {
    const page = await open('/yazi');
    // The engine drops a click on a page it has not drawn yet; nobody could have aimed at it either.
    await until('the text, drawn', () => app.call('e2e_pane_read', { id: id(page), script: `document.readyState === 'complete' && !!document.querySelector('#gizli') && performance.getEntriesByType('paint').length > 0` }));
    await mark(page, '#gizli');
    await until('the menu of the field', async () => (await app.call('e2e_menu')).includes('Sepete ekle')).catch(async (e) => {
      throw new Error(`${e.message}; the menu holds ${JSON.stringify(await app.call('e2e_menu'))}`);
    });
    assert.ok(!(await app.call('e2e_menu')).includes('Seçimi çevir'), 'a field is left out');
    await mark(page, '#p');
    await until('the menu of the text', async () => (await app.call('e2e_menu')).includes('Seçimi çevir'));
    await app.call('e2e_menu_pick', { id: id(page), action: 'translate' });
    await until('the translation', async () => (await text()).includes('Kuzgun sabahı bekler.'), { timeout: 15000 });
    assert.equal(asked.length, 1);
    assert.ok(asked[0].includes('The raven waits') && !asked[0].includes('gizli not'));
    await sleep(500);
    shot('translate');
    await button('Kapat');
  });

  it('works out the price of a square metre and takes a correction', async () => {
    await open('/ev1');
    await open('/ev2');
    await palette('Karşılaştırma tahtası');
    await app.waitFor('[role=dialog] fieldset');
    await app.evaluate(`(() => { for (const label of document.querySelectorAll('[role=dialog] fieldset label')) { const box = label.querySelector('input'); if (box.checked !== /daire/.test(label.innerText)) box.click(); } })()`);
    await button('Karşılaştır');
    await until('the board', async () => (await text()).includes('Metrekare fiyatı (net)'), { timeout: 15000 });
    const row = (name) => app.evaluate(`[...[...document.querySelectorAll('[role=dialog] tr')].find((r) => r.cells[0].innerText.trim() === ${JSON.stringify(name)}).cells].slice(1).map((c) => c.innerText.trim()).sort()`);
    assert.deepEqual(await row('Metrekare fiyatı (net)'), ['40.000 TRY', '50.000 TRY']);
    assert.deepEqual(await row('Oda Sayısı'), ['2+1', '3+1']);
    assert.ok(!(await text()).includes('Diğer'), 'a list of links is no fact');
    await sleep(500);
    shot('board');
    await button('Elle düzelt');
    await sleep(400);
    shot('board-edit');
    await button('Tabloya dön');
    await app.click('[role=dialog] button[aria-label="Kapat"], [role=dialog] [aria-label="Pencereyi kapat"]').catch(() => app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`));
  });

  it('watches nothing of a private tab', async () => {
    const rect = { x: 0, y: 120, w: 700, h: 400 };
    await app.call('panes_sync', { panes: [{ id: 'sir', url: `${base}/ev1`, private: true, tunnel: '', rect }] });
    await until('the private page', async () => (await app.call('e2e_views')).some((v) => v.label === 'pane-sir'));
    await assert.rejects(app.call('watch_target', { pane: 'sir' }), /private/);
  });

  it('leaves decoration out only while memory is short', async () => {
    const power = () => app.evaluate(`document.documentElement.dataset.power ?? ''`);
    assert.equal(await power(), '');
    await app.call('e2e_pressure', {});
    await until('less decoration', async () => (await power()) === 'save');
    await app.call('e2e_pressure', { over: true });
    await until('all of it again', async () => (await power()) === '');
  });
});
