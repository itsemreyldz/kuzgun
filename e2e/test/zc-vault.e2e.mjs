// The vault's second half on the real app: one-time codes, made-up identities,
// documents, the download shelf, recovery packages, the offline bag, watched
// values, macros and Windows Hello. Runs after the other suites: the vault exists
// and is unlocked. (Windows Hello itself is replaced by a stand-in signer in test
// builds; the system prompt cannot be answered by a test.)
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PICK_DIR, unlock } from './hooks.mjs';
import { findSetting, invoke, paneRead, session, shot, sleep, text, tool, typeAddress, until, visiblePanes, closeSettings, typeInPalette, closeOwnPage } from './helpers.mjs';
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
const byLabel = (label) => `//label[normalize-space()="${label}"]/../input`;
const toast = () => text('[role="status"][aria-live="polite"]');

let site;
const onPage = (path, title) =>
  until(`${path} loaded`, async () => (await visiblePanes()).find((v) => v.url.includes(path) && v.title === title), {
    timeout: 30000,
    interval: 300,
  });
const openTab = async (path, title) => {
  await click('[aria-label="Yeni sekme"]:not([role="tab"])');
  await typeAddress(`${site.url}${path.slice(1)}`);
  return onPage(path, title);
};
const value = (page, id) => paneRead(page.label, `document.getElementById(${JSON.stringify(id)}).value`);

before(async () => {
  site = await startSite();
});
after(async () => {
  await site?.close();
});

