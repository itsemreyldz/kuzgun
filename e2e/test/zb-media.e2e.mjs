// Media, files and screenshots on the real app. Runs after the other suites: the
// vault exists and is unlocked.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PICK_DIR } from './hooks.mjs';
import { invoke, paneKey, paneRead, session, shot, sleep, text, tool, typeAddress, until, visiblePanes } from './helpers.mjs';
import { startSite } from './server.mjs';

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
  const input = await $('[role="combobox"][aria-controls="palette-list"]');
  await input.waitForDisplayed({ timeout: 5000 });
  await input.setValue(command);
  await session.browser.keys('Enter');
};
const pick = (path) => writeFileSync(join(PICK_DIR, 'pick.txt'), path);
const clearPicked = (...names) => {
  for (const name of names) rmSync(join(PICK_DIR, name), { force: true });
};
const written = (name) => until(`${name} written`, () => existsSync(join(PICK_DIR, name)), { timeout: 30000 });
const upload = async (label, path) => (await $(`input[aria-label="${label}"]`)).addValue(path);

let site;
const onPage = (path, title) =>
  until(`${path} loaded`, async () => (await visiblePanes()).find((v) => v.url.includes(path) && v.title === title), {
    timeout: 30000,
    interval: 300,
  });
const openTab = async (path, title) => {
  await click('[aria-label="Yeni sekme"]');
  await typeAddress(`${site.url}${path.slice(1)}`);
  return onPage(path, title);
};

