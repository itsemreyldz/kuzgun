// The local assistant on the real app, against a stand-in model server on this
// computer. The microphone is the engine's synthetic one (test builds only).
// Runs after the other suites: the vault exists and is unlocked.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PICK_DIR } from './hooks.mjs';
import { invoke, paneKey, paneRead, session, shot, sleep, text, tool, typeAddress, until, visiblePanes, closeSettings, toggleSetting } from './helpers.mjs';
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
const toggle = (label) => click(`//aside//div[normalize-space(text())="${label}"]/../../button[@role="switch"]`);
/** Replace the value of a labelled field by typing, as a user would. */
const fill = async (label, value) => {
  const field = await $(`//aside//label[normalize-space(text())="${label}"]/following-sibling::input`);
  await field.click();
  await session.browser.execute((el) => el.select(), field);
  await session.browser.keys([...value]);
};
const palette = async (command) => {
  await click('[aria-label="Komut paleti"]');
  const input = await $('[role="combobox"][aria-controls="palette-list"]');
  await input.waitForDisplayed({ timeout: 5000 });
  await input.setValue(command);
  await session.browser.keys('Enter');
};
const tabCount = () => session.browser.execute(() => document.querySelectorAll('[role="tab"]').length);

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
const count = (label, selector) => paneRead(label, `document.querySelectorAll(${JSON.stringify(selector)}).length`);
const inPage = (label, selector) => paneRead(label, `[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => e.textContent).join('|')`);
const clearPicked = (extension) => {
  for (const name of existsSync(PICK_DIR) ? readdirSync(PICK_DIR) : []) if (name.endsWith(extension)) rmSync(join(PICK_DIR, name));
};
const answer = (pattern) =>
  until(`answer ${pattern}`, async () => (await $('[data-testid="ai-answer"]').isExisting()) && pattern.test(await text('[data-testid="ai-answer"]')), {
    timeout: 20000,
  });

before(async () => {
  site = await startSite();
});
after(async () => {
  await site?.close();
});

