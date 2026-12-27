// Picture cards, the quick dock, the tab sweeper and the weekly count on the real
// app. Runs after the other suites: the vault exists and is unlocked.
import assert from 'node:assert/strict';
import { unlock } from './hooks.mjs';
import { invoke, session, shot, sleep, tabNames, text, tool, typeAddress, until, visiblePanes, typeInPalette } from './helpers.mjs';
import { startSite } from './server.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const $ = (sel) => session.browser.$(sel);
const click = async (selector) => {
  const el = await $(selector);
  await el.waitForClickable({ timeout: 10000 });
  await el.click();
};
const closePanel = async () => {
  await click('[aria-label="Paneli kapat"]');
  await $('aside[role="dialog"]').waitForExist({ reverse: true, timeout: 5000 });
};
const palette = async (command) => {
  await click('[aria-label="Komut paleti"]');
  await typeInPalette(command);
};

let site;
const onPage = (url, title) =>
  until(`${url} loaded`, async () => (await visiblePanes()).find((v) => v.url === url && v.title === title), {
    timeout: 30000,
    interval: 300,
  });
const openTab = async (url, title) => {
  await click('[aria-label="Yeni sekme"]:not([role="tab"])');
  await typeAddress(url);
  return onPage(url, title);
};
const snapshot = async () => (await invoke('vault_snapshot')).data;

before(async () => {
  site = await startSite();
});
after(async () => {
  await site?.close();
});

describe('KUZGUN desktop — cards, dock, sweeper and weekly count', function () {
  it('makes a picture card with a note out of a bookmark', async () => {
    const url = `${site.url}second`;
    await openTab(url, 'İkinci Sayfa');
    await invoke('vault_add_bookmark', { title: 'Kart denemesi', url, folder: 'Koleksiyon' });
    // Added behind the interface's back: lock and open again so it reads the vault.
    await click('[aria-label="Kasayı kilitle"]');
    await unlock(PASSWORD);
    await openTab(url, 'İkinci Sayfa');

    await palette('Yer imlerini aç');
    await click('[aria-label="Kart görünümü"]');
    await click('[aria-label="Kart denemesi yer imini düzenle"]');
    await (await $('//form[@aria-label="Yer imini düzenle"]//textarea')).setValue('sonra okunacak');
    await click('button=Sayfanın görüntüsünü kullan');
    await $('img[alt="Seçilen kapak"]').waitForExist({ timeout: 15000 });
    await click('button=Kaydet');
    await until('saved', async () => (await snapshot()).bookmarks.some((b) => b.note === 'sonra okunacak'));
    const saved = (await snapshot()).bookmarks.find((b) => b.url === url);
    assert.match(saved.cover, /^data:image\/jpeg;base64,/);
    assert.ok(saved.cover.length < 60000);
    await shot('kartlar');
    await closePanel();
  });

  it('opens a pinned web app beside the page', async () => {
    const app = `${site.url}fiyat`;
    await openTab(app, 'Mağaza Sayfası');
    await palette('Bu sayfayı Hızlı Dok’a ekle');
    await until('pinned', async () => (await snapshot()).dock.length === 1);
    await openTab(`${site.url}second`, 'İkinci Sayfa');
    await click('[aria-label="Mağaza Sayfası uygulamasını aç"]');
    const [left, right] = await until(
      'app beside the page',
      async () => {
        const shown = (await visiblePanes()).sort((a, b) => a.x - b.x);
        return shown.length === 2 && shown[0].url === app ? shown : null;
      },
      { timeout: 30000 },
    );
    assert.ok(left.label.startsWith('pane-dock-'), left.label);
    assert.ok(left.x + left.w <= right.x + 3, 'the two pages do not overlap');
    await shot('dok');
    await click('[aria-label="Yan bölmeyi kapat"]');
    await until('only the page again', async () => (await visiblePanes()).length === 1);
    await invoke('dock_remove', { url: app });
  });

  it('sweeps the tabs of one site and keeps the rest', async () => {
    const elsewhere = `${site.url.replace('127.0.0.1', 'localhost')}second`;
    await openTab(elsewhere, 'İkinci Sayfa');
    await openTab(`${site.url}fiyat`, 'Mağaza Sayfası');
    const before = (await tabNames()).length;
    await palette('Sekme süpürgesi');
    await $('//div[@role="dialog"][@aria-modal="true"]').waitForExist({ timeout: 5000 });
    await shot('supurge');
    await click('//div[@role="dialog"]//button[contains(normalize-space(), "sekmeyi kapat")]');
    await until('swept', async () => (await tabNames()).length < before);
    const left = await tabNames();
    assert.ok(left.some((n) => n.includes('Mağaza Sayfası')), left.join('|'));
    assert.ok(left.some((n) => n.includes('İkinci Sayfa')), 'the tab on another host stays');
    assert.ok((await visiblePanes()).some((v) => v.url === `${site.url}fiyat`));
  });

  it('keeps this week’s blocked count in the vault', async () => {
    await openTab(`${site.url}`, 'Kuzgun Test Sayfası');
    await until('something blocked', async () => (await invoke('privacy_summary')).week > 0, { timeout: 20000 });
    await sleep(1500);
    const before = (await invoke('privacy_summary')).week;
    await click('[aria-label="Kasayı kilitle"]');
    await unlock(PASSWORD);
    // Written once: neither lost nor counted twice.
    assert.equal((await invoke('privacy_summary')).week, before);
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    // A new vault begins with a quiet page: the card is there for those who ask for it.
    await click('//button[@aria-label="Sayfayı düzenle"]');
    await click('//div[@role="dialog"][@aria-label="Sayfayı düzenle"]//*[@role="switch"][@aria-label="Bugün korunanlar" or ancestor::label[contains(., "Bugün korunanlar")] or ../*[normalize-space()="Bugün korunanlar"]]');
    await click('//div[@role="dialog"][@aria-label="Sayfayı düzenle"]//button[@aria-label="Kapat"]');
    await until('weekly card', async () => /Bugün korunan gizlilik[\s\S]*tahmini/.test(await text('[data-testid="start-page"]')), { timeout: 15000 });
    await shot('hafta');
  });
});
