// Work spaces, the ghost window, frozen background pages and the memory hint on
// the real app. Runs after the other suites: the vault exists and is unlocked.
import assert from 'node:assert/strict';
import { invoke, paneKey, paneRead, panes, session, shot, sleep, tabNames, typeAddress, until, views, visiblePanes } from './helpers.mjs';
import { startSite } from './server.mjs';

const $ = (sel) => session.browser.$(sel);
const click = async (selector) => {
  const el = await $(selector);
  await el.waitForClickable({ timeout: 10000 });
  await el.click();
};
const palette = async (command) => {
  await click('[aria-label="Komut paleti"]');
  const input = await $('[role="combobox"][aria-controls="palette-list"]');
  await input.waitForDisplayed({ timeout: 5000 });
  await input.setValue(command);
  await session.browser.keys('Enter');
};

let site;
const onPage = (url) =>
  until(`${url} loaded`, async () => (await visiblePanes()).find((v) => v.url === url && v.title), { timeout: 30000, interval: 300 });
const openTab = async (url) => {
  await click('[aria-label="Yeni sekme"]');
  await typeAddress(url);
  return onPage(url);
};
const id = (page) => page.label.replace(/^pane-/, '');
const urls = async () => (await panes()).map((v) => v.url);

before(async () => {
  site = await startSite();
});
after(async () => {
  await site?.close();
});

