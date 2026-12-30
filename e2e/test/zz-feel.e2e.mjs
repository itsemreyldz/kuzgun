// How the interface moves: closing tabs, coming back to a list, the seven profiles and one's own looks.
// Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { popupPage, startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';

describe('KUZGUN desktop — how it moves', function () {
  this.timeout(240000);
  let app;
  let site;
  let base;

  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `feel-${name}.png`)], { stdio: 'pipe' });
  };
  const open = async (path) => {
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await app.type('#address-bar', base + path);
    await app.enter();
    await until(`the page ${path}`, async () => (await app.call('e2e_views')).some((v) => v.url === base + path), { timeout: 15000 });
  };
  const view = async (address) => {
    await app.type('#address-bar', address);
    await app.enter();
  };
  const tabs = () => app.evaluate(`[...document.querySelectorAll('[role=tablist] .kz-tab')].map((t) => { const r = t.getBoundingClientRect(); return { title: t.innerText.trim(), x: Math.round(r.x), w: Math.round(r.width) }; })`);
  const root = (name) => app.evaluate(`document.documentElement.style.getPropertyValue('${name}')`);
  const pick = (name) => app.evaluate(`(() => { const set = [...document.querySelectorAll('fieldset')].filter((f) => f.querySelector('legend')?.textContent === 'Hareket').at(-1); const e = [...(set?.querySelectorAll('input') ?? [])].find((r) => r.parentElement.textContent.trim() === '${name}'); e?.click(); return !!e; })()`);
  const button = (name) => app.click(`//button[normalize-space()="${name}"]`);

  before(async () => {
    site = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
      res.end(`<!doctype html><meta charset="utf-8"><title>Sayfa ${req.url.slice(1)}</title><body>${req.url}</body>`);
    });
    const number = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));
    base = `http://127.0.0.1:${number}/`;
    app = await startStandalone(PASSWORD, { name: 'feel', port: 0, twoRows: true });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('keeps the next close button under the pointer, and leaves no picture of a closed tab', async () => {
    for (let i = 1; i <= 11; i++) await open(`s${i}`);
    await app.evaluate(`document.querySelector('[role=tablist]').scrollLeft = 0`);
    await sleep(300);
    const before = await tabs();
    const seen = await app.evaluate(`(async () => {
      const strip = document.querySelector('[role=tablist]');
      const nth = (i) => [...strip.querySelectorAll('.kz-tab')][i];
      const spot = nth(5).querySelector('[data-close]').getBoundingClientRect();
      const press = () => {
        const at = document.elementFromPoint(spot.x + spot.width / 2, spot.y + spot.height / 2)?.closest('[data-close]');
        at?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
        return !!at;
      };
      const out = [];
      for (let i = 0; i < 3; i++) {
        const hit = press();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const copies = document.querySelectorAll('body .kz-tab').length - strip.querySelectorAll('.kz-tab').length;
        await new Promise((r) => setTimeout(r, 350));
        out.push({ hit, copies, width: Math.round(nth(5).getBoundingClientRect().width) });
      }
      strip.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
      await new Promise((r) => setTimeout(r, 400));
      return { out, held: strip.style.getPropertyValue('--kz-tab') };
    })()`);
    assert.deepEqual(seen.out.map((o) => [o.hit, o.copies]), [[true, 0], [true, 0], [true, 0]]);
    for (const o of seen.out) assert.ok(Math.abs(o.width - before[5].w) <= 1, `${o.width} px beside ${before[5].w} px`);
    assert.equal(seen.held, '');
    const after = await tabs();
    assert.equal(after.length, before.length - 3);
    assert.deepEqual(after.slice(0, 5).map((t) => t.title), before.slice(0, 5).map((t) => t.title));
    assert.equal(after[5].title, before[8].title);
  });

  it('changes tabs without a movement that the page has to draw itself', async () => {
    // A colour or a shadow that fades keeps the page's own thread awake, and with it every tab that slides (surfaces.css).
    // Between a page and a new tab: only then does the address field change its look.
    // Few enough that every tab has room: then nothing has to scroll either.
    await app.evaluate(`(async () => { for (let i = 0; i < 40 && document.querySelectorAll('[role=tab][data-tab]').length > 1; i++) { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', ctrlKey: true, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 60)); } })()`);
    await open('kayma');
    await open('kayma2');
    const seen = await app.evaluate(`(async () => {
      const seen = new Set(), tabs = () => [...document.querySelectorAll('[role=tab][data-tab]')];
      document.addEventListener('scroll', (e) => seen.add('scroll of ' + e.target.getAttribute?.('role')), true);
      const watch = async (act) => {
        act();
        for (let i = 0; i < 20; i++) {
          await new Promise(requestAnimationFrame);
          const slides = new Set();
          for (const a of document.getAnimations()) {
            if (a.playState !== 'running' || !(a.effect.getComputedTiming().duration > 1)) continue;
            // The engine gives neither of two to the compositor.
            if (!a.transitionProperty && !a.animationName && slides.size === slides.add(a.effect.target).size) seen.add('two slides at once');
            const names = a.transitionProperty ? [a.transitionProperty] : a.effect.getKeyframes().flatMap((k) => Object.keys(k)).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k));
            for (const n of names) seen.add(n + ' on ' + String(a.effect.target.className).split(' ')[0]);
          }
        }
        await new Promise((r) => setTimeout(r, 400));
      };
      await watch(() => document.querySelector('[aria-label="Yeni sekme"]:not([role="tab"])').click());
      await watch(() => tabs().at(-2).click());
      await watch(() => tabs().at(-1).click());
      await watch(() => tabs().at(-3).click());
      await watch(() => tabs().at(-2).click());
      await watch(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', ctrlKey: true, bubbles: true, cancelable: true })));
      return [...seen];
    })()`);
    assert.ok(seen.some((m) => m.startsWith('transform ')), `no tab was seen to slide: ${seen}`);
    assert.deepEqual(seen.filter((m) => !/^(transform|translate|scale|rotate|opacity) /.test(m)), []);
  });

  it('comes back to the search, the row and the focus of the history, with one short light', async () => {
    await view('kuzgun://history');
    await app.waitFor('[data-testid="history-page"] [data-row]');
    await app.type('[aria-label="Geçmişte ara"]', 'Sayfa s1');
    await until('the search', async () => (await app.evaluate(`document.querySelectorAll('[data-testid="history-page"] [data-row]').length`)) <= 7);
    const url = await app.evaluate(`(() => { const row = document.querySelectorAll('[data-testid="history-page"] [data-row]')[2]; row.querySelector('button').click(); return row.dataset.row; })()`);
    await until('the page of the row', async () => (await app.call('e2e_views')).some((v) => v.url === url && v.visible !== false));
    await view('kuzgun://history');
    await app.waitFor('[data-testid="history-page"] [data-row]');
    const back = await until('the light', () => app.evaluate(`(() => { const lit = document.querySelector('.kz-trace'); return lit && { row: lit.dataset.row, focus: lit.contains(document.activeElement), query: document.querySelector('[aria-label="Geçmişte ara"]').value }; })()`));
    assert.deepEqual(back, { row: url, focus: true, query: 'Sayfa s1' });
    shot('trace');
    await sleep(900);
    assert.equal(await app.evaluate(`document.querySelectorAll('.kz-trace').length`), 0, 'the light goes out by itself');
  });

  it('finds a setting by its name in the palette and shows its row', async () => {
    await open('video');
    await app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true }))`);
    const page = await popupPage(app.port());
    await until('the palette', () => page.evaluate(`!!document.querySelector('[role=combobox]')`));
    const write = (text) => page.evaluate(`(() => { const e = document.querySelector('[role=combobox]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${text}'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const rows = `[...document.querySelectorAll('[role=option]')].map((e) => e.innerText.replace(/\\s+/g, ' ').trim())`;
    await write('küçük ekran');
    await until('the alias', async () => (await page.evaluate(rows)).some((r) => r.startsWith('Küçük oynatıcı')));
    await write('gecmisi kaydet');
    const at = await until('the setting', async () => {
      const i = (await page.evaluate(rows)).findIndex((r) => /^Geçmişi kaydet/.test(r) && /Gizlilik|Kasa|Gezinme/.test(r));
      return i >= 0 && { i };
    });
    await page.evaluate(`document.querySelectorAll('[role=option]')[${at.i}].click()`);
    const lit = await until('the row of the setting', () => app.evaluate(`document.querySelector('.kz-trace[data-row]')?.dataset.row`));
    assert.equal(lit, 'save_history');
    shot('setting');
  });

  it('wears seven profiles, turns back twenty times at once, and keeps one’s own look', async () => {
    await view('kuzgun://settings');
    await app.click('//nav//button[contains(normalize-space(), "Görünüm")]');
    const paces = {};
    for (const name of ['Sistem', 'Sakin', 'Dengeli', 'Canlı', 'Hızlı', 'Kapalı']) {
      await until(name, () => pick(name));
      await sleep(150);
      paces[name] = [await root('--kz-pace'), await root('--kz-far'), await app.evaluate(`document.documentElement.dataset.motion`)];
    }
    assert.equal(paces['Hızlı'][0], '0.72');
    assert.equal(Number(paces.Sakin[1]), Number(paces.Dengeli[1]) / 2);
    assert.equal(paces['Kapalı'][2], 'off');
    await pick('Sistem');
    await sleep(400);
    // Twenty presses with no wait between: the last one counts and nothing stays half way.
    const end = await app.evaluate(`(async () => {
      const key = document.querySelector('header [aria-label^="Parolalar"], [aria-label^="Parolalar"]');
      for (let i = 0; i < 20; i++) { key.click(); await new Promise((r) => setTimeout(r, i % 3 ? 12 : 60)); }
      await new Promise((r) => setTimeout(r, 700));
      return { open: document.querySelectorAll('.kz-drawer').length, moving: document.getAnimations().filter((a) => a.playState === 'running').map((a) => (a.animationName ?? a.transitionProperty ?? a.id) + ' of ' + (a.effect?.target?.getAttribute('aria-label') ?? a.effect?.target?.className ?? '?')) };
    })()`);
    assert.deepEqual(end, { open: 0, moving: [] });
  });

  it('shows its own numbers in the studio, compares with the look before and keeps one by name', async () => {
    await app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true }))`);
    const page = await popupPage(app.port());
    await until('the palette', () => page.evaluate(`!!document.querySelector('[role=combobox]')`));
    await page.evaluate(`(() => { const e = document.querySelector('[role=combobox]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, 'tema stüdyosu'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until('the command', () => page.evaluate(`/Tema Stüdyosu/i.test(document.querySelector('[role=option]')?.innerText ?? '')`));
    await page.evaluate(`document.querySelector('[role=option]').click()`);
    await app.waitFor('[role=dialog] [data-testid="motion-example"]');
    await pick('Hızlı');
    await until('the draft is worn', async () => (await root('--kz-pace')) === '0.72');
    const held = await app.evaluate(`(async () => {
      const key = [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Öncekini göster');
      const pace = () => document.documentElement.style.getPropertyValue('--kz-pace');
      key.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
      const before = pace();
      key.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
      return [before, pace()];
    })()`);
    assert.deepEqual(held, ['1', '0.72']);
    await app.type('[aria-label="Görünümün adı"]', 'Gece');
    await button('Bu görünümü sakla');
    await until('the look is kept', () => app.evaluate(`!!document.querySelector('[aria-label="“Gece” görünümünü sil"]')`));
    await app.evaluate(`document.querySelector('[data-testid="motion-example"]').scrollIntoView({ block: 'center' })`);
    shot('studio');
    await button('Vazgeç');
    await until('the look before', async () => (await root('--kz-pace')) === '1');
  });

  it('has the kept look after a restart', async () => {
    await app.restart();
    await app.waitFor('#address-bar');
    await view('kuzgun://settings');
    await until('the settings', () => pick('Sistem'));
    assert.equal(await root('--kz-pace'), '1');
    const { settings } = (await app.call('vault_snapshot')).data;
    assert.deepEqual(settings.saved_looks.map((l) => [l.name, l.theme.moves.profile]), [['Gece', 'fast']]);
  });
});
