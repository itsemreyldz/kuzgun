// Ways a site signs its user in, with two sites of our own: a shop on 127.0.0.1 and a sign-in service on localhost.
// They are different sites to the engine, as the real ones are. No real service is asked for anything.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN desktop — signing in on a site', function () {
  this.timeout(240000);
  let app;
  let shop;
  let gate;
  let S;
  let G;
  const asked = [];
  const sent = [];

  const cookieOf = (req, name) => new RegExp(`(?:^|; )${name}=([^;]*)`).exec(req.headers.cookie ?? '')?.[1] ?? '';
  const page = (res, title, body) => (res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }), res.end(`<!doctype html><title>${title}</title><style>button{position:absolute;left:20px;top:60px;width:200px;height:60px}</style>${body}`));
  const go = (res, code, to, cookie) => (res.writeHead(code, { location: to, ...(cookie ? { 'set-cookie': cookie } : {}) }), res.end());
  const listen = async (handler) => {
    const server = createServer(handler);
    return [server, await new Promise((done) => server.listen(0, () => done(server.address().port)))];
  };

  before(async () => {
    let port;
    [shop, port] = await listen((req, res) => {
      const url = new URL(req.url, S);
      asked.push(`${req.method} ${url.pathname}`);
      if (url.pathname === '/giris') return go(res, 302, `${G}/onay?don=${encodeURIComponent(`${S}/donus`)}`);
      if (url.pathname === '/donus') return go(res, 302, '/hesap', `oturum=${url.searchParams.get('kod')}; Path=/; HttpOnly; SameSite=Lax`);
      if (url.pathname === '/hesap') return page(res, `hesap ${cookieOf(req, 'oturum') || 'yok'}`, 'Hesap');
      if (url.pathname === '/dogrula') return page(res, 'bekliyor', `<iframe id="f" src="${G}/kutu" style="position:absolute;left:0;top:0;width:400px;height:200px;border:0"></iframe>
        <script>addEventListener('message', (e) => { if (e.origin === '${G}') fetch('/gecti?k=' + e.data).then(() => location.replace('/hesap')); });</script>`);
      if (url.pathname === '/gecti') return (res.writeHead(200, { 'set-cookie': `oturum=${url.searchParams.get('k')}; Path=/; HttpOnly; SameSite=Lax` }), res.end());
      if (url.pathname === '/pencere') return page(res, 'pencere bekliyor', `<button id="b" onclick="w = open('${G}/pencere', 'giris', 'width=480,height=560'); document.title = w ? 'pencere acildi' : 'pencere acilamadi'">Giriş</button>
        <script>let w; addEventListener('message', (e) => { if (e.origin === '${G}') document.title = 'pencere girdi ' + e.data + (e.source === w ? '' : ' (yabanci)'); });</script>`);
      if (url.pathname === '/kendi') return page(res, 'kendi', `<script>document.title = String(open('${G}/pencere', 'kendi', 'width=300,height=300'))</script>`);
      return page(res, 'ana', 'Ana');
    });
    S = `http://127.0.0.1:${port}`;
    [gate, port] = await listen((req, res) => {
      const url = new URL(req.url, G);
      if (url.pathname === '/onay' && req.method === 'GET') return page(res, 'onay', `<form method="post" action="/onay?don=${encodeURIComponent(url.searchParams.get('don'))}"><button>Onayla</button></form>`);
      if (url.pathname === '/onay') return (sent.push(Date.now()), go(res, 303, `${url.searchParams.get('don')}?kod=form1`));
      if (url.pathname === '/kutu') return page(res, 'kutu', `<button onclick="if (event.isTrusted && navigator.userActivation.isActive) parent.postMessage('kutu1', '${S}')">İnsanım</button>`);
      if (url.pathname === '/pencere') return page(res, 'giris penceresi', `<button onclick="opener ? (opener.postMessage('pencere1', '${S}'), window.close()) : (document.title = 'acan yok')">Onayla</button>`);
      return page(res, 'servis', '');
    });
    G = `http://localhost:${port}`;
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'signin', port: 0, twoRows: true });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(() => {
    app?.stop();
    for (const s of [shop, gate]) s?.closeAllConnections(), s?.close();
  });

  const views = () => app.call('e2e_views');
  const seen = (what, match, timeout = 15000) => until(what, async () => (await views()).find((v) => v.visible && v.label.startsWith('pane-') && match(v)), { timeout });
  const id = (v) => v.label.slice('pane-'.length);
  const press = async (v) => {
    for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id: id(v), method: 'Input.dispatchMouseEvent', params: { type, x: 80, y: 90, button: 'left', clickCount: 1 } });
  };
  const open = async (address) => {
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await app.type('#address-bar', address);
    await app.enter();
  };
  const tabs = () => app.evaluate(`document.querySelectorAll('[role=tab][data-tab]').length`);

  it('comes back signed in over a form, a 303 and a 302, and the form is sent once', async () => {
    await open(`${S}/giris`);
    const consent = await seen('the consent page', (v) => v.title === 'onay');
    await sleep(500);
    await press(consent);
    await seen('the account', (v) => v.title === 'hesap form1');
    await sleep(1500);
    assert.equal(sent.length, 1);
    assert.equal(asked.filter((a) => a === 'GET /donus').length, 1);
  });

  it('a check in a frame of another site is pressed by hand and its answer is kept', async () => {
    await open(`${S}/dogrula`);
    const v = await seen('the page with the frame', (v) => v.title === 'bekliyor');
    await sleep(700);
    await press(v);
    await seen('the account after the check', (v) => v.title === 'hesap kutu1');
  });

  it('a sign-in window answers the page that opened it, closes itself, and that page is in front again', async () => {
    await open(`${S}/pencere`);
    const shopPage = await seen('the shop', (v) => v.title === 'pencere bekliyor');
    const before = await tabs();
    await sleep(500);
    await press(shopPage);
    const small = await seen('the sign-in window', (v) => v.title === 'giris penceresi');
    assert.equal((await views()).find((v) => v.label === shopPage.label).title, 'pencere acildi');
    assert.equal(await tabs(), before + 1);
    await sleep(500);
    await press(small);
    const back = await seen('the shop again', (v) => v.label === shopPage.label);
    await until('the answer', async () => (await views()).find((v) => v.label === back.label).title === 'pencere girdi pencere1');
    assert.ok(!(await views()).some((v) => v.label === small.label), 'the window is gone');
    assert.equal(await tabs(), before);
  });

  it('a rule that sends the address to another account leaves the page that opened it no window, and no wait', async () => {
    const { settings } = (await app.call('vault_snapshot')).data;
    const rule = (site_rules) => app.call('vault_update_settings', { settings: { ...settings, site_rules } });
    await rule([{ host: 'localhost', subdomains: false, space: '', container: 'work', exempt: false }]);
    await app.restart();
    await app.waitFor('#address-bar');
    await open(`${S}/pencere`);
    const shopPage = await seen('the shop', (v) => v.title === 'pencere bekliyor');
    await sleep(500);
    const pressed = Date.now();
    await press(shopPage);
    await until('an answer to open()', async () => (await views()).find((v) => v.label === shopPage.label)?.title === 'pencere acilamadi', { timeout: 15000 });
    assert.ok(Date.now() - pressed < 2500, `the page waited ${Date.now() - pressed} ms`);
    await seen('the address in its own place', (v) => v.title === 'giris penceresi');
    await rule(settings.site_rules);
  });

  it('without a press no window opens, and a private page has its own', async () => {
    await open(`${S}/kendi`);
    await seen('the page that opens one by itself', (v) => v.title === 'null');
    const before = await tabs();

    await app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'N', code: 'KeyN', ctrlKey: true, shiftKey: true, bubbles: true }))`);
    await until('a private tab', async () => (await tabs()) === before + 1);
    await app.type('#address-bar', S + '/pencere');
    await app.enter();
    const own = await seen('the shop in private', (v) => v.title === 'pencere bekliyor');
    await sleep(500);
    await press(own);
    const small = await seen('the sign-in window', (v) => v.title === 'giris penceresi');
    await sleep(500);
    await press(small);
    await until('the answer', async () => (await views()).find((v) => v.label === own.label)?.title === 'pencere girdi pencere1');
  });
});
