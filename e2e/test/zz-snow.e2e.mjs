// The snow of the new tab in the real window: built in with the mouse and with the keyboard, tried out from the Theme
// Studio in the one running scene, and nothing of it left where it should not be.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHOTS, sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const EDIT = '[aria-label="Sayfayı düzenle"]';
const button = (name) => `//button[normalize-space(.)="${name}"]`;
const pick = (group, name) => `[...document.querySelectorAll('[aria-label="${group}"] label')].find((l) => l.textContent.trim().endsWith(${JSON.stringify(name)})).querySelector('input').click()`;

describe('KUZGUN desktop — building in the snow', function () {
  this.timeout(120000);
  let app;
  const has = (selector) => app.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const pieces = () => app.evaluate(`[...document.querySelectorAll('[aria-label="Seçili parça"] label')].map((l) => l.textContent.trim())`);
  const mouse = (type, x, y, buttons = 1) => app.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  const key = async (name) => {
    for (const type of ['keyDown', 'keyUp']) await app.send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[name] });
  };
  const shot = async (name) => {
    mkdirSync(SHOTS, { recursive: true });
    const { result } = await app.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(result.data, 'base64'));
  };
  const ready = async () => {
    await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  };
  const workshop = async () => {
    await app.click(EDIT);
    await app.click(button('Karla oyna'));
    await app.waitFor('[data-testid="snow-workshop"]');
  };
  /** The page in px, and a place of the field on it as the workshop reckons. */
  const at = async (x, down) => {
    const r = await app.evaluate(`(() => { const r = document.querySelector('[data-testid=start-page]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    return [r.x + r.w * x, r.y + r.h * down];
  };
  const drag = async (from, to, steps = 24) => {
    const [a, b] = [await at(...from), await at(...to)];
    await mouse('mousePressed', ...a);
    for (let i = 1; i <= steps; i++) await mouse('mouseMoved', a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps);
    await mouse('mouseReleased', ...b, 0);
    await sleep(80);
  };

  before(async () => {
    app = await startStandalone('snow-test-passphrase', { name: 'snow' });
    const { settings, theme } = (await app.call('vault_snapshot')).data;
    await app.call('vault_update_settings', { settings: { ...settings, toolbar: ['theme', 'lock'] } });
    await app.call('vault_update_theme', { theme: { ...theme, atmosphere: { ...theme.atmosphere, id: 'snow', density: 80 } } });
    await app.restart();
    await ready();
    await app.waitFor('[data-testid="atmosphere"]');
  });
  after(() => app?.stop());

  it('a snowman is rolled, stacked and dressed with the mouse', async () => {
    await workshop();
    assert.equal(await app.evaluate(`getComputedStyle(document.querySelector('.kz-home')).visibility`), 'hidden', 'the page steps aside');
    assert.equal(await has('[aria-label="Sayfayı düzenle"]'), false);
    // The first from a long way, the second from a short one: it is the lighter.
    await drag([0.15, 0.72], [0.8, 0.74], 40);
    assert.deepEqual(await pieces(), ['1. Kar topu']);
    await drag([0.2, 0.9], [0.32, 0.92]);
    assert.equal((await pieces()).length, 2);
    // Lifted over the other one, shown its place, and let go.
    const [from, over] = [await at(0.32, 0.9), await at(0.8, 0.6)];
    await mouse('mousePressed', ...from);
    for (let i = 1; i <= 24; i++) await mouse('mouseMoved', from[0] + ((over[0] - from[0]) * i) / 24, from[1] + ((over[1] - from[1]) * i) / 24);
    await sleep(120);
    await shot('kar-yerlesim-golgesi');
    await mouse('mouseReleased', ...over, 0);
    await until('a snowman', async () => (await pieces()).join() === '1. Kardan adam, 2 top');
    for (const extra of ['Havuç burun', 'Kömür gözler', 'Dal kollar', 'Bere', 'Atkı', 'Minik kuzgun']) await app.evaluate(pick('Süsler', extra));
    await app.click('[aria-label="Atkı rengi: Şafak"]');
    await app.evaluate(pick('Araç', 'İnce fırça'));
    await drag([0.1, 0.8], [0.3, 0.84]);
    await sleep(500);
    await shot('kar-atolyesi');
  });

  it('stays behind the page as a picture that takes no click, and is gone with the next start', async () => {
    await key('Escape');
    await until('the page again', async () => !(await has('[data-testid="snow-workshop"]')));
    const [x, y] = await at(0.8, 0.9);
    assert.equal(await app.evaluate(`document.elementFromPoint(${x}, ${y}).closest('canvas') === null`), true);
    await sleep(300);
    await shot('kar-son-gorunum');
    assert.equal((await app.call('vault_snapshot')).data.settings.snow_yard, null, 'nothing was written');
    await app.restart();
    await ready();
    await workshop();
    assert.deepEqual(await pieces(), []);
  });

  it('is built with the keyboard alone, and kept when that is asked for', async () => {
    await app.click(button('Bir avuç kar ekle'));
    await app.evaluate(`document.querySelector('[data-testid=snow-field]').focus()`);
    for (let i = 0; i < 12; i++) await key('ArrowRight');
    await app.click(button('Bir avuç kar ekle'));
    await app.evaluate(`document.querySelector('[data-testid=snow-field]').focus()`);
    await key('Enter');
    await until('a snowman', async () => (await pieces()).join() === '1. Kardan adam, 2 top');
    await app.click(button('Heykeli sil'));
    assert.deepEqual(await pieces(), []);
    await app.click(button('Geri al'));
    assert.equal((await pieces()).length, 1);
    await app.click('[data-testid="snow-workshop"] [role=switch]');
    await app.click(button('Bitir'));
    await until('written', async () => (await app.call('vault_snapshot')).data.settings.snow_yard?.statues.length === 1);
    await app.restart();
    await ready();
    await workshop();
    assert.equal((await pieces()).length, 1, 'it stands again');
    await key('Escape');
  });

  it('the Theme Studio tries a scene out in the one that runs, and gives the old one back', async () => {
    const shown = () => app.evaluate(`document.querySelectorAll('[data-testid="atmosphere"]').length`);
    /** How much of the scene differs from a moment before. */
    const moving = () => app.evaluate(`(async () => {
      const c = document.querySelector('[data-testid=atmosphere]');
      const read = () => c.getContext('2d').getImageData(0, 0, c.width, Math.min(200, c.height)).data;
      const a = read(); await new Promise((r) => setTimeout(r, 350)); const b = read();
      let n = 0; for (let i = 3; i < a.length; i += 40) n += Math.abs(a[i] - b[i]) > 8; return n;
    })()`);
    await app.click('header [aria-label="Tema Stüdyosu"]');
    await app.waitFor('//h2[normalize-space(.)="Tema Stüdyosu"]');
    assert.equal(await shown(), 1);
    assert.ok((await moving()) > 20, 'it snows behind the studio');
    await app.evaluate(pick('Ortam', 'Yağmur'));
    await sleep(600);
    assert.equal(await shown(), 1, 'one scene, not two');
    assert.ok((await moving()) > 20);
    await app.click(button('Vazgeç'));
    await sleep(400);
    assert.equal((await app.call('vault_snapshot')).data.theme.atmosphere.id, 'snow');
    assert.equal(await shown(), 1);
    assert.ok((await moving()) > 20, 'it still snows');
  });

  it('a lock takes the workshop away', async () => {
    await workshop();
    await app.click('[aria-label="Kasayı kilitle"]');
    await until('the lock', () => has('input[type=password]'));
    assert.equal(await has('[data-testid="snow-workshop"]'), false);
    assert.equal(await has('canvas'), false);
  });
});
