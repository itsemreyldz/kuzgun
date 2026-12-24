// Whole tasks, from the first key to the last, as somebody would do them in a day: a first run without a mouse, an errand over
// several links, and many tabs with private ones among them.
import assert from 'node:assert/strict';
import { sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Synthetic-Day!7402-kiyi';
const KEYS = { Tab: 9, Enter: 13, ' ': 32, ArrowDown: 40, ArrowRight: 39, Escape: 27 };

describe('KUZGUN desktop — whole tasks', function () {
  this.timeout(240000);
  let app;
  let site;
  const seen = { stops: 0 };

  before(async () => {
    site = await startSite();
    app = await startStandalone(PASSWORD, {
      name: 'day',
      beforeCreate: async (shell) => {
        const key = async (name, modifiers = 0) => {
          const text = { Enter: '\r', ' ': ' ' }[name];
          const k = { key: name, code: name === ' ' ? 'Space' : name, windowsVirtualKeyCode: KEYS[name], modifiers };
          await shell.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...(text ? { text } : {}), ...k });
          await shell.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
        };
        const here = () => shell.evaluate(`(() => { const e = document.activeElement; return [e?.tagName, e?.selectedOptions?.[0]?.text || e?.closest('label, button, summary')?.textContent?.trim() || e?.getAttribute('aria-label') || e?.labels?.[0]?.textContent || '', getComputedStyle(e).outlineStyle + getComputedStyle(e).boxShadow + (e.closest('label') ? getComputedStyle(e.closest('label')).outlineStyle + getComputedStyle(e.closest('label')).boxShadow : '')]; })()`);
        /** Walk with Tab until the wanted thing has the keyboard: nothing on the way may trap it. */
        const walkTo = async (name) => {
          for (let i = 0; i < 40; i++) {
            const [, text, ring] = await here();
            if (text.includes(name)) {
              assert.notEqual(ring.replaceAll('none', ''), '', `${name} shows that it has the keyboard`);
              return;
            }
            await key('Tab');
            seen.stops += 1;
          }
          throw new Error(`the keyboard never reached ${name}`);
        };
        const write = (text) => shell.send('Input.insertText', { text });
        const title = () => shell.evaluate(`document.querySelector('main h1, main h2')?.textContent ?? ''`);
        const on = (id) => until(`step ${id}`, () => shell.evaluate(`!!document.querySelector('#ob-h${id}')`));

        await shell.waitFor('#ob-h0');
        // The language is a list like any other; its first letter chooses.
        await walkTo('Türkçe');
        await shell.send('Input.dispatchKeyEvent', { type: 'char', text: 'D' });
        await until('German', async () => /Willkommen/.test(await title()));
        await sleep(1200);
        await shell.send('Input.dispatchKeyEvent', { type: 'char', text: 'T' });
        await until('Turkish again', async () => /hoş geldiniz/.test(await title()));
        await walkTo('Başla');
        await key('Enter');
        await on(1);
        await walkTo('Devam');
        await key('Enter');
        await on(2);
        // Back and forward: nothing chosen is lost, nothing is made twice.
        await walkTo('Geri');
        await key('Enter');
        await on(1);
        await walkTo('Devam');
        await key('Enter');
        await on(2);
        await walkTo('Devam');
        await key('Enter');
        await on(3);

        await walkTo('Ana parola');
        await write(PASSWORD);
        await walkTo('Parolayı doğrulayın');
        await write('Synthetic-Other!1');
        await walkTo('Parolamı kaybedersem');
        await key(' ');
        seen.mismatch = await shell.evaluate(`[document.body.innerText.includes('Parolalar eşleşmiyor.'), [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Kasayı oluştur').disabled]`);
        await key('Tab', 0);
        await walkTo('Parolayı doğrulayın');
        await shell.evaluate('document.activeElement.select()');
        await write(PASSWORD);
        await walkTo('Kasayı oluştur');
        await key('Enter');
        await shell.waitFor('//button[normalize-space()="KUZGUN’u başlat"]', 60000);
        await walkTo('KUZGUN’u başlat');
        await key('Enter');
        await shell.waitFor('#address-bar');
      },
    });
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, clipboard_links: false } });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  const panes = async () => (await app.call('e2e_views')).filter((v) => v.label.startsWith('pane-'));
  const read = (v, script) => app.call('e2e_pane_read', { id: v.label.slice(5), script });
  const shown = (part) => until(`a page at ${part}`, async () => {
    const v = (await panes()).find((x) => x.visible && x.url.includes(part));
    return v && (await read(v, `document.readyState === 'complete' && location.href.includes(${JSON.stringify(part)})`)) ? v : null;
  }, { timeout: 25000, interval: 250 });
  const strip = () => app.evaluate(`[...document.querySelectorAll('[role="tab"][data-tab]')].map((t) => t.getAttribute('aria-label') ?? t.textContent)`);
  const visit = async (url) => {
    await app.type('#address-bar', url);
    await app.enter();
  };
  const press = (key, more) => app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ key, bubbles: true, cancelable: true, ...more })})) && 0`);
  const fromMenu = async (...names) => {
    await app.click('[aria-label="Diğer araçlar"]');
    for (const name of names) {
      await until(`menu line ${name}`, () => app.call('e2e_popup_read', { script: `(() => { const e = [...document.querySelectorAll('[role^="menuitem"]')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(name)})); e?.click(); return !!e; })()` }).catch(() => false), { timeout: 10000 });
    }
  };

  it('the first run can be done without a mouse, and a wrong repeat makes no vault', () => {
    assert.deepEqual(seen.mismatch, [true, true]);
    assert.ok(seen.stops < 90, `${seen.stops} stops of the keyboard for the whole first run`);
  });

  it('three links looked at, two put side by side, kept under a name, closed and brought back', async () => {
    await visit(`${site.url}makale`);
    const page = await shown('/makale');
    await read(page, `(() => { const i = document.createElement('input'); i.id = 'taslak'; i.value = 'yarım kalan yazı'; document.body.append(i); scrollTo(0, 300); return 0; })()`);
    const at = await read(page, 'Math.round(scrollY)');
    for (const n of [1, 2, 3]) {
      const under = await shown('/makale');
      const spot = await read(under, `(() => {
        document.querySelector('#dene')?.remove();
        const a = Object.assign(document.createElement('a'), { id: 'dene', href: '${site.url}second?ilan=${n}', textContent: 'ilan' });
        a.style.cssText = 'position:fixed;left:40px;top:40px;z-index:99999;padding:12px;background:#fff';
        document.body.append(a);
        const r = a.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id: under.label.slice(5), method: 'Input.dispatchMouseEvent', params: { type, ...spot, button: 'left', clickCount: 1, modifiers: 1 } });
      await shown(`/second?ilan=${n}`);
      if (n < 3) {
        await press('Escape');
        await until('the preview is gone', async () => !(await panes()).some((v) => v.label.startsWith('pane-peek-')), { timeout: 8000 });
      }
    }
    await app.click('[aria-label="Yan yana aç"]');
    const both = await until('two pages side by side', async () => {
      const v = (await panes()).filter((x) => x.visible);
      return v.length === 2 ? v : null;
    }, { timeout: 10000 });
    const first = both.find((v) => v.url.includes('/makale'));
    assert.deepEqual(await read(first, `[document.querySelector('#taslak').value, Math.round(scrollY) > 0]`), ['yarım kalan yazı', at > 0], 'what was typed and where the page stood');

    await until('it is on the disk', async () => (await app.call('vault_snapshot')).data.session.length === 2, { timeout: 10000 });
    await fromMenu('Araçlar', 'Kayıtlı oturumlar');
    await app.type('[aria-label="Oturum adı"]', 'İlanlar');
    await app.enter();
    await until('it is kept', async () => (await app.call('capsules_list')).some((c) => c.name === 'İlanlar'), { timeout: 8000 });
    await press('Escape');
    // Close both, start again, bring them back.
    for (let left = (await strip()).length; left > 1; left--) await press('w', { ctrlKey: true }), await sleep(300);
    await visit('kuzgun://history');
    await until('no page is open', async () => !(await panes()).some((v) => v.visible), { timeout: 8000 });
    await fromMenu('Araçlar', 'Kayıtlı oturumlar');
    await app.click('//button[contains(., "İlanlar")]');
    await app.click('//button[normalize-space()="2 sekmeyi aç"]');
    await until('both are back', async () => {
      const urls = (await panes()).filter((v) => v.visible).map((v) => v.url);
      return urls.some((u) => u.includes('/makale')) && urls.some((u) => u.includes('ilan=3'));
    }, { timeout: 20000 });
    await press('Escape');
  });

  it('fifty tabs and three private ones: the private ones are named nowhere', async () => {
    const tabs = Array.from({ length: 50 }, (_, i) => ({ url: `${site.url}second?is=${i}`, title: `İş ${i}`, pinned: false, tag: null }));
    await app.call('capsule_save', { name: 'Elli', version: { saved_ms: 0, tabs, active: 0, split: null } });
    await app.restart();
    await app.waitFor('#address-bar');
    await fromMenu('Araçlar', 'Kayıtlı oturumlar');
    await app.click('//button[contains(., "Elli")]');
    await app.click('//button[normalize-space()="50 sekmeyi aç"]');
    await until('fifty tabs', async () => (await strip()).length >= 50, { timeout: 20000 });
    await press('Escape');
    for (const n of [1, 2, 3]) {
      const before = (await strip()).length;
      await press('n', { ctrlKey: true, shiftKey: true });
      await until('one more tab', async () => (await strip()).length === before + 1, { timeout: 8000 });
      await visit(`${site.url}second?gizlisir=${n}`);
      await shown(`gizlisir=${n}`);
    }
    assert.ok((await panes()).length <= 12, 'what was brought back sleeps until it is looked at');
    await press('w', { ctrlKey: true });
    await sleep(500);

    // Another space and back, then an ordinary tab.
    await fromMenu('Çalışma alanları', 'İş');
    await until('the other space', async () => (await strip()).length < 10, { timeout: 8000 });
    assert.doesNotMatch((await strip()).join(), /gizlisir/, 'nor in another space');
    await fromMenu('Çalışma alanları', 'Kişisel');
    await until('fifty again', async () => (await strip()).length >= 50, { timeout: 8000 });
    await press('t', { ctrlKey: true });
    await sleep(500);
    await app.type('#address-bar', 'gizlisir');
    await sleep(900);
    assert.equal(await app.evaluate(`[...document.querySelectorAll('[role=listbox] [role=option]')].filter((o) => o.textContent.includes('gizlisir=')).length`), 0, 'not among the suggestions');
    await press('Escape');
    await press('t', { ctrlKey: true, shiftKey: true });
    await sleep(800);
    const active = await app.evaluate(`document.querySelector('[role=tab][aria-selected=true]')?.getAttribute('aria-label') ?? ''`);
    assert.doesNotMatch(active, /gizlisir/, 'a closed private tab is not opened again');
    await sleep(3000);
    const { data } = await app.call('vault_snapshot');
    assert.doesNotMatch(JSON.stringify([data.session, data.history, data.bookmarks, await app.call('capsules_list')]), /gizlisir/);
  });
});
