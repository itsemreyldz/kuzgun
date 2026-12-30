// What a picture of a screen cannot show: how it behaves with nothing in it, with too much in it, and when somebody is quick.
import assert from 'node:assert/strict';
import { pickInMore, sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Synthetic-Accept!7402';
const LONG = 'Çok uzun bir başlık: İstanbul’un kuşları, göç yolları ve kıyı kasabalarının dört mevsimi üzerine resimli bir inceleme';

describe('KUZGUN desktop — screens at their edges', function () {
  this.timeout(120000);
  let app;
  let site;
  before(async () => {
    site = await startSite();
    app = await startStandalone(PASSWORD, { name: 'accept' });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  const page = async () => (await app.call('e2e_views')).find((v) => v.visible && v.label.startsWith('pane-'));
  const popup = (script) => app.call('e2e_popup_read', { script });
  const floating = async () => (await app.call('e2e_views')).some((v) => v.label === 'popup');
  const gone = () => until('nothing floats', async () => !(await floating()), { timeout: 8000 });
  const drawn = (what) => until(`${what} in the popup`, () => popup(`!!document.querySelector(${JSON.stringify(what)})`).catch(() => false), { timeout: 10000 });
  const key = (name, more = {}) => app.evaluate(`(document.activeElement ?? window).dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({ key: name, bubbles: true, cancelable: true, ...more })})) && 0`);
  const popupKey = (name) => popup(`(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true })) && 0`);
  const visit = async (path) => {
    await app.type('#address-bar', `${site.url}${path}`);
    await app.enter();
    await until(path, async () => (await page())?.url.endsWith(path), { timeout: 20000 });
    await app.evaluate('document.activeElement?.blur()');
  };
  const settings = async (patch) => app.call('vault_update_settings', { settings: { ...(await app.call('vault_snapshot')).data.settings, ...patch } });
  const fits = () =>
    app.evaluate(`(() => {
      const home = document.querySelector('.kz-home'), shelf = document.querySelector('.kz-shelf')?.getBoundingClientRect();
      const heads = [...home.querySelectorAll('h2, h3')].filter((h) => h.getBoundingClientRect().height > 1 && !(h.parentElement.innerText.trim().length > h.innerText.trim().length)).map((h) => h.innerText);
      const out = shelf ? [...document.querySelectorAll('.kz-shelf a, .kz-shelf button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && (r.left < shelf.left - 1 || r.right > shelf.right + 1); }).length : 0;
      return { wide: home.scrollWidth - home.clientWidth, heads, out, shelf: shelf && [Math.round(shelf.left), Math.round(shelf.right), innerWidth], tiles: document.querySelectorAll('.kz-shelf a, .kz-shelf button').length };
    })()`);

  it('the new tab holds no favourite, four or twenty without an empty heading or a cut tile', async () => {
    let made = 0;
    for (const count of [0, 4, 20]) {
      for (; made < count; made++) await app.call('vault_add_bookmark', { title: made % 5 ? `Site ${made}` : `${LONG} ${made}`, url: `https://site-${made}.example/`, folder: '' });
      await app.restart();
      await app.waitFor('[data-testid=start-page]');
      const now = await fits();
      assert.deepEqual([now.wide <= 0, now.heads, now.out], [true, [], 0], `${count} favourites: ${JSON.stringify(now)}`);
      if (now.shelf) assert.ok(now.shelf[0] >= 0 && now.shelf[1] <= now.shelf[2], `the shelf is on the screen: ${now.shelf}`);
    }
  });

  it('a long name stays inside the bookmarks panel', async () => {
    await visit('makale');
    await key('b', { ctrlKey: true });
    await app.waitFor('aside');
    await sleep(500);
    const wide = await app.evaluate(`(() => { const a = document.querySelector('aside'); const r = a.getBoundingClientRect(); return [a.scrollWidth - a.clientWidth, [...a.querySelectorAll('*')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.right > r.right + 1; }).length]; })()`);
    assert.deepEqual(wide, [0, 0]);
    await key('Escape');
    await until('the panel is closed', () => app.evaluate(`!document.querySelector('aside')`));
  });

  it('a menu opened from its button gives the keyboard back to it on Escape', async () => {
    const button = '[aria-label="Diğer araçlar"]';
    await app.evaluate(`document.querySelector('${button}').focus()`);
    await app.click(button);
    await drawn('[role=menu]');
    await popupKey('Escape');
    await gone();
    assert.equal(await app.evaluate(`document.activeElement?.getAttribute('aria-label')`), 'Diğer araçlar');
    assert.ok(await page(), 'the page is still there');
  });

  it('the palette finds Turkish words however they are written, says when there is nothing, and closes on Escape', async () => {
    await key('k', { ctrlKey: true });
    await drawn('[role=combobox]');
    const search = (text) => popup(`(() => { const b = document.querySelector('[role=combobox]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(b, ${JSON.stringify(text)}); b.dispatchEvent(new Event('input', { bubbles: true })); return 0; })()`);
    const rows = () => popup(`[...document.querySelectorAll('[role=option]')].map((o) => o.innerText.split('\\n')[0]).join('|')`);
    for (const word of ['indirmeler', 'İNDİRMELER', 'INDIRMELER']) {
      await search(word);
      await until(`${word} is found`, async () => /İndir/.test(await rows()), { timeout: 5000 });
    }
    await search('zzqqxx-yok');
    await until('no row', async () => (await rows()) === '' || !/İndir/.test(await rows()), { timeout: 5000 });
    assert.ok((await popup(`document.body.innerText.trim().length`)) > 10, 'an empty search still says something');
    await popupKey('Escape');
    await gone();
  });

  it('Escape while a menu is still opening takes it away, whoever has the keyboard by then', async () => {
    const button = '[aria-label="Diğer araçlar"]';
    for (const wait of [0, 15, 40, 60, 70, 80, 90, 100, 150]) {
      await app.evaluate(`document.querySelector('${button}').focus()`);
      await app.click(button);
      await sleep(wait);
      // The key goes to the window that has the keyboard at this moment.
      const inMenu = await popup('document.hasFocus()').catch(() => false);
      await (inMenu ? popupKey('Escape') : key('Escape'));
      await gone();
      await until(`the keyboard is back after ${wait} ms`, () => app.evaluate(`document.activeElement?.getAttribute('aria-label') === 'Diğer araçlar'`), { timeout: 3000 });
    }
    assert.ok(await page(), 'the page is still there');
  });

  it('nothing is left behind by opening and closing ten times in a hurry', async () => {
    for (let i = 0; i < 10; i++) {
      await app.click('[aria-label="Diğer araçlar"]');
      await sleep(40 + (i % 3) * 60);
      await app.call('popup_close').catch(() => {});
      await key('k', { ctrlKey: true });
      await sleep(40);
      await app.call('popup_close').catch(() => {});
    }
    await gone();
    for (let i = 0; i < 10; i++) {
      await app.click('[data-protecting], [aria-label="Kalkan denetimi"]');
      await sleep(30);
      await key('Escape');
    }
    await until('no card, no dialog', () => app.evaluate(`!document.querySelector('[role=dialog]')`), { timeout: 5000 });
    await until('the page is back', async () => !!(await page()), { timeout: 8000 });
    // And it still opens at the first press afterwards.
    await sleep(500);
    await app.click('[aria-label="Diğer araçlar"]');
    await drawn('[role=menu]');
    await popupKey('Escape');
    await gone();
  });

  it('one thing lies over the window at a time, and Escape gives the page back', async () => {
    await key('b', { ctrlKey: true });
    await app.waitFor('aside');
    await app.click('[data-protecting], [aria-label="Kalkan denetimi"]');
    await until('the card took the place of the panel', () => app.evaluate(`document.querySelectorAll('[role=dialog]').length === 1 && !document.querySelector('aside')`));
    await key('Escape');
    await until('nothing is open', () => app.evaluate(`!document.querySelector('[role=dialog]')`));
    await until('the page is back', async () => { const p = await page(); return p && Math.round(p.x) === 0; }, { timeout: 8000 });
  });

  it('every side panel reaches the bottom and leaves the page beside it', async () => {
    for (const name of ['X-Ray aç/kapat', 'Sayfa araçları', 'Sepet', 'Yerel hafıza']) {
      await app.click('[aria-label="Diğer araçlar"]');
      await drawn('[role=menu]');
      await pickInMore(name, popup);
      await app.waitFor('aside[role=dialog]');
      await sleep(400);
      const [bottom, left, inner, scale] = await app.evaluate(`(() => { const r = document.querySelector('aside[role=dialog]').getBoundingClientRect(); return [r.bottom, r.left, innerHeight, devicePixelRatio]; })()`);
      assert.equal(bottom, inner, name);
      const p = await page();
      assert.ok(p && Math.abs((p.x + p.w) / scale - left) <= 2, `${name}: the page ends at ${p && (p.x + p.w) / scale}, the panel begins at ${left}`);
      await key('Escape');
      await until(`${name} is closed`, () => app.evaluate(`!document.querySelector('aside')`));
    }
  });

  it('reading leaves the page where it was, and Escape ends it', async () => {
    await app.call('e2e_pane_eval', { id: (await page()).label.slice(5), script: `document.body.style.minHeight='4000px';scrollTo(0,700)` });
    // The panel closed just before gives its width back, and the text around the place is set anew.
    await sleep(600);
    const place = async () => { const p = await until('the page', page); return app.call('e2e_pane_read', { id: p.label.slice(5), script: 'Math.round(scrollY)' }); };
    const before = await place();
    assert.ok(before > 300, `scrolled to ${before}`); // how far exactly depends on how the text was set
    await app.click('[aria-label="Diğer araçlar"]');
    await drawn('[role=menu]');
    await pickInMore('Okuma görünümü', popup);
    await app.waitFor('[data-testid=reader] article');
    await key('Escape');
    await until('the page', page);
    await sleep(300);
    assert.equal(await place(), before);
  });

  it('the side rail leaves no strip behind when it is switched off', async () => {
    const at = async () => { const p = await page(); return p && Math.round(p.x); };
    await settings({ vertical_tabs: true });
    await app.restart();
    await visit('makale');
    assert.ok((await at()) > 0, 'the rail stands beside the page');
    await settings({ vertical_tabs: false });
    await app.restart();
    await visit('makale');
    assert.equal(await at(), 0);
  });

  it('the middle button opens a link in a tab of its own and leaves the page in front', async () => {
    const front = await page();
    const id = front.label.slice(5);
    const tabs = () => app.evaluate(`document.querySelectorAll('[role=tab][data-tab]').length`);
    const before = await tabs();
    await app.call('e2e_pane_eval', { id, script: `scrollTo(0,0)` });
    const at = JSON.parse(await app.call('e2e_pane_read', { id, script: `(() => { const r = document.querySelector('#hedef').getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()` }));
    for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id, method: 'Input.dispatchMouseEvent', params: { type, ...at, button: 'middle', buttons: type === 'mousePressed' ? 4 : 0, clickCount: 1 } });
    await until('one more tab', async () => (await tabs()) === before + 1);
    await sleep(600);
    assert.equal((await until('a page in front', page)).label, front.label, 'the page in front stays');
    assert.equal(await tabs(), before + 1, 'and only one');
  });

  it('a tab put off comes back once, not again at the next start', async () => {
    const url = `${site.url}hedef?ertele`;
    await app.call('snooze_tab', { url, title: 'Ertelenen yazı', wakeMs: Date.now() + 1500 });
    await sleep(1800);
    const back = () => app.evaluate(`[...document.querySelectorAll('[role=tab][data-tab]')].filter((t) => /Ertelenen yazı/.test(t.getAttribute('aria-label'))).length`);
    await app.restart();
    await until('the tab is back', async () => (await back()) === 1);
    assert.equal((await app.call('vault_snapshot')).data.snoozed.length, 0);
    await app.restart();
    await sleep(1500);
    assert.ok((await back()) <= 1);
  });

  it('the technical details give the real version to whoever copies them', async () => {
    await key('t', { ctrlKey: true });
    await app.type('#address-bar', 'kuzgun://settings');
    await app.enter();
    await app.click('//nav[@aria-label="Ayar bölümleri"]//button[normalize-space()="Hakkında"]');
    await app.evaluate(`document.querySelector('[data-testid=settings] details summary').click()`);
    await app.click('//details//button[normalize-space()="Kopyala"]');
    const { version } = await app.call('app_info');
    await until('the copy', async () => (await app.call('e2e_clipboard')).includes(version));
  });

  it('news of a version is told once and never over a warning', async () => {
    await key('t', { ctrlKey: true });
    await app.type('#address-bar', 'https://paypa1.com/');
    await app.enter();
    await app.waitFor('[data-testid="lookalike-page"]', 20000);
    const news = () => app.evaluate(`[...document.querySelectorAll('section, [role=status], [role=region]')].filter((e) => /Güncelleme hazır/.test(e.innerText) && ![...e.children].some((c) => /Güncelleme hazır/.test(c.innerText) && c.matches('section, [role=status], [role=region]'))).length`);
    for (let i = 0; i < 3; i++) await app.call('e2e_update', { version: '9.9.0', notes: '## Yenilikler\n- Deneme' });
    await until('the news', async () => (await news()) > 0);
    assert.equal(await news(), 1);
    // The way back to safety is on the screen and nothing lies over it.
    const free = await app.evaluate(`(() => { const b = [...document.querySelectorAll('[data-testid=lookalike-page] button')][0]; const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return b.contains(e) || b === e; })()`);
    assert.equal(free, true);
  });

  it('several tabs chosen together close together and come back with one press; a pinned one stays', async () => {
    const strip = () => app.evaluate(`[...document.querySelectorAll('[role=tab][data-tab]')].map((t) => ({ id: t.dataset.tab, on: t.ariaSelected === 'true', name: t.ariaLabel }))`);
    const before = (await strip()).length;
    for (let i = 0; i < 3; i++) {
      await key('t', { ctrlKey: true });
      await visit(i === 1 ? 'makale' : 'uzun-yazi');
    }
    const mine = (await strip()).slice(-3);
    assert.equal((await strip()).length, before + 3);
    const press = (id, how) => app.evaluate(`document.querySelector('[data-tab="${id}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ${how}: true })) && 0`);
    await press(mine[0].id, 'shiftKey');
    await until('three are chosen', () => app.evaluate(`document.querySelectorAll('[data-marked]').length === 3`));
    assert.equal((await strip()).find((t) => t.on).id, mine[2].id);
    await app.evaluate(`document.querySelector('[data-tab="${mine[1].id}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 20 })) && 0`);
    await drawn('[role=menu]');
    await popup(`[...document.querySelectorAll('[role=menuitem]')].find((b) => /3 sekmeyi kapat/.test(b.textContent)).click() ?? 0`);
    await until('they are closed', async () => (await strip()).length === before);
    await app.click('//button[normalize-space()="Geri al"]');
    await until('they are back', async () => (await strip()).length === before + 3);
    assert.equal(await app.evaluate(`document.querySelectorAll('[data-marked]').length`), 0);
    // The pages that came back load and take the keyboard; the next test begins when they are done.
    await until('a page in front', page);
    await sleep(1500);
  });

  it('a question that erases begins on the answer that does not', async () => {
    await app.click('[aria-label="Diğer araçlar"]');
    await drawn('[role=menu]');
    await popup(`[...document.querySelectorAll('[role=menuitem]')].find((b) => /Oturumu temizle/.test(b.textContent)).click() ?? 0`);
    await app.waitFor('[role=dialog]');
    const tabs = await app.evaluate(`document.querySelectorAll('[role=tab][data-tab]').length`);
    assert.equal(await app.evaluate(`document.activeElement.textContent.trim()`), 'Vazgeç');
    await app.evaluate(`document.activeElement.click()`);
    await until('the question is gone', () => app.evaluate(`!document.querySelector('[role=dialog]')`));
    assert.equal(await app.evaluate(`document.querySelectorAll('[role=tab][data-tab]').length`), tabs);
  });
});
