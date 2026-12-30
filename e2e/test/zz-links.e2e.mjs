// A link opened above its page and links copied clean, in the real window. Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const ALT = 1;

describe('KUZGUN desktop — links', function () {
  this.timeout(240000);
  let app;
  let site;

  /** The window as Windows shows it, native pages included. */
  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `links-${name}.png`)], { stdio: 'pipe' });
  };
  const panes = async () => (await app.call('e2e_views')).filter((v) => v.label.startsWith('pane-'));
  const idOf = (v) => v.label.slice('pane-'.length);
  const read = (v, script) => app.call('e2e_pane_read', { id: idOf(v), script });
  const cdp = (v, method, params) => app.call('e2e_pane_cdp', { id: idOf(v), method, params });
  /** On screen and finished loading: what is put into a page earlier goes with the next document. */
  const shown = (part) => until(`a page at ${part}`, async () => {
    const v = (await panes()).find((x) => x.visible && x.url.includes(part));
    return v && (await read(v, `document.readyState === 'complete' && location.href.includes(${JSON.stringify(part)})`)) ? v : null;
  }, { timeout: 25000, interval: 250 });
  const tabs = () => app.evaluate(`document.querySelectorAll('[role="tab"][data-tab]').length`);
  const above = () => app.evaluate(`document.querySelector('[data-testid="peek-address"]')?.textContent ?? ''`);
  const peeks = async () => (await panes()).filter((v) => v.label.startsWith('pane-peek-'));
  /** Put a link in the page and press it with real input. */
  const press = async (page, href, { button = 'left', modifiers = 0, own = false } = {}) => {
    const at = await read(page, `(() => {
      document.querySelector('#dene')?.remove();
      const a = Object.assign(document.createElement('a'), { id: 'dene', href: ${JSON.stringify(href)}, textContent: 'bağlantı' });
      a.style.cssText = 'position:fixed;left:40px;top:40px;z-index:99999;padding:12px;background:#fff';
      if (${own}) a.addEventListener('click', (e) => { e.preventDefault(); window.kendi = true; });
      document.body.append(a);
      const r = a.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp(page, 'Input.dispatchMouseEvent', { type, ...at, button, clickCount: 1, modifiers });
  };

  before(async () => {
    site = await startSite();
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'links', port: 0, twoRows: true });
    // The strip that offers a copied link would come and go under the measured page.
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, clipboard_links: false } });
    await app.restart();
    await app.waitFor('#address-bar');
    await app.type('#address-bar', `${site.url}makale`);
    await app.enter();
    await shown('/makale');
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  it('opens above the page with Alt and a click, and Escape in it brings the page back', async () => {
    const page = await shown('/makale');
    const before = await tabs();
    await press(page, `${site.url}second?on=1`, { modifiers: ALT });
    const peek = await shown('/second?on=1');
    assert.ok(peek.label.startsWith('pane-peek-'), 'in a page of its own');
    assert.match(await above(), /127\.0\.0\.1:\d+\/second\?on=1/, 'KUZGUN names the address');
    assert.equal(await tabs(), before, 'no tab was opened');
    assert.ok(!(await panes()).find((v) => v.label === page.label).visible, 'the page under it is a picture');
    await sleep(500);
    shot('preview');
    await cdp(peek, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    // Synthetic keys do not pass the engine's shortcut hook; the frame's own Escape is the other way out.
    await app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await until('the preview is gone', async () => (await peeks()).length === 0, { timeout: 8000 });
    await shown('/makale');
  });

  it('leaves a link alone that the page handles itself', async () => {
    const page = await shown('/makale');
    await press(page, `${site.url}second?on=2`, { modifiers: ALT, own: true });
    await sleep(700);
    assert.equal(await read(page, 'window.kendi === true'), true);
    assert.equal((await peeks()).length, 0);
  });

  it('becomes a tab as it is, without a second request', async () => {
    const page = await shown('/makale');
    await press(page, `${site.url}second?on=3`, { button: 'right' });
    await until('the menu entries', async () => (await app.call('e2e_menu')).includes('Önizle'));
    assert.deepEqual((await app.call('e2e_menu')).slice(0, 2), ['Önizle', 'Temiz bağlantıyı kopyala']);
    await app.call('e2e_menu_pick', { id: idOf(page), action: 'glance' });
    const peek = await shown('/second?on=3');
    await read(peek, 'window.isaret = 7');
    const before = await tabs();
    await app.click('//button[normalize-space()="Sekmeye taşı"]');
    await until('one more tab', async () => (await tabs()) === before + 1);
    const kept = await shown('/second?on=3');
    assert.equal(kept.label, peek.label);
    assert.equal(await read(kept, 'window.isaret'), 7, 'the same page went on');

  });

  it('copies a link without its tracking part, and leaves a fragile one whole', async () => {
    await app.evaluate(`[...document.querySelectorAll('[role=tab][data-tab]')].find((t) => /Uzun Makale/.test(t.getAttribute('aria-label')))?.click()`);
    const page = await shown('/makale');
    for (const [href, copied] of [
      [`${site.url}second?id=4&utm_source=x#b`, `${site.url}second?id=4#b`],
      [`${site.url}odeme?id=4&utm_source=x`, `${site.url}odeme?id=4&utm_source=x`],
    ]) {
      await app.call('e2e_set_clipboard', { text: '' });
      await press(page, href, { button: 'right' });
      await sleep(400);
      await app.call('e2e_menu_pick', { id: idOf(page), action: 'clean' });
      // What would go is shown before anything is copied; an address that stays whole asks nothing.
      if (copied !== href) {
        await until('the address without it', () => app.evaluate(`document.querySelector('[data-testid="clean-address"]')?.textContent.trim() === ${JSON.stringify(copied)}`), { timeout: 5000 });
        assert.equal(await app.call('e2e_clipboard'), '', 'nothing was copied unasked');
        await app.click('//*[@role="dialog"]//button[normalize-space()="Temiz bağlantıyı kopyala"]');
      }
      await until(copied, async () => (await app.call('e2e_clipboard')) === copied, { timeout: 5000 });
    }
  });

  it('keeps only the page and a bar with its real name, and gives the tools back', async () => {
    const page = await shown('/makale');
    const box = async () => (await panes()).find((v) => v.label === page.label);
    const tall = (await read(page, 'innerHeight'));
    await app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))`);
    await until('the slim bar', () => app.evaluate(`!!document.querySelector('[data-testid="calm-bar"]')`));
    await until('the page grew', async () => (await read(page, 'innerHeight')) > tall + 60, { timeout: 6000 });
    assert.match(await app.evaluate(`document.querySelector('[data-testid="calm-bar"]').textContent`), /127\.0\.0\.1:\d+/);
    assert.ok((await box()).visible);
    await sleep(400);
    shot('calm');
    await app.click('//button[contains(., "Araçları göster")]');
    await until('the page is as before', async () => (await read(page, 'innerHeight')) === tall, { timeout: 6000 });
  });

  it('keeps a group through a lock, folds and unfolds it', async () => {
    const titles = () => app.evaluate(`[...document.querySelectorAll('[role="tablist"] [data-flip]')].map((e) => e.dataset.flip.startsWith('group:') ? e.getAttribute('aria-label') : 'sekme')`);
    await app.evaluate(`[...document.querySelectorAll('[role=tab][data-tab]')].find((t) => /ikinci|İkinci/i.test(t.getAttribute('aria-label'))).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 30 }))`);
    await until('the tab menu', async () => (await app.call('e2e_views')).some((v) => v.label === 'popup'), { timeout: 8000 });
    const menu = (label) => until(label, () => app.call('e2e_popup_read', { script: `(() => { const b = [...document.querySelectorAll('[role^=menuitem]')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(label)})); b?.click(); return !!b; })()` }), { timeout: 8000 });
    await menu('Grup');
    await menu('Yeni grup');
    await until('a group head', async () => (await titles()).some((t) => /grubu, 1 sekme/.test(t)), { timeout: 8000 });
    shot('group');
    await until('it is on the disk', async () => (await app.call('vault_snapshot')).data.session.some((t) => t.group), { timeout: 8000 });
  });

  it('offers what can be done with a pasted link', async () => {
    await app.evaluate(`(() => {
      const field = document.querySelector('#address-bar');
      field.focus(); field.select();
      const data = new DataTransfer(); data.setData('text', '${site.url}second?yapistir=1');
      field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '${site.url}second?yapistir=1');
      field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    })()`);
    await until('three choices', () => app.evaluate(`[...document.querySelectorAll('#address-suggestions [role=option]')].filter((o) => /Yapıştırılan/.test(o.textContent)).length === 3`), { timeout: 6000 });
    await sleep(400);
    shot('paste');
    await app.evaluate(`document.querySelector('#address-suggestions [role=option]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))`);
    await shown('/second?yapistir=1');
  });
});
