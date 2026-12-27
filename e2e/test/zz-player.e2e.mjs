// The small player of the page in front, in both arrangements of the top bar, and the menu's three lesser-known
// commands. Runs without WebDriver.
import assert from 'node:assert/strict';
import { sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { popupPage, startStandalone } from './standalone.mjs';

const PASSWORD = 'Synthetic-Player!5180';
const KEY = 'button[aria-label^="Küçük oynatıcı (video)"]';

for (const [name, twoRows, port] of [['single', false, 9391], ['classic', true, 9392]]) {
  describe(`KUZGUN desktop — the small player, ${name} bar`, function () {
    this.timeout(180000);
    let app;
    let site;
    before(async () => {
      site = await startSite();
      app = await startStandalone(PASSWORD, { name: `player-${name}`, port, twoRows });
      await app.restart();
      await app.waitFor('#address-bar');
    });
    after(async () => {
      app?.stop();
      await site?.close();
    });

    const active = () => app.evaluate(`document.querySelector('[role="tab"][data-tab][aria-selected="true"]').dataset.tab`);
    const read = async (script, id) => app.call('e2e_pane_read', { id: id ?? (await active()), script });
    const out = (id) => read('document.pictureInPictureElement?.id ?? ""', id);
    const offered = () => app.evaluate(`!!document.querySelector('${KEY}')`);
    const says = (text) => until(`“${text}”`, () => app.evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`), { timeout: 6000 });
    const go = async (path) => {
      await app.type('#address-bar', site.url + path);
      await app.enter();
      await until(path, async () => read(`location.href.endsWith(${JSON.stringify(path)}) && document.readyState === 'complete' && !!window.__kz`).catch(() => false), { timeout: 20000 });
      await app.evaluate('document.activeElement?.blur()');
    };
    /** Start what is in the page with a real click, as the engine asks for sound. */
    const start = async () => {
      const id = await active();
      await until('the film to start', async () => {
        for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id, method: 'Input.dispatchMouseEvent', params: { type, x: 60, y: 60, button: 'left', clickCount: 1 } });
        return read('!!film.srcObject && film.videoWidth > 0 && !film.paused');
      }, { timeout: 8000, interval: 300 });
    };
    const inPopup = async (act) => {
      const page = await popupPage(port);
      try {
        await until('the menu is drawn', () => page.evaluate(`!!document.querySelector('[role^="menuitem"]')`), { timeout: 8000 });
        return await act(page);
      } finally {
        page.close();
      }
    };
    const line = (name) => inPopup((page) => until(`the line ${name}`, () => page.evaluate(`(() => { const l = [...document.querySelectorAll('[role^="menuitem"]')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(name)})); if (!l) return false; l.click(); return true; })()`), { timeout: 5000 }));
    const menuGone = () => until('the menu is gone', async () => !(await app.call('e2e_views')).some((v) => v.label === 'popup'), { timeout: 8000 });
    const more = async (...path) => {
      await menuGone();
      await sleep(400);
      await app.click('[aria-label="Diğer araçlar"]');
      for (const name of path) await line(name);
      await menuGone();
    };

    it('is not offered by a page with sound only', async () => {
      await go('ses');
      await read('(tone.muted = true, tone.play(), true)');
      await sleep(1200);
      assert.equal(await offered(), false);
    });

    it('takes a playing video out and puts it back, one press each', async () => {
      await go('film?v=1');
      assert.equal(await offered(), false, 'nothing plays yet');
      await start();
      await until('the button', offered, { timeout: 9000 });
      await app.click(KEY);
      await until('the video in the corner', async () => (await out()) === 'film', { timeout: 5000 });
      assert.equal(await read('!film.paused'), true);
      await app.click(KEY);
      await until('the video back in the page', async () => (await out()) === '', { timeout: 5000 });
      assert.equal(await read('!film.paused'), true);
    });

    it('stays out while another tab is in front, and its page is not put to rest', async () => {
      const film = await active();
      await app.click(KEY);
      await until('the video in the corner', async () => (await out(film)) === 'film', { timeout: 5000 });
      await app.evaluate(`(document.querySelector('button[aria-label="Yeni sekme"]:not([role="tab"])').click(), true)`);
      await until('a new tab in front', async () => (await active()) !== film, { timeout: 5000 });
      assert.equal(await offered(), false, 'the new tab has no video');
      assert.equal(await app.call('pane_float', { id: film, what: 'look' }), 'on');
      await app.evaluate(`(document.querySelector('[role="tab"][data-tab="${film}"]').click(), true)`);
      await sleep(600);
      assert.equal(await out(film), 'film', 'what the user took out stays out');
      await app.click(KEY);
      await until('back', async () => (await out(film)) === '', { timeout: 5000 });
    });

    it('works for a video without sound and after the page changed its address by itself', async () => {
      await go('film?mute=1');
      await start();
      await until('the button', offered, { timeout: 9000 });
      // The engine reports sound only: such a page says itself that it is being watched, and is not put to rest.
      const look = async () => app.call('pane_float', { id: await active(), what: 'look' });
      assert.equal(await look(), 'playing');
      await read('(film.pause(), true)');
      assert.equal(await look(), 'none');
      await read('(film.play(), true)');
      await read(`(history.pushState(null, '', '/film?mute=2'), true)`);
      await until('the button for the new address', offered, { timeout: 6000 });
      await app.click(KEY);
      await until('the silent video in the corner', async () => (await out()) === 'film', { timeout: 5000 });
      // Leaving the page takes the little window along.
      await go('makale');
      assert.deepEqual([await out(), await offered()], ['', false]);
    });

    it('asks which one when two play, and takes the one chosen', async () => {
      await go('film?two=1');
      await start();
      await until('the button', offered, { timeout: 9000 });
      await app.click(KEY);
      await line('Video 2');
      await until('the second video in the corner', async () => (await out()) === 'ikinci', { timeout: 5000 });
      await menuGone();
      await app.click(KEY);
      await until('back', async () => (await out()) === '', { timeout: 5000 });
    });

    it('says so when the page refuses, and when the video belongs to another site', async () => {
      await go('film?no=1');
      await start();
      await until('the button', offered, { timeout: 9000 });
      await app.click(KEY);
      await says('sayfa izin vermiyor');
      assert.equal(await out(), '');
      await go('film?embed=1');
      await more('Bu sayfa', 'Küçük oynatıcı (video)');
      await says('başka bir siteden gömülüyse');
    });

    it('opens the three commands the menu keeps in its groups', async () => {
      await more('Araçlar', 'Kayıtlı oturumlar');
      await app.waitFor('//aside//h2[contains(., "oturum")]');
      await app.click('[aria-label="Paneli kapat"]');
      await more('Araçlar', 'Yinelenen sekmeleri toparla');
      await until('the window or the notice about duplicates', () => app.evaluate(`/[Yy]inelenen/.test(document.querySelector('[role="dialog"], [role="status"]')?.innerText ?? '') || /[Yy]inelenen/.test(document.body.innerText)`), { timeout: 5000 });
      await app.evaluate(`(document.querySelector('[role="dialog"] [aria-label="Kapat"]')?.click(), true)`);
      await more('Görünüm', 'Sade görünüm');
      await until('only the page', () => app.evaluate(`!document.querySelector('header .kz-row, header .kz-toolbar') || getComputedStyle(document.querySelector('header')).display === 'none'`), { timeout: 5000 });
      await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'F', code: 'KeyF', windowsVirtualKeyCode: 70, modifiers: 10 });
      await app.waitFor('[aria-label="Diğer araçlar"]');
    });

    it('opens and closes twenty times without leaving a process or a sound behind', async () => {
      await go('film?v=20');
      await start();
      await until('the button', offered, { timeout: 9000 });
      const count = async () => (await app.call('health_snapshot')).processes.length;
      const before = await count();
      for (let i = 0; i < 20; i++) {
        await app.click(KEY);
        await until(`out ${i}`, async () => (await out()) === 'film', { timeout: 5000, interval: 50 });
        await app.click(KEY);
        await until(`back ${i}`, async () => (await out()) === '', { timeout: 5000, interval: 50 });
      }
      assert.equal(await read('!film.paused'), true);
      await go('makale');
      await until('silence', async () => (await app.call('panes_audible')).length === 0, { timeout: 8000 });
      const after = await count();
      assert.ok(after <= before, `${before} processes before, ${after} after`);
    });

    it('ends with the lock', async () => {
      await go('film?v=2');
      await start();
      await until('the button', offered, { timeout: 9000 });
      await app.click(KEY);
      await until('the video in the corner', async () => (await out()) === 'film', { timeout: 5000 });
      await app.click('[aria-label^="Kasayı kilitle"]');
      await until('no page is left', async () => !(await app.call('e2e_views')).some((v) => v.label.startsWith('pane-')), { timeout: 8000 });
      assert.deepEqual(await app.call('panes_audible').catch(() => []), []);
    });
  });
}
