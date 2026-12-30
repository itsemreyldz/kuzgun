// The way a tab came, a page that will not open or keeps closing, and a download that failed.
// Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { popupPage, startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';

describe('KUZGUN desktop — why a page is not there', function () {
  this.timeout(240000);
  let app;
  let site;
  let base;
  let version = 1;
  const posts = [];

  const views = () => app.call('e2e_views');
  const front = async () => (await views()).find((v) => v.label.startsWith('pane-') && v.visible !== false);
  const at = (path) => until(`the page ${path}`, async () => (await views()).some((v) => v.label.startsWith('pane-') && v.url === base + path), { timeout: 15000 });
  const paneId = async () => (await front()).label.replace(/^pane-/, '');
  const inPage = async (expression) => (await app.call('e2e_pane_cdp', { id: await paneId(), method: 'Runtime.evaluate', params: { expression, returnByValue: true } })).result?.value;
  const go = async (path) => {
    await app.type('#address-bar', base + path);
    await app.enter();
    await at(path);
  };
  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `why-${name}.png`)], { stdio: 'pipe' });
  };
  const rightClick = (label) =>
    app.evaluate(`document.querySelector('[aria-label="${label}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))`);
  const lines = `[...document.querySelectorAll('[role=menuitem]')].map((e) => e.innerText.replace(/\\s+/g, ' ').trim())`;
  const menu = async () => {
    const page = await popupPage(app.port());
    const names = await until('the lines of the menu', async () => {
      const found = await page.evaluate(lines);
      return found.length && found;
    });
    return { names, pick: (i) => page.evaluate(`document.querySelectorAll('[role=menuitem]')[${i}].click()`) };
  };

  before(async () => {
    site = createServer((req, res) => {
      const { pathname } = new URL(req.url, 'http://x');
      if (req.method === 'POST') {
        posts.push(pathname);
        req.resume();
        res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
        return res.end('<!doctype html><meta charset="utf-8"><title>Gönderildi</title>gönderildi');
      }
      if (pathname === '/degisen') {
        // The first answer breaks off; what is asked for later is another file.
        const [from] = (/bytes=(\d+)-/.exec(req.headers.range ?? '') ?? [0, 0]).slice(1).map(Number);
        const total = 4 * 1024 * 1024;
        const headers = { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="degisen.bin"', etag: `"v${version}"` };
        if (req.headers.range && req.headers['if-range'] && req.headers['if-range'] !== `"v${version}"`) {
          res.writeHead(200, { ...headers, 'content-length': total });
          return res.end(Buffer.alloc(total, version));
        }
        res.writeHead(req.headers.range ? 206 : 200, { ...headers, 'accept-ranges': 'bytes', 'content-length': total - (from || 0), ...(req.headers.range ? { 'content-range': `bytes ${from || 0}-${total - 1}/${total}` } : {}) });
        res.write(Buffer.alloc(64 * 1024, version));
        version += 1;
        return setTimeout(() => res.destroy(), 200);
      }
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
      res.end(`<!doctype html><meta charset="utf-8"><title>Sayfa ${pathname.slice(1) || 'baş'}</title><body style="height:300vh">${pathname}
        <form method="post" action="/gonder"><button id="g">Gönder</button></form></body>`);
    });
    const number = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));
    base = `http://127.0.0.1:${number}/`;
    app = await startStandalone(PASSWORD, { name: 'why', port: 0, twoRows: true });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('shows the pages this tab came through, nearest first, and returns to the chosen one', async () => {
    for (const path of ['bir', 'iki', 'uc']) await go(path);
    const steps = await app.call('pane_trail', { id: await paneId() });
    assert.deepEqual(steps.map((s) => [s.title, s.away]), [['Sayfa bir', -2], ['Sayfa iki', -1], ['Sayfa uc', 0]]);
    await rightClick('Geri');
    const list = await menu();
    assert.deepEqual(list.names.map((n) => n.replace(/ ?127.*/, '')), ['Sayfa iki', 'Sayfa bir']);
    shot('trail');
    await list.pick(1);
    await at('bir');
    // Nothing of the way was lost: both others lie ahead now.
    assert.deepEqual((await app.call('pane_trail', { id: await paneId() })).map((s) => s.away), [0, 1, 2]);
  });

  it('a list belongs to its tab alone, and an entry of another tab is refused', async () => {
    const first = await paneId();
    const known = await app.call('pane_trail', { id: first });
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await go('ayri');
    const second = await until('the second page', async () => (await views()).find((v) => v.url === `${base}ayri`));
    const own = await app.call('pane_trail', { id: second.label.replace(/^pane-/, '') });
    assert.deepEqual(own.map((s) => s.title), ['Sayfa ayri']);
    const strange = known.map((s) => s.entry).find((e) => !own.some((s) => s.entry === e));
    await assert.rejects(app.call('pane_trail_go', { id: second.label.replace(/^pane-/, ''), entry: strange }), /no longer/);
  });

  it('does not send a form a second time on the way back to its answer', async () => {
    await go('form');
    await inPage(`document.getElementById('g').click()`);
    await until('the form was sent', () => posts.length === 1);
    await at('gonder');
    await go('sonra');
    const id = await paneId();
    const answer = (await app.call('pane_trail', { id })).find((s) => s.url.endsWith('/gonder'));
    await app.call('pane_trail_go', { id, entry: answer.entry });
    await sleep(2500);
    assert.deepEqual(posts, ['/gonder']);
    // The page of the answer itself, asked for once more with the reload button.
    await go('form');
    await inPage(`document.getElementById('g').click()`);
    await until('the second form', () => posts.length === 2);
    await at('gonder');
    await sleep(800);
    await app.click('[aria-label="Yenile"]');
    await sleep(2500);
    assert.equal(posts.length, 2, 'the reload button asks first');
    shot('resend');
    await app.click('//button[normalize-space()="Vazgeç, sayfaya dön"]');
    assert.equal(await inPage('document.body.textContent.trim()'), 'gönderildi', 'the answer is still there');
    await app.click('[aria-label="Yenile"]');
    await app.click('//button[normalize-space()="Formu yeniden gönder"]');
    await until('the form, because it was asked for', () => posts.length === 3);
  });

  it('names the reason for a page that has no server, in a card that opens at once', async () => {
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    // A port that was free a moment ago: nobody answers there.
    const free = await new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
    await app.type('#address-bar', `http://127.0.0.1:${free}/`);
    await app.enter();
    await app.waitFor('[data-testid="error-page"]');
    await app.click('//button[normalize-space()="Bu sayfa neden açılmadı?"]');
    const card = () => app.evaluate(`document.querySelector('[aria-label="Bu sayfa neden açılmadı?"]')?.innerText ?? ''`);
    await until('the card', async () => /Bağlantı/.test(await card()));
    await sleep(400);
    shot('card');
    assert.match(await card(), /Neden bu/);
    assert.match(await card(), /Motor desteği\s+Bilinmiyor/);
    await app.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  });

  it('holds only the tab whose page closes again, and says how often', async () => {
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await go('dusen');
    const id = (await until('the page', async () => (await views()).find((v) => v.url === `${base}dusen`))).label.replace(/^pane-/, '');
    const notice = () => app.evaluate(`document.querySelector('[data-testid="error-page"]')?.innerText ?? ''`);
    await app.call('pane_end_renderer', { id });
    await until('the first notice', async () => /Sayfa kapandı/.test(await notice()), { timeout: 20000 });
    assert.doesNotMatch(await notice(), /kez oldu/);
    await app.click('//button[normalize-space()="Yeniden dene"]');
    await until('the page is back', async () => !(await notice()), { timeout: 20000 });
    await sleep(1000);
    await app.call('pane_end_renderer', { id });
    await until('the second notice', async () => /2 kez oldu/.test(await notice()), { timeout: 20000 });
    shot('again');
    await sleep(3000);
    assert.match(await notice(), /2 kez oldu/, 'it is not loaded again by itself');
    await app.click('//button[normalize-space()="Sekmeyi kapat"]');
    assert.ok((await views()).some((v) => v.url === `${base}bir`), 'the others are untouched');
  });

  it('does not send a form that never arrived when the network is back', async () => {
    const free = await new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await go('baska');
    await sleep(800);
    await inPage(`(() => { const f = document.querySelector('form'); f.action = 'http://127.0.0.1:${free}/ilan'; f.querySelector('button').click(); })()`);
    await app.waitFor('[data-testid="error-page"]');
    const seen = [];
    const late = createServer((req, res) => { seen.push(req.method); res.end('ok'); });
    await new Promise((done) => late.listen(free, '127.0.0.1', done));
    await app.evaluate(`dispatchEvent(new Event('online'))`);
    await sleep(3000);
    const itself = [...seen];
    await app.click('//button[normalize-space()="Forma dön"]');
    await at('baska');
    late.closeAllConnections();
    late.close();
    assert.ok(!itself.includes('POST'), `asked with ${itself}`);
    assert.ok(!seen.includes('POST'));
  });

  it('remembers the size of a site in the vault, and forgets it with the switch', async () => {
    const size = async () => (await app.call('vault_snapshot')).data.sites.find((s) => s.host === '127.0.0.1')?.zoom ?? 0;
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await go('boy');
    await app.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '+', code: 'NumpadAdd', ctrlKey: true, bubbles: true }))`);
    await until('the size in the vault', async () => (await size()) === 110, { timeout: 5000 });
    await app.restart();
    await app.waitFor('#address-bar');
    await go('boy');
    await until('the remembered size', () => app.evaluate(`/%110/.test(document.querySelector('[data-testid="address"]').innerText)`), { timeout: 5000 });
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, zoom_memory: false } });
    assert.equal(await size(), 0);
  });

  it('says why a download failed instead of joining two different files', async () => {
    await app.call('download_url', { url: `${base}degisen` });
    const item = await until('the end', async () => (await app.call('downloads_list')).find((d) => d.file_name === 'degisen.bin' && d.state === 'failed'), { timeout: 40000 });
    assert.equal(item.why, 'changed');
  });
});