describe('KUZGUN desktop — vault and data', function () {
  let page;

  it('writes the current one-time code and a made-up identity into a form', async () => {
    await invoke('passwords_add', {
      input: { title: 'Üyelik', url: site.url, username: 'deniz', password: 'Uzun!Bir-Parola-42', totp_secret: 'JBSWY3DPEHPK3PXP', notes: '' },
    });
    // With exactly one saved login the toolbar button fills it directly; with two it opens the panel.
    await invoke('passwords_add', {
      input: { title: 'Üyelik ikinci', url: site.url, username: 'ikinci', password: 'Baska!Bir-Parola-43', notes: '' },
    });
    page = await openTab('/kasa', 'Üyelik Sayfası');
    await click('[aria-label="Bu sitede kayıtlı hesabınız var"]');
    await click('[aria-label="Doğrulama kodunu doldur: deniz"]');
    await until('code written', async () => /^\d{6}$/.test(await value(page, 'kod')));

    await click('[aria-label="Bu sitede kayıtlı hesabınız var"]');
    await click('button=Sahte kimlikle doldur');
    const email = await until('identity written', async () => (await value(page, 'eposta')) || null);
    assert.match(email, /@kuzgun\.invalid$/);
    assert.ok((await value(page, 'ad')).length > 1);
    // The same site meets the same person again.
    await paneRead(page.label, 'document.querySelector("form").reset()');
    assert.ok((await invoke('persona_fill', { pane: page.label.replace(/^pane-/, '') })) >= 3);
    assert.equal(await value(page, 'eposta'), email);
    await closePanel();
  });

  it('keeps a document encrypted and draws it from memory', async () => {
    const source = join(PICK_DIR, 'kimlik.pdf');
    writeFileSync(
      source,
      '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n' +
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] >>\nendobj\ntrailer\n<< /Size 4 /Root 1 0 R >>\n%%EOF\n',
    );
    await palette('Notlar, kartlar, belgeler');
    await (await $('input[aria-label="Belge seç"]')).addValue(source);
    await click('[aria-label="kimlik.pdf belgesini görüntüle"]');
    const picture = await $('img[alt^="kimlik.pdf"]');
    await picture.waitForExist({ timeout: 20000 });
    assert.match(await picture.getAttribute('src'), /^data:image\/png;base64,iVBOR/);
    await shot('belge');
    await click('button=Kapat');

    rmSync(join(PICK_DIR, 'kimlik.pdf'));
    const [doc] = await invoke('documents_list');
    assert.equal(doc.name, 'kimlik.pdf');
    await click('[aria-label="kimlik.pdf belgesinin kopyasını kaydet"]');
    await until('copy written', () => existsSync(source) && readFileSync(source, 'latin1').startsWith('%PDF-1.4'));
    await closePanel();
  });

  it('hands a finished download to the page’s upload box', async () => {
    await typeAddress(`${site.url}file`);
    await palette('İndirmeleri aç');
    await until('download finished', async () => /kapanınca silinir/.test(await text('[data-testid="downloads-page"]')), { timeout: 20000 });
    await click('[aria-label="kuzgun-rapor.txt dosyasını sayfaya yükle"]');
    await until('file in the upload box', async () => (await paneRead(page.label, 'document.getElementById("dosya").files[0]?.name')) === 'kuzgun-rapor.txt');
    await closeOwnPage('downloads-page');
  });

  it('writes recovery packages, one of them inside a picture', async () => {
    rmSync(join(PICK_DIR, 'KUZGUN.kuzgun-vault'), { force: true });
    rmSync(join(PICK_DIR, 'duvar-kagidi.png'), { force: true });
    const wallpaper = join(PICK_DIR, 'manzara.png');
    // A real picture, large enough to carry the package.
    const png = await session.browser.execute(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 600;
      const ctx = canvas.getContext('2d');
      for (let y = 0; y < 600; y += 20) {
        ctx.fillStyle = `rgb(${y % 255}, 90, 140)`;
        ctx.fillRect(0, y, 800, 20);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    });
    writeFileSync(wallpaper, Buffer.from(png, 'base64'));

    await tool('Ayarlar');
    await (await findSetting(byLabel('Paket parolası (en az 10 karakter)'))).setValue(PASSWORD);
    await click('button=Tek dosya olarak kaydet');
    await until('package written', () => existsSync(join(PICK_DIR, 'KUZGUN.kuzgun-vault')), { timeout: 30000 });
    assert.ok(!readFileSync(join(PICK_DIR, 'KUZGUN.kuzgun-vault'), 'latin1').includes('deniz'));

    await (await $(byLabel('Paket parolası (en az 10 karakter)'))).setValue(PASSWORD);
    await (await $('input[aria-label="Gizlenecek resmi seç"]')).addValue(wallpaper);
    await until('picture written', () => existsSync(join(PICK_DIR, 'duvar-kagidi.png')), { timeout: 30000 });
    assert.ok(readFileSync(join(PICK_DIR, 'duvar-kagidi.png')).subarray(1, 4).toString() === 'PNG');
    await closeSettings();
  });

  it('keeps an article in the offline bag', async () => {
    await openTab('/makale', 'Uzun Makale');
    await tool('Çevrimdışı çanta');
    await click('button=Bu sayfayı çantaya kaydet');
    await click('//button[contains(normalize-space(), "kopyasını oku")]');
    const dialog = await $('//div[@role="dialog"][@aria-modal="true"]//article');
    await dialog.waitForExist({ timeout: 10000 });
    const saved = await text('[role="dialog"][aria-modal="true"] article');
    await shot('canta');
    assert.match(saved, /alet kullanabilirler/);
    assert.match(saved, /Onlarca yıl yaşayabilirler/);
    // Menus and pop-up walls are left out.
    assert.doesNotMatch(saved, /Abone olun|menü/);
    await click('button=Kapat');
    assert.equal((await invoke('bag_list')).length, 1);
    await closePanel();
  });

  it('summarises a long page, and the summary can be copied and kept in the notes', async () => {
    await openTab('/uzun-yazi', 'Kargaların Hafızası');
    await tool('Sayfayı özetle');
    const panel = 'aside[role="dialog"]';
    await until('sentences of the article', async () => /Kargalar/.test(await text(`${panel} ul`)), { timeout: 20000 });
    assert.doesNotMatch(await text(`${panel} ul`), /Abonelik|Gizlilik Koşullar/);
    assert.match(await text(`${panel} footer`), /\d+ kelime.*1 dk okuma.*Cihaz içi özet/);
    await click(`${panel} [aria-label="Panoya kopyala"]`);
    await $(`${panel} [aria-label="Kopyalandı"]`).waitForExist({ timeout: 5000 });
    assert.match(await invoke('clipboard_read'), /^• .*Kargalar/s);
    await shot('ozet-paneli');
    await click(`${panel} [aria-label="Notlara kaydet"]`);
    await until('kept', async () => (await invoke('notes_list')).some((n) => n.title === 'Kargaların Hafızası' && n.url.endsWith('/uzun-yazi')));
    await closePanel();
  });

  it('watches a price and notices when it drops', async () => {
    const shop = await openTab('/fiyat', 'Mağaza Sayfası');
    await paneRead(shop.label, 'getSelection().selectAllChildren(document.getElementById("fiyat"))');
    await tool('Takip ve makrolar');
    await click('button=Seçili değeri takip et');
    await click('button=Takibi başlat');
    await until('listed', async () => (await invoke('watchers_list')).length === 1);
    site.shop.price = '999,00 TL';
    await click('//button[normalize-space()="Şimdi bak"]');
    await until('the new price', async () => /999,00 TL/.test(await text('[aria-label="Takip edilenler"]')), { timeout: 20000 });
    const [watched] = await invoke('watchers_list');
    assert.deepEqual([watched.previous, watched.value], ['1.299,90 TL', '999,00 TL']);
    await invoke('watchers_remove', { id: watched.id });
    await closePanel();
  });

  it('opens a macro’s pages in one go', async () => {
    await invoke('macro_save', { value: { name: 'Deneme', urls: [`${site.url}second`, `${site.url}fiyat`], split: true, screen: '' } });
    // The interface reads macros from the vault view it already holds: save one through it too.
    await tool('Takip ve makrolar');
    await (await $('input[placeholder^="Makro adı"]')).setValue('Açık sayfalar');
    await click('button=Makroyu kaydet');
    await click('[aria-label="Deneme makrosunu çalıştır"]');
    await until('both pages side by side', async () => {
      const shown = await visiblePanes();
      return shown.length === 2 && shown.some((v) => v.url.includes('/second')) && shown.some((v) => v.url.includes('/fiyat'));
    }, { timeout: 30000 });
    await tool('Bölünmüş görünüm');
    await invoke('macro_remove', { name: 'Deneme' });
    await invoke('macro_remove', { name: 'Açık sayfalar' });
  });

  it('unlocks with the device sign-in after it is turned on', async () => {
    await tool('Ayarlar');
    await (await findSetting('//div[normalize-space()="Parmak iziyle aç"]/../../button[@role="switch"]')).click();
    await (await $(byLabel('Onay için ana parolanız'))).setValue(PASSWORD);
    await click("button=Parmak iziyle açmayı etkinleştir");
    await until('turned on', async () => (await invoke('hello_status')).enabled, { timeout: 30000 });
    await closeSettings();
    await click('[aria-label="Kasayı kilitle"]');
    await click('button=Parmak iziyle aç');
    await $('[data-testid="browser"]').waitForDisplayed({ timeout: 90000 });
    assert.ok((await invoke('passwords_list', { query: 'Üyelik' })).length >= 1);
    await invoke('hello_disable');
    await click('[aria-label="Kasayı kilitle"]');
    assert.equal(await (await $('button=Parmak iziyle aç')).isExisting(), false);
    await unlock(PASSWORD);
    await sleep(300);
  });
});
