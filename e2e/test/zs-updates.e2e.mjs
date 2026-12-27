// The update card and the channel in the real window. The announcement is spoken by the test build (zz-updates has a
// signed server of its own); the beta channel is asked for real.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { toggleSetting, dpr, invoke, placeholderRects, session, shot, typeAddress, until, visiblePanes } from './helpers.mjs';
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
    await press('[aria-label="Yeni sekme"]:not([role="tab"])');
    await typeAddress(new URL('/makale', site.url).href);
    const before = await until('the page', pageFits, { timeout: 30000 });

    await invoke('e2e_update', { version: '9.9.0', notes: '## Yenilikler\n- Deneme maddesi' });
    const card = await $('[data-testid="update-card"]');
    await card.waitForDisplayed({ timeout: 10000 });
    const words = await card.getText();
    assert.match(words, /Güncelleme hazır\./);
    assert.match(words, /Deneme maddesi/);
    assert.doesNotMatch(words, /9\.9\.0/);
    // The test copy is portable: it never installs by itself.
    assert.match(words, /İndirme sayfasını aç/);
    const bottom = await session.browser.execute(() => document.querySelector('[data-testid="update-card"]').getBoundingClientRect().bottom);
    const k = await dpr();
    await until('the page moved below the card', async () => {
      const pane = await pageFits();
      return pane && pane.y >= bottom * k - 2 && pane.y > before.y;
    });
    await shot('guncelleme-karti');

    await press('//button[normalize-space(.)="Daha sonra"]');
    await card.waitForExist({ reverse: true, timeout: 5000 });
    await until('the page has its room back', async () => (await pageFits())?.y === before.y);
    assert.notEqual(await $('[aria-label="Diğer araçlar"]').getAttribute('data-news'), null, 'the menu keeps a mark');
  });

  it('switches from Stable to Beta and back and blocks portable installation', async () => {
    await press('[aria-label="Yeni sekme"]:not([role="tab"])');
    await typeAddress('kuzgun://settings');
    await $('[data-testid="settings"]').waitForDisplayed({ timeout: 15000 });
    assert.ok(!existsSync(BETA));
    await toggleSetting('Beta sürümleri');
    await until('the choice is on disk', async () => existsSync(BETA));
    assert.equal(await invoke('app_previous_version'), null);
    await assert.rejects(invoke('update_install', { version: '9.9.0' }), /portable copy/);
    await assert.rejects(invoke('update_download'), /portable copy/);
    await toggleSetting('Beta sürümleri');
    await until('stable again', async () => !existsSync(BETA));
  });

  it('checks the live signed Beta channel on GitHub', async () => {
    await toggleSetting('Beta sürümleri');
    await until('Beta before the live check', async () => existsSync(BETA));
    try {
      const answer = await invoke('update_check');
      // A newer release can be published independently of this test build; a portable copy never fetches it.
      assert.ok(['current', 'found'].includes(answer.stage), JSON.stringify(answer));
      if (answer.stage === 'found') assert.match(answer.version, /^\d+\.\d+\.\d+/);
    } finally {
      await toggleSetting('Beta sürümleri');
      await until('Stable after the live check', async () => !existsSync(BETA));
    }
  });
});
