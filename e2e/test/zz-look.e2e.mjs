// The look: Pure White, the one-line bar, the tab overview and the measured header height, in the real window.
// Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
let app;

const shot = async (name) => {
  const png = (await app.send('Page.captureScreenshot', { format: 'png' })).result?.data;
  mkdirSync(join(ROOT, 'shots'), { recursive: true });
  if (png) writeFileSync(join(ROOT, 'shots', `look-${name}.png`), Buffer.from(png, 'base64'));
};
const channel = (css) => css.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
const luminance = (css) => {
  const [r, g, b] = channel(css).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const setLook = async ({ mode, compact, bar }) => {
  const view = await app.call('vault_snapshot');
  if (mode) await app.call('vault_update_theme', { theme: { ...view.data.theme, mode } });
  if (compact !== undefined) await app.call('vault_update_settings', { settings: { ...view.data.settings, compact_bar: compact } });
  if (bar !== undefined) await app.call('vault_update_settings', { settings: { ...(await app.call('vault_snapshot')).data.settings, bookmarks_bar: bar } });
  await app.restart();
  await app.waitFor('#address-bar');
};
const header = () =>
  app.evaluate(`(() => {
    const h = document.querySelector('header');
    const r = h.getBoundingClientRect();
    const cs = (e) => getComputedStyle(e);
    const bar = document.getElementById('address-bar');
    const tab = document.querySelector('[role="tab"]');
    return {
      mode: document.documentElement.dataset.mode,
      height: Math.round(r.height),
      top: document.documentElement.style.getPropertyValue('--kz-top'),
      compact: h.dataset.compact === 'true',
      page: cs(document.body).backgroundColor,
      headerBg: cs(h).backgroundColor,
      ink: cs(tab).color,
      barCentre: Math.round(bar.getBoundingClientRect().left + bar.getBoundingClientRect().width / 2),
      width: innerWidth,
      pill: parseFloat(cs(bar.closest('form')).borderTopLeftRadius) > 12,
      tabMin: Math.round(tab.parentElement.getBoundingClientRect().width),
    };
  })()`);

describe('KUZGUN desktop — the look', function () {
  this.timeout(240000);

  before(async () => {
    app = await startStandalone(PASSWORD, { name: 'look', port: 0 });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(() => app?.stop());

  it('opens dark and two rows tall, the height published for the drawers', async () => {
    const h = await header();
    assert.equal(h.mode, 'dark');
    assert.equal(h.compact, false);
    assert.ok(h.height >= 78 && h.height <= 84, `two rows: ${h.height}`);
    assert.equal(h.top, `${h.height}px`);
    assert.ok(h.pill, 'the address field is a pill');
    assert.ok(h.tabMin >= 120, `a tab is at least 120 px wide: ${h.tabMin}`);
    await shot('dark');
  });

  it('Pure White paints a light window whose text stays readable', async () => {
    await setLook({ mode: 'light' });
    const h = await header();
    assert.equal(h.mode, 'light');
    assert.ok(luminance(h.headerBg) > 0.7, `the bar is light: ${h.headerBg}`);
    assert.ok(ratio(h.ink, h.headerBg) >= 4.5, `tab text contrast ${ratio(h.ink, h.headerBg).toFixed(2)}`);
    await shot('light');
  });

  it('the one-line bar is a single thin row with the address pill on it', async () => {
    await setLook({ compact: true });
    const h = await header();
    assert.equal(h.compact, true);
    assert.ok(h.height <= 40, `one row: ${h.height}`);
    assert.equal(h.top, `${h.height}px`);
    await shot('compact');
    await app.click('button[aria-label="Diğer araçlar"]');
  });

  it('the bookmarks bar adds one thin line under the one-line bar, and the height is published', async () => {
    await setLook({ compact: false, bar: true });
    const h = await header();
    assert.ok(h.height >= 108 && h.height <= 118, `three rows: ${h.height}`);
    assert.equal(h.top, `${h.height}px`);
    assert.equal(await app.evaluate(`!!document.querySelector('header [role="toolbar"][aria-label="Yer imleri çubuğu"]')`), true);
    await shot('bookmarks-bar');
    await setLook({ bar: false });
    assert.equal(await app.evaluate(`!document.querySelector('[data-testid="bookmarks-bar"]')`), true);
  });

  it('the tab overview shows every tab as a card', async () => {
    await app.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await app.click('button[aria-label="Tüm sekmeleri göster"]');
    await until('the overview is open', () => app.evaluate(`!!document.querySelector('[role="dialog"] [role="option"]')`), { timeout: 15000 });
    await shot('overview');
  });
});