describe('KUZGUN desktop — work spaces and background pages', function () {
  let daily;

  it('tells how much memory a page uses and freezes one that is out of sight', async () => {
    daily = await openTab(`${site.url}second`);
    const bytes = await invoke('pane_memory', { id: id(daily) });
    assert.ok(bytes > 1024 * 1024, `memory ${bytes}`);
    // Asked on every hover: repeating it must never take the app down.
    for (let i = 0; i < 20; i++) await invoke('pane_memory', { id: id(daily) });
    assert.equal(await invoke('pane_suspend', { id: id(daily) }), false, 'the page on screen is never frozen');

    await openTab(`${site.url}fiyat`);
    await until('the hidden page freezes', () => invoke('pane_suspend', { id: id(daily) }), { timeout: 15000, interval: 500 });
    await click(`[data-tab="${id(daily)}"]`);
    await onPage(`${site.url}second`);
    assert.equal(await paneRead(daily.label, 'document.body.innerText.trim()'), 'ikinci', 'it wakes when shown');
  });

  it('shows a picture grid while Ctrl+Tab is held in a page', async () => {
    const page = await openTab(`${site.url}makale`);
    // The picture of a tab is taken once it has settled.
    await sleep(2500);
    await paneKey(page.label, 'Tab', 9, { ctrl: true });
    const grid = await $('[role="listbox"][aria-label="Açık sekmeler"]');
    await grid.waitForDisplayed({ timeout: 8000 });
    await until('pages hidden behind the grid', async () => (await visiblePanes()).length === 0);
    assert.equal(await session.browser.execute(() => document.querySelectorAll('[role="option"]').length), (await tabNames()).length);
    const sources = await session.browser.execute(() => [...document.querySelectorAll('[role="option"] img')].map((i) => i.src));
    assert.ok(sources.length >= 1, 'at least the page just left is pictured');
    assert.ok(sources.every((s) => s.startsWith('data:image/jpeg;base64,')));
    await shot('ctrl-tab');
    await click('[role="option"][aria-label="İkinci Sayfa"] button');
    await onPage(`${site.url}second`);
    await grid.waitForExist({ reverse: true, timeout: 5000 });
  });

  it('silences, hides distracting tabs and warms pages in an ambient mode', async () => {
    const reading = await openTab(`${site.url}makale`);
    await click('[aria-label="Yeni sekme"]');
    await typeAddress('https://www.youtube.com/');
    await until('the video tab is named', async () => (await tabNames()).some((n) => /youtube/i.test(n)), { timeout: 30000 });
    const count = (await tabNames()).length;
    await palette('Ortam modu: Kütüphane');
    await until('the video tab leaves the strip', async () => (await tabNames()).length === count - 1);
    await onPage(`${site.url}makale`);
    assert.match(await (await $('[aria-label="Ortam: Kütüphane"]')).getText(), /1 gizli/);
    const warm = () => paneRead(reading.label, "document.querySelector('[data-kz-warm]')?.style.opacity || ''");
    await until('warm light', async () => (await warm()) === '0.12');
    await until('engine muted', () => invoke('e2e_pane_muted', { id: id(reading) }));
    await shot('ortam-kutuphane');

    await palette('Ortam modu: Ev');
    await until('every tab again', async () => (await tabNames()).length === count);
    await until('light gone', async () => (await warm()) === '');
    await until('engine unmuted', async () => !(await invoke('e2e_pane_muted', { id: id(reading) })));
  });

  it('recognises a copied parcel number on the start page once asked to', async () => {
    const settings = (await invoke('vault_snapshot')).data.settings;
    await invoke('clipboard_write', { text: 'Aras Kargo takip no: 1234567890123' });
    await click('[aria-label="Yeni sekme"]');
    assert.equal(await $('[aria-label="Kargo takibi"]').then((el) => el.isExisting()), false, 'off by default');
    assert.equal(settings.parcel_card, false);
    await palette('Ayarlar');
    await click('//div[normalize-space()="Kargo numarasını tanı"]/../following-sibling::button');
    await click('[aria-label="Paneli kapat"]');
    const card = await $('[aria-label="Kargo takibi"]');
    await card.waitForDisplayed({ timeout: 8000 });
    assert.match(await card.getText(), /1234567890123[\s\S]*Aras Kargo sayfasını aç/);
    await shot('kargo-karti');
  });

  it('shrinks to a corner strip and returns to the same size', async () => {
    const shell = async () => (await views()).find((v) => v.label === 'main');
    const before = await shell();
    await click('[aria-label="Mini mod"]');
    await until('a small window', async () => (await shell()).h < 200 && (await shell()).w < 800);
    await until('pages hidden', async () => (await visiblePanes()).length === 0);
    await shot('mini-mod');
    await click('[aria-label="Tam pencereye dön"]');
    await until('the same size again', async () => {
      const now = await shell();
      return now.w === before.w && now.h === before.h;
    });
  });

  it('gives each work space its own tabs and unloads the ones left behind', async () => {
    await click(`[data-tab="${id(daily)}"]`);
    await onPage(`${site.url}second`);
    // Empty start tabs are not kept when a space is left.
    const before = (await tabNames()).filter((n) => !n.startsWith('Yeni Sekme'));
    await palette('Çalışma alanına geç: İş / Geliştirme');
    await until('a fresh space', async () => (await tabNames()).join('|') === 'Yeni Sekme');
    await until('the other pages closed', async () => !(await urls()).includes(`${site.url}second`));
    await typeAddress(`${site.url}makale`);
    await onPage(`${site.url}makale`);
    assert.match(await (await $('[aria-label="Çalışma alanı: İş / Geliştirme"]')).getText(), /İş/);
    await shot('alan-is');

    await click('[aria-label="Çalışma alanı: İş / Geliştirme"]');
    await click('//div[@role="menu"]//button[.//span[normalize-space()="Günlük"]]');
    await until('the same tabs again', async () => (await tabNames()).length === before.length);
    await onPage(`${site.url}second`);
    assert.ok(!(await urls()).includes(`${site.url}makale`));
  });

  it('forgets everything opened in the ghost window', async () => {
    await click('[aria-label="KUZGUN başlatıcı"]');
    await click('//div[@role="menu"]//button[.//span[normalize-space()="Gizli Hayalet Pencere"]]');
    await typeAddress(`${site.url}fiyat`);
    await onPage(`${site.url}fiyat`);
    assert.ok((await tabNames()).every((n) => n.includes('gizli')), (await tabNames()).join('|'));
    const history = (await invoke('vault_snapshot')).data.history.map((h) => h.url);
    await palette('Çalışma alanına geç: Günlük');
    await onPage(`${site.url}second`);
    assert.ok(!(await urls()).includes(`${site.url}fiyat`) || history.includes(`${site.url}fiyat`));
    await palette('Çalışma alanına geç: Gizli Hayalet Pencere');
    await until('an empty ghost window', async () => (await tabNames()).length === 1 && (await visiblePanes()).length === 0);
    await palette('Çalışma alanına geç: Günlük');
    await onPage(`${site.url}second`);
  });
});
