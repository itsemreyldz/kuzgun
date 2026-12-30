// A video that goes along when its tab goes away, and what keeps a page awake. Runs without WebDriver.
import assert from 'node:assert/strict';
import { sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN desktop — video along, pages at rest', function () {
  this.timeout(180000);
  let app;
  let site;

  const cdp = (id, method, params) => app.call('e2e_pane_cdp', { id, method, params });
  const read = (id, script) => app.call('e2e_pane_read', { id, script });
  const tabs = () => app.evaluate(`[...document.querySelectorAll('[role="tab"][data-tab]')].map((t) => t.dataset.tab)`);
  const select = (id) => app.evaluate(`(document.querySelector('[role="tab"][data-tab="${id}"]').click(), true)`);
  const inWindow = (id) => read(id, '!!document.pictureInPictureElement');
  const go = async (address) => {
    await app.evaluate(`(() => { const i = document.querySelector('#address-bar'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(address)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  };
  /** Open the film in the tab `id`, start it with a real click and wait until it is heard. */
  const film = async (id, query) => {
    await go(`${site.url}film?${query}`);
    await until('the film page', () => read(id, `location.search === '?${query}' && document.readyState === 'complete' && !!window.__kz`).catch(() => false), { timeout: 20000 });
    // The engine drops what is pressed before the page was drawn for the first time.
    await until('the film to start', async () => {
      for (const type of ['mousePressed', 'mouseReleased']) await cdp(id, 'Input.dispatchMouseEvent', { type, x: 60, y: 60, button: 'left', clickCount: 1 });
      return read(id, '!!film.srcObject');
    }, { timeout: 8000, interval: 300 });
    await until('sound from the film', async () => (await app.call('panes_audible')).includes(id), { timeout: 15000 });
    await until('the picture', () => read(id, 'film.videoWidth > 0'), { timeout: 5000 });
    // The interface has to have heard of it too.
    await until('the speaker in the tab', () => app.evaluate(`!!document.querySelector('[data-testid="audio-slot-${id}"]:not([aria-hidden])')`), { timeout: 8000 });
  };

  let first;
  let second;

  before(async () => {
    site = await startSite();
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'pulse', port: 0, twoRows: true });
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, auto_pip: true } });
    await app.restart();
    await app.waitFor('#address-bar');
    [first] = await tabs();
    await app.evaluate(`(document.querySelector('button[aria-label="Yeni sekme"]:not([role="tab"])').click(), true)`);
    second = await until('a second tab', async () => (await tabs()).find((id) => id !== first), { timeout: 5000 });
    await select(first);
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  it('plays on in a window of its own when another tab is chosen, and returns with its tab', async () => {
    await film(first, 'v=1');
    assert.equal(await inWindow(first), false);
    await select(second);
    await until('the video in its own window', () => inWindow(first), { timeout: 8000 });
    await sleep(1000);
    assert.equal(await read(first, '!film.paused'), true, 'it plays on');
    await select(first);
    await until('the video back in its page', async () => !(await inWindow(first)), { timeout: 8000 });
    assert.equal(await read(first, '!film.paused'), true);
  });

  it('is gone with the panic screen', async () => {
    await select(second);
    await until('the video in its own window', () => inWindow(first), { timeout: 8000 });
    await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'X', code: 'KeyX', windowsVirtualKeyCode: 88, modifiers: 10 });
    await until('no video window', async () => !(await inWindow(first).catch(() => false)), { timeout: 8000 });
    await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'X', code: 'KeyX', windowsVirtualKeyCode: 88, modifiers: 10 });
    await app.waitFor('#address-bar');
  });

  it('says so when the page does not allow it', async () => {
    first = (await tabs())[0];
    await select(first);
    await film(first, 'no=1');
    const other = (await tabs()).find((id) => id !== first) ?? null;
    if (other) await select(other);
    else await app.evaluate(`(document.querySelector('button[aria-label="Yeni sekme"]:not([role="tab"])').click(), true)`);
    await until('the notice', () => app.evaluate(`document.body.innerText.includes('ayrı pencerede oynamasına izin vermiyor')`), { timeout: 8000 });
    assert.equal(await inWindow(first), false);
  });

  it('knows a page that holds unsent text', async () => {
    const asked = () => app.call('pane_tool', { id: first, name: 'unsaved', args: [] });
    await select(first);
    assert.equal(await asked(), false);
    await read(first, '(document.getElementById("not").focus(), true)');
    await cdp(first, 'Input.insertText', { text: 'yarım kalan' });
    await until('the text is noticed', asked, { timeout: 5000 });
    await read(first, '(document.getElementById("not").value = "", true)');
    assert.equal(await asked(), false);
  });
});
