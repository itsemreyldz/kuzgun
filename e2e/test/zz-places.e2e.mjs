// Site rules, saved sessions, repeated tabs, the chosen toolbar and widths, in the real window. Runs without
// WebDriver (see standalone.mjs): it would force every account into one profile.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';

describe('KUZGUN desktop — where things open', function () {
  this.timeout(240000);
  let app;
  let site;
  let other; // the same server under another host name

  const shot = async (name) => {
    const png = (await app.send('Page.captureScreenshot', { format: 'png' })).result?.data;
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    if (png) writeFileSync(join(ROOT, 'shots', `places-${name}.png`), Buffer.from(png, 'base64'));
  };
  const panes = async () => (await app.call('e2e_views')).filter((v) => v.label.startsWith('pane-'));
  const read = (label, script) => app.call('e2e_pane_read', { id: label.slice('pane-'.length), script });
  const key = (k) => app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', ctrlKey: true, bubbles: true }))`);
  const shown = (part) => until(`a page at ${part}`, async () => (await panes()).find((v) => v.visible && v.url.includes(part)), { timeout: 25000, interval: 250 });
  const open = async (url) => {
    await key('t');
    await sleep(300);
    await app.type('#address-bar', url);
    await app.enter();
    return shown(url.split('/').slice(2).join('/'));
  };
  const settings = async (patch) => {
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, ...patch } });
    await app.restart();
    await app.waitFor('#address-bar');
  };
  const strip = () => app.evaluate(`[...document.querySelectorAll('[role="tab"]')].map((t) => t.getAttribute('aria-label') ?? t.textContent)`);
  const button = (name) => app.click(`//button[normalize-space()="${name}"]`);

  before(async () => {
    site = await startSite();
    other = site.url.replace('127.0.0.1', 'localhost');
    app = await startStandalone(PASSWORD, { name: 'places', port: 0, twoRows: true });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  it('a ruled site never gets a request from the wrong account, not even through a link', async () => {
    const plain = await open(`${other}second`);
    await read(plain.label, "document.cookie = 'hesap=gunluk; max-age=600; path=/'");
    await settings({ site_rules: [{ host: 'localhost', subdomains: false, space: '', container: 'personal', exempt: false }] });

    const from = await open(`${site.url}second`);
    const seen = site.hits.length;
    await read(from.label, `location.href = '${other}hedef?ilk=1'`);
    const moved = await shown('hedef?ilk=1');
    assert.notEqual(moved.label, from.label, 'it opened in a tab of that account');
    assert.equal(await read(moved.label, 'document.cookie'), '', 'which knows nothing of the everyday sign-in');
    const asked = site.hits.slice(seen).filter((h) => h.host === 'localhost' && h.path === '/hedef');
    assert.deepEqual(asked.map((h) => h.cookie), [''], 'one request, and it carried no everyday cookie');
    assert.ok((await panes()).some((v) => v.label === from.label && v.url.endsWith('/second')), 'the page that asked stayed');

    // However a page sends itself on, a refused address is not asked for: the engine alone would still have sent it.
    const lure = 'http://paypal.com.hesap.localhost';
    const ways = {
      link: (to) => `(() => { const a = document.createElement('a'); a.href = '${to}'; document.body.append(a); a.click(); })()`,
      refresh: (to) => `(() => { const m = document.createElement('meta'); m.httpEquiv = 'refresh'; m.content = '0;url=${to}'; document.head.append(m); })()`,
      redirect: (to) => `location.href = '/yonlendir?u=${encodeURIComponent(to)}'`,
    };
    for (const [way, script] of Object.entries(ways)) {
      const target = `${lure}:${new URL(site.url).port}/hedef?${way}`;
      const page = await open(`${site.url}second?${way}`);
      const count = site.hits.length;
      await read(page.label, script(target));
      await app.waitFor('[data-testid="lookalike-page"]', 15000);
      assert.deepEqual(site.hits.slice(count).filter((h) => h.path === '/hedef'), [], `${way}: nothing was requested`);
    }

    // Typed, too; and "keep it here this time" really does.
    await key('t');
    await sleep(300);
    await app.type('#address-bar', `${other}hedef?iki=1`);
    await app.enter();
    await shown('hedef?iki=1');
    assert.equal(site.hits.filter((h) => h.path === '/hedef').every((h) => h.cookie === ''), true);
    await shot('rule');
    await button('Bu kez taşıma');
    await until('the everyday account asked for it', async () => site.hits.some((h) => h.path === '/hedef' && h.cookie.includes('hesap=gunluk')), { timeout: 20000 });
  });

  it('a session saved under a name comes back after a lock, chosen tabs only', async () => {
    await settings({ site_rules: [] });
    await open(`${site.url}second`);
    await open(`${site.url}makale`);
    await until('the session is on the disk', async () => (await app.call('vault_snapshot')).data.session.length >= 2, { timeout: 8000 });
    await app.call('capsule_save', { name: 'Tez', version: { saved_ms: 0, tabs: [
      { url: `${site.url}second`, title: 'ikinci', pinned: false, tag: null },
      { url: `${site.url}makale`, title: 'Uzun Makale', pinned: false, tag: null },
    ], active: 1, split: null } });
    await app.restart();
    await app.waitFor('#address-bar');
    const before = (await strip()).length;
    await app.click('[aria-label="Diğer araçlar"]');
    const popup = (script) => app.call('e2e_popup_read', { script });
    const line = (name) => until(`menu line ${name}`, () => popup(`(() => { const e = [...document.querySelectorAll('[role^="menuitem"]')].find((x) => x.textContent.trim().startsWith('${name}')); e?.click(); return !!e; })()`).catch(() => false), { timeout: 10000 });
    await line('Araçlar');
    await line('Kayıtlı oturumlar');
    await app.waitFor('[data-testid="sessions"]');
    await app.click('//button[contains(., "Tez")]');
    await app.waitFor('//label[contains(., "ikinci")]/input');
    await app.click('//label[contains(., "ikinci")]/input');
    await shot('sessions');
    await button('1 sekmeyi aç');
    await shown('makale');
    assert.equal((await strip()).length, before + 1, 'only the ticked one');
    // The session the vault was closed with is there without having been saved.
    // It is put aside by the first save of the new session.
    await until('the last session was kept', async () => (await app.call('capsules_list')).some((c) => c.automatic && c.versions[0][1] >= 1), { timeout: 15000 });
  });

  it('wears the chosen buttons, their order and the chosen widths', async () => {
    await settings({ toolbar: ['lock', 'sessions'], tab_width: 300, panel_width: 520, rail_width: 300 });
    const state = await app.evaluate(`(() => {
      const names = [...document.querySelectorAll('header button')].map((b) => b.getAttribute('aria-label'));
      return { lock: names.indexOf('Kasayı kilitle'), sessions: names.indexOf('Kayıtlı oturumlar'), passwords: names.indexOf('Parolalar'), tab: Math.round(document.querySelector('[role="tab"]').parentElement.getBoundingClientRect().width) };
    })()`);
    assert.ok(state.lock >= 0 && state.sessions > state.lock && state.passwords < 0, JSON.stringify(state));
    assert.equal(state.tab, 300);
    await open(`${site.url}second`);
    const wide = (await shown('/second')).w;
    await app.click('header [aria-label="Kayıtlı oturumlar"]');
    await app.waitFor('[data-testid="sessions"]');
    const drawer = await app.evaluate(`Math.round(document.querySelector('.kz-drawer').getBoundingClientRect().width)`);
    assert.equal(drawer, 520);
    await until('the page made room for the panel', async () => (await shown('/second')).w < wide, { timeout: 8000 });
    await shot('widths');
  });
});
