// Faz 5 on the real engine: noise, wiping on close, the request wall, aliases, passkeys.
import assert from 'node:assert/strict';
import { restart, unlock } from './hooks.mjs';
import { invoke, paneRead, session, shot, tabMenu, typeAddress, until, visiblePanes } from './helpers.mjs';
import { startSite } from './server.mjs';
import { setTimeout as sleep } from 'node:timers/promises';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const $ = (selector) => session.browser.$(selector);

const onPage = (url) =>
  until(`${url} loaded`, async () => (await visiblePanes()).find((v) => v.url === url && v.title), { timeout: 30000, interval: 300 });
const openTab = async (url) => {
  const button = await $('[aria-label="Yeni sekme"]:not([role="tab"])');
  await button.waitForClickable({ timeout: 10000 });
  await button.click();
  await typeAddress(url);
  return onPage(url);
};

describe('KUZGUN desktop — privacy armour', function () {
  let site;
  /** The same server under two names: two sites as far as the page is concerned. */
  const first = () => `${site.url}second`;
  const other = () => first().replace('127.0.0.1', 'localhost');

  before(async () => (site = await startSite()));
  after(() => site.close());

  const DRAW = `(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 60; const g = c.getContext('2d');
    const fade = g.createLinearGradient(0, 0, 200, 0); fade.addColorStop(0, '#123456'); fade.addColorStop(1, '#abcdef');
    g.fillStyle = fade; g.fillRect(0, 0, 200, 60); return c.toDataURL(); })()`;
  /** Distinct red values of a flat grey read back from WebGL: one when nothing is added. */
  const GL = `(() => { const c = document.createElement('canvas'); c.width = c.height = 64; const gl = c.getContext('webgl');
    if (!gl) return 0; gl.clearColor(0.5, 0.5, 0.5, 1); gl.clear(gl.COLOR_BUFFER_BIT); const px = new Uint8Array(64 * 64 * 4);
    gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px); const reds = new Set();
    for (let i = 0; i < px.length; i += 4) reds.add(px[i]); return reds.size; })()`;
  const OFF = `(window.__off = null, (async () => { const c = new OffscreenCanvas(200, 60); const g = c.getContext('2d');
    g.fillStyle = '#808080'; g.fillRect(0, 0, 200, 60); const d = g.getImageData(0, 0, 200, 60).data; const reds = new Set();
    for (let i = 0; i < d.length; i += 4) reds.add(d[i]);
    const bytes = new Uint8Array(await (await c.convertToBlob()).arrayBuffer());
    window.__off = { reds: reds.size, picture: btoa(String.fromCharCode(...bytes)) }; })(), true)`;

  const read = async (url) => {
    const page = await openTab(url);
    const canvas = await paneRead(page.label, DRAW);
    assert.equal(await paneRead(page.label, DRAW), canvas, 'reading twice gives the same answer');
    await paneRead(page.label, OFF);
    const off = await until('off-screen read', () => paneRead(page.label, 'window.__off'), { timeout: 10000 });
    return { canvas, off, gl: await paneRead(page.label, GL) };
  };

  it('adds noise that holds for one run and one site, and no longer', async () => {
    const today = await read(first());
    assert.deepEqual([today.off.reds, today.gl], [2, 2], 'off-screen and WebGL readbacks carry noise');
    assert.deepEqual(await read(first()), today, 'the same after loading again');
    const elsewhere = await read(other());
    assert.notEqual(elsewhere.canvas, today.canvas, 'another site reads something else');
    assert.notEqual(elsewhere.off.picture, today.off.picture);

    await restart(PASSWORD);
    const tomorrow = await read(first());
    assert.notEqual(tomorrow.canvas, today.canvas, 'another run reads something else');
    assert.notEqual(tomorrow.off.picture, today.off.picture);
    await shot('gurultu');
  });
  /** What a page keeps; leaving it, it also tries to write its mark back. */
  const SEED = `(() => { document.cookie = 'iz=1; max-age=3600; path=/'; localStorage.setItem('iz', '1');
    indexedDB.open('iz'); addEventListener('pagehide', () => localStorage.setItem('iz', 'geri')); return true; })()`;
  const KEPT = `[document.cookie.includes('iz=1'), String(localStorage.getItem('iz'))]`;
  const selected = () => session.browser.execute(() => [...document.querySelectorAll('[role="tab"]')].findIndex((t) => t.getAttribute('aria-selected') === 'true'));
  const closeActive = async () => tabMenu(await selected(), 'Sekmeyi kapat');
  const kept = async (url) => paneRead((await openTab(url)).label, KEPT);

  it('wipes a chosen site when its tab closes, and when the vault is opened, and no other', async () => {
    await restart(PASSWORD); // leaves only one tab
    for (const url of [other(), first()]) {
      const page = await openTab(url);
      await paneRead(page.label, SEED);
      assert.deepEqual(await paneRead(page.label, KEPT), [true, '1'], url);
    }
    await $('[aria-label="Kalkan denetimi"]').click();
    const card = '//div[@role="dialog"][@aria-label="Kalkan denetimi"]';
    await $(`${card}//button[@aria-expanded="false"][normalize-space()="Site verisi"]`).click();
    const choice = `${card}//div[starts-with(normalize-space(text()), "Sekme kapanınca")]/../../button[@role="switch"]`;
    await $(choice).waitForClickable({ timeout: 5000 });
    await $(choice).click();
    await until('the choice kept', async () => (await $(choice).getAttribute('aria-checked')) === 'true');
    await shot('silme-anahtari');
    await session.browser.keys('Escape');
    await onPage(first());

    await closeActive();
    await until('page gone', async () => !(await visiblePanes()).some((v) => v.url === first()));
    await sleep(2500); // the wipe runs behind the closing
    assert.deepEqual(await kept(first()), [false, 'null'], 'the chosen site is forgotten');
    assert.deepEqual(await kept(other()), [true, '1'], 'its neighbour is not');

    // Left behind with the tab still open: it goes when the vault is next opened.
    // (Locking, not quitting: the driver kills the app before the engine writes to disk.)
    await paneRead((await openTab(first())).label, SEED);
    await $('[aria-label="Kasayı kilitle"]').click();
    await unlock(PASSWORD);
    assert.deepEqual(await kept(first()), [false, 'null'], 'wiped as the vault opened');
    // Its page wrote on the way out, and that is still there too.
    assert.deepEqual(await kept(other()), [true, 'geri'], 'the neighbour again untouched');
  });
  it('lists what a page calls and refuses the host the user blocks, on that site only', async () => {
    const echo = () => site.hits.filter((h) => h.host === 'localhost' && h.path === '/echo').length;
    const target = `${other().replace('/second', '/echo')}`;
    const page = await openTab(first());
    const call = async () => {
      await paneRead(page.label, `(fetch('${target}', { mode: 'no-cors', cache: 'no-store' }).catch(() => {}), true)`);
      await sleep(900);
    };
    const press = async (name) => {
      await $('[aria-label="Kalkan denetimi"]').click();
      await $('//div[@role="dialog"]//button[@aria-expanded="false"][starts-with(normalize-space(), "Engellenenler")]').click();
      const button = await $(`[aria-label="${name}"]`);
      await button.waitForClickable({ timeout: 8000 });
      await button.click();
    };
    const start = echo();
    await call();
    assert.equal(echo(), start + 1, 'the call goes out');

    await press('localhost sunucusunu engelle');
    await $('[aria-label="localhost sunucusunun engelini kaldır"]').waitForExist({ timeout: 8000 });
    await $('[aria-label="Sayfanın istekleri"]').scrollIntoView();
    await shot('istek-duvari');
    await session.browser.keys('Escape');
    await onPage(first());
    await call();
    assert.equal(echo(), start + 1, 'refused on this site');

    await press('localhost sunucusunun engelini kaldır');
    await $('[aria-label="localhost sunucusunu engelle"]').waitForExist({ timeout: 8000 });
    await session.browser.keys('Escape');
    await onPage(first());
    await call();
    assert.equal(echo(), start + 2, 'let back');

    // Blocking a host never keeps the user from going there.
    await press('localhost sunucusunu engelle');
    await session.browser.keys('Escape');
    await onPage(first());
    await paneRead(page.label, `(setTimeout(() => (location.href = '${other()}'), 50), true)`);
    await onPage(other());
  });
  it('fills a sign-up form with an alias of the address and keeps both in the vault', async () => {
    const url = `${site.url}kayit`;
    const page = await openTab(url);
    await $('[aria-label="Parolalar"]').click();
    const field = await $('//aside//label[normalize-space()="Takma adresler için e-postanız"]/../input');
    await field.waitForClickable({ timeout: 8000 });
    await field.click();
    await session.browser.keys([...'ada@posta.example', 'Enter']);
    await until('address kept', async () => /artı işaretli/.test(await $('//aside').getText()), { timeout: 8000 });
    await $('//aside//button[normalize-space()="Kayıt formunu takma kimlikle doldur"]').click();

    const typed = await until('form filled', async () => {
      const values = await paneRead(page.label, '[...document.querySelectorAll("input")].map((i) => i.value)');
      return values[0] && values;
    }, { timeout: 10000 });
    assert.match(typed[0], /^ada\+127-[a-x2-9]{6}@posta\.example$/);
    assert.equal(typed[1].length, 16, 'the form allows no more');
    assert.equal(typed[2], typed[1], 'repeated in the second box');

    const entry = (await invoke('passwords_list', { query: '' })).find((e) => e.username === typed[0]);
    assert.equal(entry.origin, new URL(url).origin);
    assert.equal((await invoke('passwords_reveal', { id: entry.id })).password, typed[1], 'the vault holds what was typed');
    await shot('takma-kimlik');
    await $('[aria-label="Parolalar"]').click();
  });
  /** What the page does behind its passkey buttons; the outcome lands in window.__pk. */
  const MAKE = `(window.__pk = null, navigator.credentials.create({ publicKey: {
    challenge: new Uint8Array(32), rp: { name: 'Deneme' }, user: { id: new Uint8Array([7, 7, 7]), name: 'deniz', displayName: 'Deniz' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }], authenticatorSelection: { residentKey: 'required', userVerification: 'required' }, timeout: 8000 } })
    .then((c) => (window.__pk = { id: c.id }), (e) => (window.__pk = { error: e.name })), true)`;
  const SIGN = `(window.__pk = null, navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32), userVerification: 'required', timeout: 8000 } })
    .then((c) => (window.__pk = { id: c.id }), (e) => (window.__pk = { error: e.name })), true)`;

  it('keeps a passkey the site makes in the vault and offers it back, only when asked', async () => {
    const page = await openTab(other());
    const outcome = async (script) => {
      await paneRead(page.label, script);
      return until('the page has its answer', () => paneRead(page.label, 'window.__pk'), { timeout: 20000 });
    };
    const use = async () => {
      await $('//aside//button[normalize-space()="Bu sayfada passkey kullan"]').waitForClickable({ timeout: 10000 });
      await $('//aside//button[normalize-space()="Bu sayfada passkey kullan"]').click();
      await $('//aside//button[normalize-space()="Vazgeç"]').waitForExist({ timeout: 10000 });
    };
    const waitingOver = () => $('//aside//button[normalize-space()="Bu sayfada passkey kullan"]').waitForExist({ timeout: 10000 });
    await $('[aria-label="Parolalar"]').click();

    await use();
    const made = await outcome(MAKE);
    assert.ok(made.id, JSON.stringify(made));
    await waitingOver();
    const saved = await until('saved', async () => (await invoke('passkeys_list')).find((k) => k.rp_id === 'localhost'), { timeout: 10000 });
    assert.equal(saved.user_name, 'deniz');
    await shot('passkey');

    await sleep(2500); // the authenticator has been taken away again
    await use();
    assert.deepEqual(await outcome(SIGN), made, 'the very same key signs in');
    await waitingOver();
    assert.equal((await invoke('passkeys_list')).filter((k) => k.rp_id === 'localhost').length, 1);

    // Leaving the site ends the offer. Asked of the engine, not of the page: without
    // our authenticator a sign-in would open the real Windows prompt.
    const pane = page.label.replace(/^pane-/, '');
    const virtual = async () => {
      const options = { protocol: 'ctap2', transport: 'usb' };
      try {
        const made = await invoke('e2e_pane_cdp', { id: pane, method: 'WebAuthn.addVirtualAuthenticator', params: { options } });
        await invoke('e2e_pane_cdp', { id: pane, method: 'WebAuthn.removeVirtualAuthenticator', params: { authenticatorId: made.authenticatorId } });
        return true;
      } catch {
        return false;
      }
    };
    await sleep(2500);
    assert.equal(await virtual(), false, 'nothing is left switched on after a use');
    await use();
    assert.equal(await virtual(), true, '(the probe sees an armed tab)');
    await paneRead(page.label, `(setTimeout(() => (location.href = '${first()}'), 50), true)`);
    await onPage(first());
    await waitingOver();
    await until('switched off', async () => !(await virtual()), { timeout: 10000, interval: 500 });
    await $('[aria-label="Parolalar"]').click();
  });
});
