// The look: Pure White, the one-line bar, the tab overview and the measured header height, in the real window.
// Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
let app;

const shot = async (name) => {
  const png = (await app.send('Page.captureScreenshot', { format: 'png' })).result?.data;
  mkdirSync(join(ROOT, 'shots'), { recursive: true });
  if (png) writeFileSync(join(ROOT, 'shots', `look-${name}.png`), Buffer.from(png, 'base64'));
};
/** rgb(0-255) as most colours are reported, color(srgb 0-1) as mixed ones are. */
const channel = (css) => css.match(/\d+(\.\d+)?/g).slice(0, 3).map((v) => Number(v) * (css.startsWith('color(srgb') ? 255 : 1));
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
    app = await startStandalone(PASSWORD, { name: 'look', port: 0, twoRows: true });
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

  it('keeps quick actions aligned and respects reduced motion', async () => {
    // Off until the user puts them on the page.
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, home_hidden: data.settings.home_hidden.filter((m) => m !== 'actions') } });
    await app.restart();
    await app.waitFor('[data-testid="start-page"] [role="group"] > button');
    const inspect = () => app.evaluate(`(() => {
      const actions = [...document.querySelectorAll('[data-testid="start-page"] [role="group"] > button')];
      const first = actions[0];
      return {
        count: actions.length,
        edit: [...document.querySelectorAll('[data-testid="start-page"] button')].filter((b) => b.getAttribute('aria-label') === 'Sayfayı düzenle').length,
        width: innerWidth,
        rows: new Set(actions.map(b => b.offsetTop)).size,
        clipped: actions.some(b => b.scrollWidth > b.clientWidth),
        duration: parseFloat(getComputedStyle(first).transitionDuration)
      };
    })()`);
    try {
      for (const value of ['no-preference', 'reduce']) {
        await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
        const state = await inspect();
        assert.equal(state.count, 6);
        assert.equal(state.edit, 1, 'editing the page has a button of its own');
        if (state.width >= 768) assert.equal(state.rows, 1);
        assert.equal(state.clipped, false);
        if (value === 'reduce') assert.ok(state.duration <= 0.001, JSON.stringify(state));
        else assert.ok(state.duration > 0 && state.duration <= 0.2, JSON.stringify(state));
      }
    } finally {
      await app.send('Emulation.setEmulatedMedia', { features: [] });
    }
  });

  it('Pure White paints a light window whose text stays readable', async () => {
    await setLook({ mode: 'light' });
    const h = await header();
    assert.equal(h.mode, 'light');
    assert.ok(luminance(h.headerBg) > 0.7, `the bar is light: ${h.headerBg}`);
    assert.ok(ratio(h.ink, h.headerBg) >= 4.5, `tab text contrast ${ratio(h.ink, h.headerBg).toFixed(2)}`);
    await shot('light');
  });

  it('a light window asks sites for their light look, at once and for pages opened later', async () => {
    const site = await startSite();
    const prefers = async (id) => app.call('e2e_pane_read', { id, script: "matchMedia('(prefers-color-scheme: light)').matches" });
    const light = (id, want) => until(`page prefers light = ${want}`, async () => (await prefers(id)) === want, { timeout: 8000 });
    const open = async () => {
      const before = new Set((await app.call('e2e_views')).map((v) => v.label));
      await app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', ctrlKey: true, bubbles: true }))`);
      await app.type('#address-bar', `${site.url}makale`);
      await app.enter();
      const made = await until('the page', async () => (await app.call('e2e_views')).find((v) => v.label.startsWith('pane-') && !before.has(v.label) && v.title === 'Uzun Makale'), { timeout: 20000 });
      return made.label.slice('pane-'.length);
    };
    try {
      const first = await open();
      await light(first, true);
      // Any other look leaves the choice to the system.
      const system = await app.evaluate("matchMedia('(prefers-color-scheme: light)').matches");
      await app.call('shell_theme', { mode: 'obsidian', light: false });
      await light(first, system);
      await app.call('shell_theme', { mode: 'light', light: true });
      await light(first, true);
      await light(await open(), true);
    } finally {
      await site.close();
    }
  });

  it('the one-line bar is a single thin row with the address pill on it', async () => {
    await setLook({ compact: true });
    const h = await header();
    assert.equal(h.compact, true);
    assert.ok(h.height >= 44 && h.height <= 50, `one row: ${h.height}`);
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
    await until('the overview is open', () => app.evaluate(`!!document.querySelector('[role="dialog"] ul[aria-label="Açık sekmeler"] li')`), { timeout: 15000 });
    await shot('overview');
  });

  it('Windows high contrast shows switches, choices, the field in use and one name in the address', async () => {
    await setLook({ compact: true });
    await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    try {
      await app.type('#address-bar', 'kuzgun://settings');
      await app.enter();
      await app.waitFor('[data-testid="settings"] nav button');
      await app.evaluate(`document.querySelectorAll('[data-testid=settings] nav button')[2].click()`);
      const seen = await until('the switches', () =>
        app.evaluate(`(() => {
          const css = (e) => getComputedStyle(e);
          const all = [...document.querySelectorAll('.kz-switch:not(:disabled)')];
          const [on, off] = ['true', 'false'].map((v) => all.find((e) => e.getAttribute('aria-checked') === v));
          if (!on || !off) return null;
          const search = document.querySelector('[data-testid=settings] input[type=search]');
          search.focus();
          const way = document.querySelector('[data-way]:has(input:checked)');
          return {
            lines: [on, off].map((e) => css(e).outlineStyle),
            fills: [on, off].map((e) => css(e).backgroundColor),
            knobs: [on, off].map((e) => css(e.firstElementChild).backgroundColor),
            search: css(search).outlineStyle,
            way: way && [css(way).outlineStyle, css(way.querySelector('.bg-accent')).backgroundColor, css(way).backgroundColor],
            under: css(document.getElementById('address-bar')).color,
          };
        })()`),
      );
      assert.deepEqual(seen.lines, ['solid', 'solid']);
      assert.notEqual(seen.fills[0], seen.fills[1], 'on and off differ');
      seen.knobs.forEach((k, n) => assert.notEqual(k, seen.fills[n], 'the knob is seen on its ground'));
      assert.equal(seen.search, 'solid', 'the field in use is outlined');
      assert.equal(seen.way[0], 'solid');
      assert.notEqual(seen.way[1], seen.way[2], 'the chosen way has its dot');
      assert.match(seen.under, /, 0\)$/, 'the address under the name of the page is not drawn');
      await shot('forced-colors');
    } finally {
      await app.send('Emulation.setEmulatedMedia', { features: [] });
    }
  });
});
