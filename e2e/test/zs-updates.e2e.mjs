// The update card and channel in the real window. No signed release can be made here, so
// the announcement is spoken by the test build; the beta channel is asked for real.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { dpr, invoke, placeholderRects, session, shot, typeAddress, until, visiblePanes } from './helpers.mjs';
import { APP } from './hooks.mjs';
import { startSite } from './server.mjs';

const BETA = join(dirname(APP), 'KuzgunData', 'beta.on');

const $ = (selector) => session.browser.$(selector);
const press = async (selector) => {
  const element = await $(selector);
  await element.waitForClickable({ timeout: 15000 });
  await element.click();
};

/** The page sits where the interface left room for it. */
const pageFits = async () => {
  const [pane] = await visiblePanes();
  const [room] = await placeholderRects();
  return pane && room && Math.abs(pane.y - room.y) <= 2 && Math.abs(pane.h - room.h) <= 2 ? pane : null;
};

let site;

describe('KUZGUN desktop — updates', function () {
  before(async () => {
    site = await startSite();
  });
  after(() => site.close());

  it('announces a new version above the page and can be put off', async () => {
    await press('[aria-label="Yeni sekme"]');
    await typeAddress(new URL('/makale', site.url).href);
    const before = await until('the page', pageFits, { timeout: 30000 });

    await invoke('e2e_update', { version: '9.9.0', notes: '## Yenilikler\n- Deneme maddesi' });
    const card = await $('[data-testid="update-card"]');
    await card.waitForDisplayed({ timeout: 10000 });
    const words = await card.getText();
    assert.match(words, /Yeni Güncelleme Hazır \(v9\.9\.0\)/);
    assert.match(words, /Yenilikler · Deneme maddesi/);
    // The test copy is portable: it never installs by itself.
    assert.match(words, /İndirme sayfasını aç/);
    const bottom = await session.browser.execute(() => document.querySelector('[data-testid="update-card"]').getBoundingClientRect().bottom);
    const k = await dpr();
    await until('the page moved below the card', async () => {
      const pane = await pageFits();
      return pane && pane.y >= bottom * k - 2 && pane.y > before.y;
    });
    await shot('guncelleme-karti');

    await press('//button[normalize-space(.)="Sonra Hatırlat"]');
    await card.waitForExist({ reverse: true, timeout: 5000 });
    await until('the page has its room back', async () => (await pageFits())?.y === before.y);
    const pill = await $('[data-testid="status-pill"]');
    assert.match(await pill.getAttribute('title'), /Yeni Güncelleme Hazır \(v9\.9\.0\)/);
  });

  it('chooses the beta channel, which still finds stable releases, and offers no way back yet', async () => {
    await press('[aria-label="Yeni sekme"]');
    await typeAddress('kuzgun://settings');
    await $('[data-testid="settings"]').waitForDisplayed({ timeout: 15000 });
    assert.ok(!existsSync(BETA));
    await press('//label[normalize-space(.)="Beta"]');
    await until('the choice is on disk', async () => existsSync(BETA));
    // No beta file is published yet, so this answers only through the stable one (needs internet).
    assert.equal(await invoke('app_update_check'), null);
    assert.equal(await invoke('app_previous_version'), null);
    await press('//label[normalize-space(.)="Stable"]');
    await until('stable again', async () => !existsSync(BETA));
  });
});