describe('KUZGUN desktop — local assistant', function () {
  let page;

  it('connects to a model server on this computer and works on the open page', async () => {
    page = await openTab('/makale', 'Uzun Makale');
    await tool('Yerel yardımcı');
    await click('button=Sunucu ayarları');
    await fill('Model sunucusu', site.url);
    await fill('Ses tanıma sunucusu', site.url);
    await click('button=Kaydet ve dene');
    await until('model found', async () => (await text('[data-testid="ai-status"]')) === 'Hazır: kuzgun-test-modeli', { timeout: 15000 });

    await click('button=Özetle');
    await answer(/Yerel özet/);
    assert.ok(site.asked.some((a) => a.path === '/v1/chat/completions' && a.body.includes('Kuzgunlar zeki kuşlardır')), 'the page text went to the local model');
    await shot('60-assistant');
    await click('button=Koşulları tara');
    await answer(/Yenileme/);

    // With the server gone, the terms check searches the page itself.
    const { local } = (await invoke('vault_snapshot')).data;
    await invoke('local_config_set', { config: { ...local, ai_endpoint: 'http://127.0.0.1:9' } });
    await click('button=Koşulları tara');
    await answer(/anahtar sözcük taraması/);
    await invoke('local_config_set', { config: local });

    await $('input[aria-label="Sayfayla ilgili soru"]').setValue('Ne yerler?');
    await click('button=Sor');
    await until('answered', async () => (await text('[data-role="assistant"]')) === 'Yanıt: Ne yerler?', { timeout: 20000 });
  });

  it('writes the translation under each paragraph and takes it away again', async () => {
    await click('button=İki dilli oku');
    await until('translations on the page', async () => (await count(page.label, '[data-kz-translation]')) >= 2, { timeout: 30000 });
    assert.match(await inPage(page.label, '[data-kz-translation]'), /^TR 1/);
    await shot('61-bilingual');
    await click('button=Çeviriyi kaldır');
    await until('translations gone', async () => (await count(page.label, '[data-kz-translation]')) === 0);
  });

  it('keeps a note with the page in the vault', async () => {
    await $('textarea[aria-label="Sayfa notu"]').setValue('Kargalarla karıştırma');
    await click('button=Notu kaydet');
    const saved = '//aside//li//p[normalize-space()="Kargalarla karıştırma"]';
    await $(saved).waitForExist({ timeout: 10000 });
    await closePanel();
    await tool('Yerel yardımcı');
    await $(saved).waitForExist({ timeout: 10000 });
    await click('[aria-label^="Notu sil"]');
    await $(saved).waitForExist({ reverse: true, timeout: 10000 });
  });

  it('records a spoken command from the microphone and carries it out', async () => {
    const before = await tabCount();
    await click('button=Komut söyle');
    await $('button=Kaydı bitir').waitForExist({ timeout: 10000 });
    await sleep(1500);
    await click('button=Kaydı bitir');
    await until('a new tab was opened', async () => (await tabCount()) === before + 1, { timeout: 20000 });
    const sent = site.asked.findLast((a) => a.path === '/v1/audio/transcriptions');
    assert.match(sent.raw, /Content-Type: audio\/webm/);
    assert.ok(sent.raw.length > 2000, 'a real recording was sent');
  });

  it('writes captions under a playing video from its own sound', async () => {
    site.speech.text = 'Kuzgun sesi';
    const sound = await openTab('/ses', 'Ses Sayfası');
    await paneKey(sound.label, 'a', 65);
    await until('playing', () => paneRead(sound.label, `!document.getElementById('tone').paused`), { timeout: 10000 });
    if (!(await $('aside[role="dialog"]').isExisting())) await tool('Yerel yardımcı');
    await toggle('Altyazıyı Türkçeye çevir');
    await toggle('Canlı altyazı');
    await until('caption on the page', async () => (await inPage(sound.label, '[data-kz-caption]')) === 'Kuzgun sesi', { timeout: 40000, interval: 500 });
    await shot('62-captions');
    await toggle('Canlı altyazı');
    await until('caption removed', async () => (await count(sound.label, '[data-kz-caption]')) === 0);
    await toggle('Altyazıyı Türkçeye çevir');
  });

  it('makes subtitles from a file and picks out the key moments', async () => {
    clearPicked('.srt');
    const source = join(PICK_DIR, 'kayit.wav');
    writeFileSync(source, Buffer.from('RIFF0000WAVEfmt '));
    writeFileSync(join(PICK_DIR, 'pick.txt'), source);
    await click('button=Dosyadan altyazı çıkar');
    await answer(/Deneme altyazısı/);
    assert.match(readFileSync(join(PICK_DIR, 'kayit.srt'), 'utf8'), /00:00:00,000 --> 00:00:01,000/);
    await click('button=Önemli anları çıkar');
    await answer(/Başlangıç/);
    await closePanel();
  });

  it('explains a double-clicked word beside it', async () => {
    await tool('Ayarlar');
    await toggleSetting('Çift tıklayınca anlamını göster');
    await closeSettings();
    const target = await openTab('/hedef', 'Hedef Yazısı');
    const point = await paneRead(
      target.label,
      `(() => { const node = document.querySelector('article p').firstChild; const r = document.createRange(); r.setStart(node, 0); r.setEnd(node, 9); const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`,
    );
    const mouse = (type, clickCount) =>
      session.browser.executeAsync(
        (args, done) => window.__TAURI_INTERNALS__.invoke('e2e_pane_cdp', args).then(done, done),
        { id: target.label.replace(/^pane-/, ''), method: 'Input.dispatchMouseEvent', params: { type, ...point, button: 'left', clickCount } },
      );
    for (const clickCount of [1, 2]) {
      await mouse('mousePressed', clickCount);
      await mouse('mouseReleased', clickCount);
    }
    await until('meaning shown', async () => /Sözcüğün anlamı\./.test(await inPage(target.label, '[data-kz-bubble]')), { timeout: 20000 });
    await shot('63-dictionary');
    await tool('Ayarlar');
    await toggleSetting('Çift tıklayınca anlamını göster');
    await closeSettings();
  });

  it('reads a marked area with the magic lens and shows its translation', async () => {
    const picture = await openTab('/ocr', 'Okuma Sayfası');
    await palette('Sihirli mercek');
    await click('button=Tüm sayfayı oku');
    await until('translation shown', async () => /Çeviri.*TR 1|Çeviri.*Yanıt/s.test(await inPage(picture.label, '[data-kz-bubble]')), { timeout: 30000 });
    await shot('64-lens');
  });

  it('shares a quotation as a picture with a link free of tracking', async () => {
    clearPicked('.png');
    const target = await openTab('/hedef', 'Hedef Yazısı');
    // Tracking is removed before a page is asked for, so the page puts it back itself.
    await paneRead(target.label, `history.replaceState(null, '', '/hedef?utm_source=bulten')`);
    await sleep(800);
    await paneRead(target.label, `getSelection().selectAllChildren(document.querySelector('article p'))`);
    await palette('Temiz paylaş');
    await $('[data-testid="share-link"]').waitForExist({ timeout: 10000 });
    assert.equal(await text('[data-testid="share-link"]'), `${site.url}hedef`);
    await $('img[alt^="Alıntı:"]').waitForExist({ timeout: 10000 });
    await shot('65-share');
    await click('button=Görseli kaydet');
    await until('saved', () => existsSync(join(PICK_DIR, 'Hedef Yazısı.png')), { timeout: 10000 });
    assert.equal(readFileSync(join(PICK_DIR, 'Hedef Yazısı.png')).subarray(1, 4).toString(), 'PNG');
    await click('button=Kapat');
  });
});
