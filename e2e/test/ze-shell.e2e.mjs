// Work spaces, the ghost window, frozen background pages and the memory hint on
// the real app. Runs after the other suites: the vault exists and is unlocked.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { APP, PICK_DIR } from './hooks.mjs';
import { findSetting, MORE_GROUPS, cdp, text, invoke, paneKey, paneRead, panes, session, shot, sleep, tabNames, typeAddress, until, views, visiblePanes, closeSettings, pickInPopup, popupRead, beforeMenu, typeInPalette, RUN } from './helpers.mjs';
import { startSite } from './server.mjs';

const $ = (sel) => session.browser.$(sel);
const click = async (selector) => {
  const el = await $(selector);
  await el.waitForClickable({ timeout: 10000 });
  await el.click();
};
const palette = async (command) => {
  await click('[aria-label="Komut paleti"]');
  await typeInPalette(command);
};

/** A Chromium session file with these open tabs. */
function snss(tabs) {
  const int = (n) => {
    const b = Buffer.alloc(4);
    b.writeInt32LE(n);
    return b;
  };
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  const records = tabs.map(([id, url, title]) => {
    const body = Buffer.concat([int(id), int(0), int(Buffer.byteLength(url)), pad(Buffer.from(url)), int(title.length), pad(Buffer.from(title, 'utf16le'))]);
    const payload = Buffer.concat([int(body.length), body]);
    const size = Buffer.alloc(2);
    size.writeUInt16LE(payload.length + 1);
    return Buffer.concat([size, Buffer.from([6]), payload]);
  });
  return Buffer.concat([Buffer.from('SNSS'), int(3), ...records]);
}

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
let site;
const onPage = (url) =>
  until(`${url} loaded`, async () => (await visiblePanes()).find((v) => v.url === url && v.title), { timeout: 30000, interval: 300 });
