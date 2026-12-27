// Faz 9 on the real app: the studio. A PDF is blacked out, a table is read and
// saved, one request is sent, the window is recorded and a page is sealed.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PICK_DIR } from './hooks.mjs';
import { session, shot, text, typeAddress, until, visiblePanes } from './helpers.mjs';
import { pdfOf, startSite } from './server.mjs';

const $ = (selector) => session.browser.$(selector);
const click = async (selector) => {
  const el = await $(selector);
  await el.waitForClickable({ timeout: 15000 });
  await el.click();
};
const studio = '[data-testid="studio"]';
const press = (name) => click(`//*[@data-testid="studio"]//button[normalize-space()="${name}"]`);
const choose = async (label, value) => {
  const el = await $(`${studio} select[aria-label="${label}"]`);
  await el.waitForDisplayed({ timeout: 10000 });
  await el.selectByVisibleText(value);
};
/** Hand a file to a file input, as picking it would. */
const give = async (label, name, bytes) => {
  await $(`${studio} input[aria-label="${label}"]`).waitForExist({ timeout: 10000 });
  await session.browser.execute(
    (label, name, base64) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name));
      const input = document.querySelector(`input[aria-label="${label}"]`);
      input.files = data.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    label,
    name,
    Buffer.from(bytes).toString('base64'),
  );
};
const saved = (ending) => (existsSync(PICK_DIR) ? readdirSync(PICK_DIR).filter((n) => n.endsWith(ending)) : []);
const clear = (ending) => saved(ending).forEach((n) => rmSync(join(PICK_DIR, n)));
/** The first file of a kind, once it has stopped growing. */
const written = (ending) =>
  until(`a ${ending} file`, () => {
    const [name] = saved(ending);
    return name && statSync(join(PICK_DIR, name)).size > 0 && readFileSync(join(PICK_DIR, name));
  }, { timeout: 60000, interval: 500 });
const section = (name) => press(name);
const openStudio = async () => {
  await click('[aria-label="Yeni sekme"]:not([role="tab"])');
  await typeAddress('kuzgun://studio');
  await $(studio).waitForExist({ timeout: 10000 });
};

let site;

describe('KUZGUN desktop — the studio', function () {
  before(async () => {
    site = await startSite();
    ['.pdf', '.csv', '.webm', '.zip'].forEach(clear);
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await typeAddress(`${site.url}siparis`);
    await until('the shop loaded', async () => (await visiblePanes()).some((v) => v.title === 'Sipariş Sayfası'), { timeout: 30000 });
    await openStudio();
  });
  after(() => site?.close());

  it('finds an IBAN in a PDF and saves a copy that no longer holds it', async () => {
    const pdf = pdfOf(['Odeme bilgileri', 'IBAN TR33 0006 1005 1978 6457 8413 26', 'Tesekkurler']);
    assert.ok(pdf.includes('TR33 0006'), 'the original holds it');
    await give('PDF seçin veya sürükleyin', 'fatura.pdf', pdf);
    await press('Hassas bilgileri bul');
    await until('found', async () => /1 yer işaretlendi/.test(await text('body')), { timeout: 60000 });
    await shot('studyo-pdf');
    await press('Kopyayı kaydet');
    const copy = await written('.pdf');
    assert.equal(copy.subarray(0, 5).toString(), '%PDF-');
    assert.ok(!copy.includes('TR33') && !copy.includes('6457'), 'the number is not in the file');
    assert.ok(!copy.includes('Tesekkurler'), 'the pages became pictures');
  });

  it('reads the tables of an open page and saves them as CSV', async () => {
    await section('Veritabanı');
    await choose('Açık sayfadaki tablolar', 'Sipariş Sayfası');
    await until('shown', async () => /Ürün[\s\S]*Çay[\s\S]*90 TL/.test(await text(`${studio} table`)));
    await press('CSV kaydet');
    assert.equal((await written('.csv')).toString('utf8'), 'Ürün,Fiyat\r\nÇay,90 TL');
  });

  it('sends one request and shows the answer', async () => {
    await section('İstek dene');
    await $(`${studio} input[aria-label="İstek adresi"]`).setValue(`${site.url}v1/models`);
    await press('Gönder');
    await until('answered', async () => /200[\s\S]*kuzgun-test-modeli/.test(await text('[data-testid="api-answer"]')));
  });

  it('records its own window and reads a picture of it', async () => {
    await section('Ekran kaydı');
    // Refuse to go on unless the engine hands out the stand-in surface.
    const surface = await session.browser.executeAsync((done) => {
      navigator.mediaDevices.getDisplayMedia({ video: true }).then((stream) => {
        const [track] = stream.getVideoTracks();
        const seen = track.getSettings().displaySurface;
        track.stop();
        done(seen);
      }, (e) => done(String(e)));
    });
    assert.equal(surface, 'browser');

    await press('Kaydı başlat');
    await $('//button[contains(normalize-space(),"Kayıt • Durdur")]').waitForDisplayed({ timeout: 10000 });
    await new Promise((r) => setTimeout(r, 2000));
    await shot('studyo-kayit');
    await press('Durdur ve kaydet');
    const video = await written('.webm');
    assert.deepEqual([...video.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3]);
    assert.ok(video.length > 5000, `only ${video.length} bytes`);

    await press('Ekran görüntüsü al');
    await $('[data-testid="screen-picture"] img').waitForDisplayed({ timeout: 10000 });
    await press('Yazıyı oku');
    await until('read', async () => /EKRAN/i.test(await text('[data-testid="screen-text"]')), { timeout: 30000 });
  });

  it('seals a page and tells a changed copy from an untouched one', async () => {
    await section('Sayfa kanıtı');
    await choose('Kanıtlanacak sayfa', 'Sipariş Sayfası');
    const proof = await written('.zip');
    await openStudio();
    await section('Sayfa kanıtı');
    await give('Kanıt dosyası', 'kanit.zip', proof);
    await until('valid', async () => /Geçerli[\s\S]*siparis[\s\S]*Bu kasanın anahtarıyla/.test(await text('[data-testid="proof-result"]')));
    await shot('studyo-kanit');
    const changed = Buffer.from(proof);
    changed[Math.floor(changed.length / 3)] ^= 1;
    await give('Kanıt dosyası', 'kanit.zip', changed);
    await until('invalid', async () => /Geçersiz/.test(await text('[data-testid="proof-result"]')));
  });
});