/** A small but complete PDF with `pages` blank pages. */
function pdf(pages) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ')}] /Count ${pages} >>`,
    ...Array.from({ length: pages }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>'),
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  return `${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}
const pageCount = (path) => Number(/\/Type\s*\/Pages[^>]*?\/Count (\d+)|\/Count (\d+)/.exec(readFileSync(path, 'latin1'))?.slice(1).find(Boolean));

before(async () => {
  site = await startSite();
});
after(async () => {
  await site?.close();
});

describe('KUZGUN desktop — media and files', function () {
  let sound;

  it('shows what is playing and controls it from the media panel', async () => {
    sound = await openTab('/ses', 'Ses Sayfası');
    await paneKey(sound.label, 'a', 65);
    await until('playing', () => paneRead(sound.label, `!document.getElementById('tone').paused`), { timeout: 10000 });
    await click('[aria-label="Medya"]');
    const row = '[data-testid="player"]';
    await until('listed as playing', async () => (await $(row).isExisting()) && /SES • ÇALIYOR/.test(await text(row)), { timeout: 15000 });
    await shot('70-media');
    // Other suites may have left a playing tab open; ours is the newest, so the last row.
    await click(`(//li[@data-testid="player"]//button[normalize-space()="Duraklat"])[last()]`);
    await until('paused in the page', () => paneRead(sound.label, `document.getElementById('tone').paused`), { timeout: 10000 });
  });

  it('saves the sound file the page played', async () => {
    clearPicked('ton.wav');
    await until('the file is offered', async () => (await $('[data-testid="stream"]').isExisting()) && /ton\.wav/.test(await text('[data-testid="stream"]')), {
      timeout: 15000,
    });
    await click(`//li[@data-testid="stream"]//button[normalize-space()="İndir"]`);
    await written('ton.wav');
    await until('complete', () => readFileSync(join(PICK_DIR, 'ton.wav')).length === 44 + 8000 * 2 || readFileSync(join(PICK_DIR, 'ton.wav')).length > 1000);
    assert.equal(readFileSync(join(PICK_DIR, 'ton.wav')).subarray(0, 4).toString(), 'RIFF');
    await closePanel();
  });

  it('lists the pictures and sounds of a page and saves the chosen ones to a folder', async () => {
    clearPicked('resim.svg');
    await openTab('/dosyalar', 'Dosyalar');
    await tool('Medya ve sesli dinle');
    await click('button=Sayfayı tara');
    const section = 'section[aria-label="Sayfadaki görsel ve sesler"]';
    await until('listed', async () => /resim\.php[\s\S]*ton\.wav/.test(await text(section)), { timeout: 15000 });
    assert.match(await text(section), /64×48/);
    assert.doesNotMatch(await text(section), /favicon/);
    await shot('70b-page-files');
    pick(PICK_DIR);
    const had = new Set(readdirSync(PICK_DIR));
    await click(`//section[@aria-label="Sayfadaki görsel ve sesler"]//label[normalize-space()="Tümünü seç"]`);
    await click('button=Klasöre kaydet (2)');
    await written('resim.svg');
    const added = await until('both saved', () => {
      const now = readdirSync(PICK_DIR).filter((n) => !had.has(n) && !n.endsWith('.part'));
      return now.length === 2 && now;
    });
    assert.ok(added.some((n) => /^ton.*\.wav$/.test(n)), added.join());
    assert.match(readFileSync(join(PICK_DIR, 'resim.svg'), 'utf8'), /^<svg/);
    assert.match(readFileSync(join(PICK_DIR, 'resim.svg:Zone.Identifier'), 'utf8'), /ZoneId=3/);
    await closePanel();
  });

  it('reads an article aloud with a voice installed on this computer', async () => {
    await openTab('/hedef', 'Hedef Yazısı');
    await tool('Medya ve sesli dinle');
    await click('button=Sayfayı dinle');
    await until('speaking', () => session.browser.execute(() => speechSynthesis.speaking || speechSynthesis.pending), { timeout: 10000 });
    assert.match(await text('section[aria-label="Sesli dinle"]'), /Okunan: Hedef Yazısı/);
    await click('button=Okumayı bitir');
    await until('silent', () => session.browser.execute(() => !speechSynthesis.speaking && !speechSynthesis.pending));
    await closePanel();
  });

  it('takes a picture of the whole page and blurs part of it', async () => {
    clearPicked('Uzun Makale.png');
    await openTab('/makale', 'Uzun Makale');
    await palette('Ekran görüntüsü: tüm sayfa');
    const canvas = await $('[data-testid="shot-canvas"]');
    await canvas.waitForExist({ timeout: 30000 });
    await until('drawn', () => session.browser.execute(() => document.querySelector('[data-testid="shot-canvas"]').height > 1400), { timeout: 15000 });
    const before = await session.browser.execute(() => document.querySelector('[data-testid="shot-canvas"]').toDataURL());
    await click('button=Bulanıklaştır');
    await session.browser
      .action('pointer')
      .move({ origin: canvas, x: -20, y: -150 })
      .down()
      .move({ origin: canvas, x: 40, y: -60, duration: 100 })
      .up()
      .perform();
    await click('button=Ok');
    await session.browser
      .action('pointer')
      .move({ origin: canvas, x: -80, y: 0 })
      .down()
      .move({ origin: canvas, x: 60, y: 40, duration: 100 })
      .up()
      .perform();
    assert.notEqual(await session.browser.execute(() => document.querySelector('[data-testid="shot-canvas"]').toDataURL()), before);
    await shot('71-screenshot-editor');
    await click('button=Kaydet');
    await written('Uzun Makale.png');
    const png = readFileSync(join(PICK_DIR, 'Uzun Makale.png'));
    assert.ok(png.readUInt32BE(20) > 1400, 'the whole page, not only the window');
    assert.equal(png.includes(Buffer.from('eXIf')), false);
  });

  it('collects a link from a page into the basket', async () => {
    const page = await onPage('/makale', 'Uzun Makale');
    const point = await paneRead(page.label, `(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.getElementById('hedef').getBoundingClientRect())`);
    const id = page.label.replace(/^pane-/, '');
    for (const type of ['mousePressed', 'mouseReleased']) {
      await invoke('e2e_pane_cdp', { id, method: 'Input.dispatchMouseEvent', params: { type, ...point, button: 'right', clickCount: 1 } });
    }
    await until('menu entry added', async () => (await invoke('e2e_menu')).includes('Sepete ekle'), { timeout: 10000 });
    await invoke('e2e_menu_pick', { id, action: 'basket' });
    await tool('Sepet');
    const item = '[data-testid="basket-item"]';
    await $(item).waitForExist({ timeout: 10000 });
    assert.match(await text(item), new RegExp(`BAĞLANTI[\\s\\S]*${site.url}hedef`, 'i'));
    await shot('72-basket');
    await closePanel();
  });

  it('joins two PDFs and takes pages out of one, offline', async () => {
    clearPicked('Birlestirilmis.pdf', 'uc sayfalar.pdf');
    writeFileSync(join(PICK_DIR, 'uc.pdf'), pdf(3));
    writeFileSync(join(PICK_DIR, 'iki.pdf'), pdf(2));
    await tool('Dosya istasyonu');
    const input = 'PDF dosyalarını bırakın veya seçin';
    await upload(input, join(PICK_DIR, 'uc.pdf'));
    await until('page count', async () => /Belgede 3 sayfa var/.test(await text('section[aria-label="PDF"]')), { timeout: 15000 });
    const ranges = await $('//section[@aria-label="PDF"]//label[normalize-space()="Alınacak sayfalar"]/following-sibling::input');
    await ranges.setValue('2-3');
    await click('button=Ayır');
    await written('uc sayfalar.pdf');
    assert.equal(pageCount(join(PICK_DIR, 'uc sayfalar.pdf')), 2);

    await upload(input, join(PICK_DIR, 'iki.pdf'));
    await click('button=Birleştir ve kaydet');
    await written('Birlestirilmis.pdf');
    assert.equal(pageCount(join(PICK_DIR, 'Birlestirilmis.pdf')), 5);
    await shot('73-station');
  });

  it('turns a picture into a smaller WEBP', async () => {
    clearPicked('Uzun Makale.webp');
    await upload('Görselleri bırakın veya seçin', join(PICK_DIR, 'Uzun Makale.png'));
    await written('Uzun Makale.webp');
    const made = readFileSync(join(PICK_DIR, 'Uzun Makale.webp'));
    assert.equal(made.subarray(8, 12).toString(), 'WEBP');
    await until('sizes shown', async () => /Uzun Makale\.png: .+ → .+/.test(await text('section[aria-label="Görsel dönüştürücü"]')));
  });

  it('converts sound with the ffmpeg the user points at', async () => {
    // A stand-in program: it proves what KUZGUN runs and with which arguments.
    // (A real ffmpeg on the PATH is used instead when there is one.)
    const script = join(PICK_DIR, 'ffmpeg-stub.cjs');
    writeFileSync(
      script,
      `const fs = require('node:fs'); const a = process.argv.slice(2);
       if (a[0] === '-version') process.exit(0);
       fs.writeFileSync(a.at(-1), JSON.stringify(a));`,
    );
    writeFileSync(join(PICK_DIR, 'ffmpeg-stub.cmd'), `@"${process.execPath}" "${script}" %*\r\n`);
    clearPicked('ton.mp3');
    const choose = await $('button=ffmpeg’i seç');
    if (await choose.isExisting()) {
      pick(join(PICK_DIR, 'ffmpeg-stub.cmd'));
      await choose.click();
    }
    await until('ready', async () => (await $('button=Dosya seç ve dönüştür')).isEnabled(), { timeout: 15000 });
    pick(join(PICK_DIR, 'ton.wav'));
    await click('button=Dosya seç ve dönüştür');
    await written('ton.mp3');
    await sleep(500);
    const out = readFileSync(join(PICK_DIR, 'ton.mp3'));
    if (out.subarray(0, 3).toString('latin1') === 'ID3' || (out[0] === 0xff && (out[1] & 0xe0) === 0xe0)) {
      // A real ffmpeg is on this computer's PATH and KUZGUN ran it instead of the stand-in: the result is a real MP3.
      assert.ok(out.length > 1000, 'the real ffmpeg wrote a whole MP3 file');
    } else {
      const args = JSON.parse(out.toString('utf8'));
      assert.deepEqual(args.slice(0, 5), ['-nostdin', '-y', '-protocol_whitelist', 'file,crypto', '-i']);
      assert.equal(args[5], join(PICK_DIR, 'ton.wav'));
    }
    await closePanel();
    assert.ok(readdirSync(PICK_DIR).length);
  });
});