const openTab = async (url) => {
  await click('[aria-label="Yeni sekme"]:not([role="tab"])');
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

  it('keeps every entry of a long menu reachable in the smallest window', async () => {
    // A small window (the smallest is 640×480). The menu lives in a window of its own,
    // which is never taller than the screen's work area: what does not fit scrolls.
    await cdp('Emulation.setDeviceMetricsOverride', { width: 900, height: 600, deviceScaleFactor: 1, mobile: false });
    try {
      await beforeMenu();
      await click('[aria-label="Diğer araçlar"]');
      await until('the menu in the popup', async () => {
        try {
          return await popupRead("!!document.querySelector('[role=\"menu\"] button')");
        } catch {
          return false;
        }
      });
      const unreachable = () => popupRead(`[...document.querySelectorAll('[role="menu"] button')]
        .filter((button) => {
          button.scrollIntoView({ block: 'nearest' });
          const r = button.getBoundingClientRect();
          return !button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        })
        .map((button) => button.textContent)`);
      assert.deepEqual(await unreachable(), []);
      // The groups open lists of their own inside the same window.
      const entry = (name) => `[...document.querySelectorAll('[role="menu"] button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(name)}))`;
      for (const [group, entries] of Object.entries(MORE_GROUPS)) {
        await popupRead(`${entry(group)}.click()`);
        await until(`${group} is open`, () => popupRead(`!!${entry(entries[0])}`));
        assert.deepEqual(await unreachable(), [], group);
        await popupRead("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))");
        await until('back at the first list', () => popupRead(`!!${entry(group)} && !${entry(entries[0])}`));
      }
    } finally {
      await invoke('popup_close').catch(() => {});
      await cdp('Emulation.clearDeviceMetricsOverride');
    }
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
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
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
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    assert.equal(await $('[aria-label="Kargo takibi"]').then((el) => el.isExisting()), false, 'off by default');
    assert.equal(settings.parcel_card, false);
    await palette('Ayarlar');
    await (await findSetting('//div[normalize-space()="Kargo numarasını tanı"]/../following-sibling::button')).click();
    // Settings took over the blank tab, so closing it needs a new one for the start page.
    await closeSettings();
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    const card = await $('[aria-label="Kargo takibi"]');
    await card.waitForDisplayed({ timeout: 8000 });
    assert.match(await card.getText(), /1234567890123[\s\S]*Aras Kargo sayfasını aç/);
    await shot('kargo-karti');
  });

  it('offers a link copied elsewhere, without a page covering the offer', async () => {
    // Off in a new vault: the clipboard is not looked at unasked.
    assert.equal((await invoke('vault_snapshot')).data.settings.clipboard_links, false);
    await palette('Ayarlar');
    await (await findSetting('//div[normalize-space()="Kopyalanan bağlantıyı öner"]/../following-sibling::button')).click();
    await until('it is kept', async () => (await invoke('vault_snapshot')).data.settings.clipboard_links);
    await closeSettings();
    const page = await openTab(`${site.url}second`);
    const top = page.y;
    const copied = `${site.url}light`;
    await invoke('clipboard_write', { text: copied });
    // Coming back to the window, as after copying in another program.
    await invoke('e2e_tray', { id: 'show' });
    await session.browser.execute(() => window.dispatchEvent(new Event('focus')));
    const offer = '[aria-label="Kopyalanan bağlantı"]';
    await (await $(offer)).waitForDisplayed({ timeout: 8000 });
    await until('the page made room', async () => (await visiblePanes()).some((v) => v.url.endsWith('/second') && v.y > top));
    await shot('pano-kapsulu');
    await click('button=Kopyalanan bağlantıyı aç');
    await onPage(copied);
    await until('the offer is gone and the page is back up', async () => !(await (await $(offer)).isExisting()) && (await visiblePanes()).some((v) => v.url === copied && v.y === top));
    await invoke('clipboard_write', { text: 'kuzgun' });
  });

  it('opens a file the system hands over, and that local page gets nothing extra', async () => {
    const secret = join(PICK_DIR, 'komsu.html');
    writeFileSync(secret, '<title>Komşu</title>gizli');
    const file = join(PICK_DIR, 'yerel sayfa.html');
    writeFileSync(file, '<!doctype html><meta charset="utf-8"><title>Yerel Sayfa</title>yerel');
    // What a double click does: a second KUZGUN that passes the path on and leaves.
    execFileSync(APP, [file], { env: { ...process.env, KUZGUN_PORTABLE: '1' }, timeout: 20000 });
    const url = pathToFileURL(file).href;
    const page = await onPage(url);
    assert.equal(page.title, 'Yerel Sayfa');
    await paneRead(
      page.label,
      `(window.__got = {},
        window.__TAURI_INTERNALS__.invoke('vault_snapshot').then(() => (window.__got.ipc = 'ALLOWED'), () => (window.__got.ipc = 'refused')),
        fetch('${pathToFileURL(secret).href}').then(() => (window.__got.file = 'READ'), () => (window.__got.file = 'refused')), true)`,
    );
    const got = await until('answered', async () => {
      const now = await paneRead(page.label, 'window.__got');
      return now?.file && now;
    });
    assert.equal(got.file, 'refused');
    // The call is dropped at the door (a file: page is no valid sender), so it may never be answered:
    // what counts is that it is never carried out.
    await sleep(2000);
    assert.ok([undefined, 'refused'].includes((await paneRead(page.label, 'window.__got')).ipc));
    // A neighbouring file was not handed over: the page cannot go there.
    await paneRead(page.label, `(location.href = '${pathToFileURL(secret).href}', true)`);
    await until('told why', async () => /Yalnız sizin açtığınız dosya gösterilir/.test(await text('[aria-live="polite"]')), { timeout: 8000 });
    assert.ok((await visiblePanes()).some((v) => v.url === url), 'the page stays');
    await shot('yerel-dosya');
  });

  it('shows a handed PDF in the engine viewer and offers a handed package for import', async () => {
    // A one-page document without a cross-reference table: viewers rebuild it.
    const pdf = join(PICK_DIR, 'belge.pdf');
    writeFileSync(pdf, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
    const hand = (file) => execFileSync(APP, [file], { env: { ...process.env, KUZGUN_PORTABLE: '1' }, timeout: 20000 });
    const before = (await invoke('downloads_list')).length;
    hand(pdf);
    const url = pathToFileURL(pdf).href;
    const page = await onPage(url);
    await sleep(2000);
    assert.ok((await visiblePanes()).some((v) => v.url === url), 'the document stays on screen');
    assert.equal((await invoke('downloads_list')).length, before, 'it is shown, not downloaded');
    assert.equal(await paneRead(page.label, 'document.contentType'), 'application/pdf');
    await shot('yerel-pdf');

    const pack = join(PICK_DIR, 'yedek.kuzgun-vault');
    writeFileSync(pack, 'not a real package');
    hand(pack);
    await until('the import panel names the file', async () => (await text('aside[role="dialog"]')).includes('yedek.kuzgun-vault'), { timeout: 10000 });
    await $('[aria-label="Paneli kapat"]').click();
  });

  it('shrinks to a corner strip and returns to the same size', async () => {
    const shell = async () => (await views()).find((v) => v.label === 'main');
    const before = await shell();
    await click('[aria-label="Mini mod (tüm tarayıcı)"]');
    await until('a small window', async () => (await shell()).h < 200 && (await shell()).w < 800);
    await until('pages hidden', async () => (await visiblePanes()).length === 0);
    await shot('mini-mod');
    await click('[aria-label="Tam pencereye dön"]');
    await until('the same size again', async () => {
      const now = await shell();
      return now.w === before.w && now.h === before.h;
    });
  });

  it('moves open tabs, Firefox bookmarks and a password export from other browsers', async () => {
    const base = join(RUN, 'import-root');
    const sessions = join(base, 'Google', 'Chrome', 'User Data', 'Default', 'Sessions');
    mkdirSync(sessions, { recursive: true });
    writeFileSync(join(sessions, 'Session_1'), snss([[1, 'https://tasinan.example/', 'Taşınan Sekme']]));
    const profile = join(base, 'Roaming', 'Mozilla', 'Firefox', 'Profiles', 'e2e.default');
    mkdirSync(profile, { recursive: true });
    const db = new DatabaseSync(join(profile, 'places.sqlite'));
    db.exec(`CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT);
      CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, dateAdded INTEGER, guid TEXT);
      INSERT INTO moz_places VALUES (1, 'https://firefox-imi.example/');
      INSERT INTO moz_bookmarks VALUES (2, 2, NULL, 1, 0, 'toolbar', 0, 'toolbar_____'), (3, 1, 1, 2, 0, 'Firefox İmi', 0, 'a');`);
    db.close();
    mkdirSync(PICK_DIR, { recursive: true });
    const csv = join(PICK_DIR, 'parolalar.csv');
    writeFileSync(csv, 'name,url,username,password\nTaşınan,https://tasinan.example/giris,ada,tasinan-parola-1\n');
    writeFileSync(join(PICK_DIR, 'pick.txt'), csv);

    await palette('Başka tarayıcıdan geçiş');
    const dialog = '[role="dialog"][aria-modal="true"]';
    await until('both browsers listed', async () => /Chrome[\s\S]*Firefox/.test(await text(dialog)));
    await click('//button[normalize-space()="Parola dosyası seç"]');
    await until('logins added', async () => /1 parola eklendi/.test(await text(dialog)));
    await shot('gecis');
    await click('//button[normalize-space()="CSV dosyasını sil"]');
    await until('the export is gone', () => !existsSync(csv));
    // The same bookmarks from a file: the page known by then is told apart, and the import can be taken back.
    const file = join(PICK_DIR, 'yer-imleri.html');
    writeFileSync(file, '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>Okuma</H3><DL><p><DT><A HREF="https://dosyadan.example/?a=1&amp;b=2">Dosyadan</A></DL><p></DL>');
    writeFileSync(join(PICK_DIR, 'pick.txt'), file);
    await click('//button[normalize-space()="HTML dosyası seç"]');
    await until('the preview of the file', async () => /1 yeni yer imi[\s\S]*Okuma/.test(await text(dialog)));
    await shot('gecis-dosya');
    await click('//button[normalize-space()="1 yer imini ekle"]');
    const saved = async (url) => (await invoke('vault_snapshot')).data.bookmarks.some((b) => b.url === url);
    await until('the bookmark of the file', () => saved('https://dosyadan.example/?a=1&b=2'));
    await click('//button[normalize-space()="Geri al"]');
    await until('the import taken back', async () => !(await saved('https://dosyadan.example/?a=1&b=2')));

    await palette('Başka tarayıcıdan geçiş');
    for (const name of ['Chrome', 'Firefox']) await click(`//label[normalize-space()="${name}"]`);
    await click('//button[normalize-space()="Oku"]');
    await until('what was read', async () => /Açık 1 sekmeyi de uyuyan sekme olarak ekle/.test(await text(dialog)));
    await click('//label[contains(., "uyuyan sekme olarak ekle")]');
    await click('//button[contains(., "yer imini ekle")]');
    await until('the tab arrives asleep', async () => (await tabNames()).some((n) => /Taşınan Sekme/.test(n)));
    const data = (await invoke('vault_snapshot')).data;
    assert.ok(data.bookmarks.some((b) => b.url === 'https://firefox-imi.example/'));
    assert.ok(!(await urls()).includes('https://tasinan.example/'), 'not loaded until chosen');
    assert.ok(!JSON.stringify(data).includes('tasinan-parola-1'), 'passwords never reach the interface');
  });

  it('keeps a news reader, pinned sites and a quick note on the new tab page', async () => {
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    const page = '[data-testid="start-page"]';
    await $(page).waitForDisplayed({ timeout: 5000 });
    // Both are off until the user puts them on the page.
    await click('//button[@aria-label="Sayfayı düzenle"]');
    for (const name of ['Hızlı not', 'Haber akışı']) await click(`//*[@role="dialog"]//div[normalize-space(text())="${name}"]/../../button[@role="switch"]`);
    await click('[role="dialog"] [aria-label="Kapat"]');
    await click('//summary[contains(., "Akışları düzenle")]');
    await $('[aria-label="Haber akışı adresi (RSS)"]').setValue(`${site.url}akis.xml`);
    await session.browser.keys('Enter');
    await click('//button[normalize-space()="Haberleri getir"]');
    await until('the headline is listed', async () => /İkinci haber/.test(await text(page)));

    await $('[aria-label="Hızlı not"]').setValue('Ana sayfadan not');
    await click('//button[normalize-space()="Notu kaydet"]');
    await until('saved', async () => /Not şifreli kasaya kaydedildi/.test(await text(page)));
    assert.ok((await invoke('notes_list')).some((n) => n.title === 'Ana sayfadan not'));

    await invoke('pins_set', { pins: [{ url: `${site.url}fiyat`, title: 'Mağaza' }, { url: `${site.url}makale`, title: 'Yazı' }] });
    assert.deepEqual((await invoke('vault_snapshot')).data.pins.map((p) => p.title), ['Mağaza', 'Yazı']);
    await shot('ana-sayfa');
    await click('//button[contains(., "İkinci haber")]');
    await onPage(`${site.url}second`);
    await invoke('feed_remove', { url: `${site.url}akis.xml` });
    await invoke('pins_set', { pins: [] });
  });

  it('holds back an unencrypted page on a network without a password', async () => {
    await invoke('e2e_network', { open: true });
    await until('the status bar says so', async () => /Açık ağ/.test(await text('footer')));
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    // Cancelled before anything is looked up, so the host need not exist.
    await typeAddress('http://parolasiz.example.test/giris');
    const warning = '[data-testid="insecure-page"]';
    await $(warning).waitForDisplayed({ timeout: 10000 });
    await shot('parolasiz-ag');
    await invoke('e2e_network', { open: false });
    await until('the chip leaves', async () => !/Açık ağ/.test(await text('footer')));
  });

  it('puts two product pages side by side', async () => {
    const first = await openTab(`${site.url}urun-a`);
    await openTab(`${site.url}urun-b`);
    const products = await invoke('compare_pages', { ids: [id(first), 'yok'] });
    assert.deepEqual([products[0].title, products[0].price, products[0].features], ['Kulaklık A', '1299.90', [['Pil', '30 saat']]]);
    assert.equal(products[1], null);

    await palette('Karşılaştırma tahtası');
    const dialog = '[role="dialog"][aria-modal="true"]';
    await $(dialog).waitForDisplayed({ timeout: 5000 });
    // Leave only the two product pages ticked.
    await session.browser.execute(() => {
      for (const label of document.querySelectorAll('[role="dialog"] fieldset label')) {
        const box = label.querySelector('input');
        if (box.checked && !/Kulaklık/.test(label.textContent)) box.click();
      }
      for (const label of document.querySelectorAll('[role="dialog"] fieldset label')) {
        const box = label.querySelector('input');
        if (!box.checked && /Kulaklık/.test(label.textContent)) box.click();
      }
    });
    await click('//button[normalize-space()="Karşılaştır"]');
    await until('the table', async () => /999\.00 TRY\s*En ucuz/.test(await text(dialog)));
    await shot('karsilastirma');
    await click('[role="dialog"][aria-modal="true"] [aria-label="Kapat"]');
  });

  it('hands a file to a phone exactly once', async () => {
    await palette('Telefona dosya veya metin gönder');
    const dialog = '[role="dialog"][aria-modal="true"]';
    await $(dialog).waitForDisplayed({ timeout: 5000 });
    // A real drop on the window: the bytes travel to the shell.
    await session.browser.execute(() => {
      const data = new DataTransfer();
      data.items.add(new File(['telefona merhaba'], 'Şiir.txt'));
      document.querySelector('[data-testid="phone-drop"]').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    });
    await $(`${dialog} svg[aria-label="Telefonla okutulacak QR kod"]`).waitForDisplayed({ timeout: 10000 });
    const address = /http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{24}/.exec(await text(dialog))[0];
    await shot('telefon');
    const reply = await fetch(address);
    assert.equal(await reply.text(), 'telefona merhaba');
    assert.match(reply.headers.get('content-disposition'), /%C5%9Eiir\.txt/);
    await until('reported', async () => /Telefon indirdi/.test(await text(dialog)));
    await assert.rejects(fetch(address), 'the door is shut');
    await click('[role="dialog"][aria-modal="true"] [aria-label="Kapat"]');
  });

  it('speaks the chosen language, in the window and inside new pages, and remembers it', async () => {
    const choose = async (code) => {
      // Settings comes back to the part it was left in.
      const select = await findSetting('[data-testid="language"]');
      await select.waitForDisplayed({ timeout: 5000 });
      await select.selectByAttribute('value', code);
    };
    const { data_dir } = await invoke('app_info');
    await palette('Ayarlar');
    await choose('de');
    await until('German interface', async () => (await text('[data-testid="settings"]')).includes('Hell oder dunkel'));
    assert.equal(readFileSync(join(data_dir, 'language.txt'), 'utf8'), 'de');
    assert.equal((await invoke('app_info')).lang, 'de');
    await shot('dil-de');
    await closeSettings();

    await click('[aria-label="Neuer Tab"]');
    const address = `${site.url}search?q=kuzgun&udm=14`;
    await typeAddress(address);
    const page = await onPage(address);
    await until('a German search page', () =>
      paneRead(page.label, `(document.getElementById('kuzgun-search')?.shadowRoot.textContent ?? '').includes('lokal auf Ihrem Gerät')`),
    );
    await shot('dil-de-sayfa');
    await session.browser.keys(['Control', 'w']);

    await click('[aria-label="Befehlspalette"]');
    await typeInPalette('Einstellungen');
    await choose('tr');
    await until('Turkish again', async () => (await text('[data-testid="settings"]')).includes('Açık ya da koyu'));
    assert.equal(readFileSync(join(data_dir, 'language.txt'), 'utf8'), 'tr');
    await closeSettings();
  });

  it('gives each work space its own tabs and unloads the ones left behind', async () => {
    await click(`[data-tab="${id(daily)}"]`);
    await onPage(`${site.url}second`);
    // Empty start tabs are not kept when a space is left.
    const before = (await tabNames()).filter((n) => !n.startsWith('Yeni sekme'));
    await palette('Çalışma alanına geç: İş');
    await until('a fresh space', async () => (await tabNames()).join('|') === 'Yeni sekme');
    await until('the other pages closed', async () => !(await urls()).includes(`${site.url}second`));
    await typeAddress(`${site.url}makale`);
    await onPage(`${site.url}makale`);
    assert.match(await (await $('[aria-label="Çalışma alanı: İş"]')).getText(), /İş/);
    await shot('alan-is');

    await beforeMenu();
    await click('[aria-label="Çalışma alanı: İş"]');
    await pickInPopup('Kişisel');
    await until('the same tabs again', async () => (await tabNames()).length === before.length);
    await onPage(`${site.url}second`);
    assert.ok(!(await urls()).includes(`${site.url}makale`));
  });

  it('forgets everything opened in the ghost window', async () => {
    await beforeMenu();
    await click('[aria-label="KUZGUN başlatıcı"]');
    await pickInPopup('Gizli Hayalet Pencere');
    await typeAddress(`${site.url}fiyat`);
    await onPage(`${site.url}fiyat`);
    assert.ok((await tabNames()).every((n) => n.includes('gizli')), (await tabNames()).join('|'));
    const history = (await invoke('vault_snapshot')).data.history.map((h) => h.url);
    await palette('Çalışma alanına geç: Kişisel');
    await onPage(`${site.url}second`);
    assert.ok(!(await urls()).includes(`${site.url}fiyat`) || history.includes(`${site.url}fiyat`));
    await palette('Çalışma alanına geç: Gizli Hayalet Pencere');
    await until('an empty ghost window', async () => (await tabNames()).length === 1 && (await visiblePanes()).length === 0);
    await palette('Çalışma alanına geç: Kişisel');
    await onPage(`${site.url}second`);
  });

  it('locks when the USB key is pulled out and comes back when it returns', async () => {
    mkdirSync(PICK_DIR, { recursive: true });
    writeFileSync(join(PICK_DIR, 'usb.txt'), '4242 E ANAHTAR');
    await invoke('usb_key_set', { serial: 4242 });
    assert.deepEqual(await invoke('usb_key_status'), { name: 'ANAHTAR', present: true });
    writeFileSync(join(PICK_DIR, 'usb.txt'), '');
    await invoke('e2e_usb_changed');
    await $('[data-testid="browser"]').waitForExist({ reverse: true, timeout: 15000 });
    writeFileSync(join(PICK_DIR, 'usb.txt'), '4242 E ANAHTAR');
    await invoke('e2e_usb_changed');
    const field = await $('input[type="password"]');
    await field.waitForDisplayed({ timeout: 10000 });
    await field.setValue(PASSWORD);
    await session.browser.keys('Enter');
    await $('[data-testid="browser"]').waitForDisplayed({ timeout: 60000 });
    await invoke('usb_key_set', { serial: null });
    assert.equal(await invoke('usb_key_status'), null);
  });
});
