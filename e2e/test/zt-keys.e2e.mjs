// Keyboard mode and reassigned shortcuts with real key events in real pages.
import assert from 'node:assert/strict';
import { closeSettings, evalInPane, invoke, paneKey, session, tabNames, toggleSetting, typeAddress, until, visiblePanes } from './helpers.mjs';
import { startSite } from './server.mjs';

const $ = (selector) => session.browser.$(selector);
const press = async (selector) => {
  const element = await $(selector);
  await element.waitForClickable({ timeout: 15000 });
  await element.click();
};
const shows = (title) => until(`${title} on screen`, async () => (await visiblePanes()).find((v) => v.title === title), { timeout: 30000 });
const active = () => session.browser.execute(() => document.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('aria-label') ?? '');

const settings = async (change) => {
  await press('[aria-label="Yeni sekme"]:not([role="tab"])');
  await typeAddress('kuzgun://settings');
  await $('[data-testid="settings"]').waitForDisplayed({ timeout: 15000 });
  await change();
  await closeSettings();
};

let site;

describe('KUZGUN desktop — keyboard and contrast', function () {
  before(async () => {
    site = await startSite();
    await settings(async () => {
      await toggleSetting('Klavye kipi');
      await toggleSetting('Yüksek kontrast');
    });
    // Page scripts are fixed when a page is made: open these after the switch.
    for (const path of ['/makale', '/']) {
      await press('[aria-label="Yeni sekme"]:not([role="tab"])');
      await typeAddress(new URL(path, site.url).href);
      await until('the page', async () => (await visiblePanes()).some((v) => v.url.endsWith(path) && v.title), { timeout: 30000 });
    }
  });
  after(async () => {
    try {
      await settings(async () => {
        await toggleSetting('Klavye kipi');
        await toggleSetting('Yüksek kontrast');
      });
    } finally {
      await site?.close();
    }
  });

  it('draws stronger lines in high contrast', async () => {
    const seen = await session.browser.execute(() => [document.documentElement.dataset.contrast, getComputedStyle(document.documentElement).getPropertyValue('--kz-line')]);
    assert.equal(seen[0], 'high');
    assert.match(seen[1], /0?\.45|#ffffff73/i);
  });

  it('switches tabs with one key from page to page, but types into a field', async () => {
    const second = await active();
    const [page] = await visiblePanes();
    await paneKey(page.label, 'q', 81);
    const article = await shows('Uzun Makale');
    assert.notEqual(await active(), second);

    await evalInPane(article.label, "(() => { const box = document.createElement('input'); box.id = 'kutu'; document.body.prepend(box); box.focus(); })()");
    await paneKey(article.label, 'e', 69);
    await new Promise((done) => setTimeout(done, 800));
    assert.match(await active(), /Uzun Makale/);

    await evalInPane(article.label, "document.getElementById('kutu').blur()");
    await paneKey(article.label, 'e', 69);
    await until('the second page again', async () => (await active()) === second);
  });

  it('runs a reassigned shortcut and lets the old one go quiet', async () => {
    const vault = await invoke('vault_snapshot');
    await invoke('vault_update_settings', { settings: { ...vault.data.settings, shortcuts: { new_tab: 'ctrl+e' } } });
    const [page] = await visiblePanes();
    const before = (await tabNames()).length;
    const id = page.label.replace(/^pane-/, '');
    // Real key presses: the reassigned keys are matched by the engine hook, which synthetic ones skip.
    await invoke('e2e_ctrl_press', { id, vk: 84 });
    await new Promise((done) => setTimeout(done, 1000));
    assert.equal((await tabNames()).length, before, 'Ctrl+T moved away');
    await invoke('e2e_ctrl_press', { id, vk: 69 });
    await until('a new tab from Ctrl+E', async () => (await tabNames()).length === before + 1);
    await invoke('vault_update_settings', { settings: vault.data.settings });
  });
});
