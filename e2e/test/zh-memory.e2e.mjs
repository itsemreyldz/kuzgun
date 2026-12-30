// Faz 6 on the real engine: keeping pages, finding them again, and comparing a saved copy.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { unlock } from './hooks.mjs';
import { invoke, paneRead, session, shot, tool, typeAddress, until, visiblePanes, RUN } from './helpers.mjs';
import { startSite } from './server.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const $ = (selector) => session.browser.$(selector);

const onPage = (url) =>
  until(`${url} loaded`, async () => (await visiblePanes()).find((v) => v.url === url && v.title), { timeout: 30000, interval: 300 });
const openTab = async (url, button = 'Yeni sekme') => {
  const opener = await $(`[aria-label="${button}"]`);
  await opener.waitForClickable({ timeout: 10000 });
  await opener.click();
  await typeAddress(url);
  return onPage(url);
};
const closePanel = async () => {
  await $('[aria-label="Paneli kapat"]').click();
  await $('aside').waitForExist({ reverse: true, timeout: 5000 });
};

/** Every file of the page memory under the test profile. */
const memoryFiles = () =>
  readdirSync(RUN, { recursive: true })
    .map(String)
    .filter((path) => /[\\/]recall[\\/][0-9a-f]{32}\.bin$/.test(path))
    .map((path) => readFileSync(join(RUN, path)));

describe('KUZGUN desktop — local memory', function () {
  let site;
  const article = () => `${site.url}yazi`;
  const found = async (question) => (await invoke('recall_search', { text: question, utcOffsetMin: 0 })).hits.map((h) => h.url);

  before(async () => (site = await startSite()));
  after(() => site.close());

  it('keeps nothing until switched on, then keeps what is read, but not private or password pages', async () => {
    await openTab(article());
    await sleep(3500);
    assert.equal(await invoke('recall_count'), 0, 'off by default');

    await tool('Yerel hafıza');
    const toggle = await $('//aside//button[@role="switch"]');
    await toggle.waitForClickable({ timeout: 8000 });
    await toggle.click();
    await until('switched on', async () => (await toggle.getAttribute('aria-checked')) === 'true');
    await closePanel();

    await openTab(article());
    await until('kept', async () => (await invoke('recall_count')) === 1, { timeout: 20000, interval: 500 });
    await openTab(`${site.url}yazi-gizli`, 'Yeni gizli sekme');
    await openTab(`${site.url}yazi-parola`);
    await sleep(4000);
    assert.equal(await invoke('recall_count'), 1, 'the private and the password page were left out');
    assert.deepEqual(await found('zencefilli'), []);
    assert.deepEqual(await found('kakuleli'), []);

    const files = memoryFiles();
    assert.equal(files.length, 1);
    assert.ok(!files[0].includes('portafiltre') && !files[0].includes('Demleme'), 'unreadable on disk');
  });

  it('finds a page from an everyday question, also after locking', async () => {
    await tool('Yerel hafıza');
    const box = await $('//label[normalize-space()="Okuduklarınızda arayın"]/../input');
    await box.waitForDisplayed({ timeout: 8000 });
    await box.setValue('bugün okuduğum portafiltre yazısı');
    await $('button=Ara').click();
    await $('button=Demleme Notları').waitForDisplayed({ timeout: 10000 });
    await shot('hafiza');
    await closePanel();
    assert.deepEqual(await found('dün portafiltre'), [], 'it was not read yesterday');

    await $('[aria-label="Kasayı kilitle"]').click();
    await unlock(PASSWORD);
    assert.deepEqual(await found('ogutme ayari'), [article()]);
  });

  it('keeps no copy and no note of a page in a private tab', async () => {
    const page = await openTab(article(), 'Yeni gizli sekme');
    const before = (await invoke('bag_list')).length;
    // Not even when the interface is passed by.
    const refused = await invoke('bag_save', { pane: page.label.replace(/^pane-/, '') }).then(() => null, (e) => e);
    assert.match(String(refused?.message), /a private page is not kept/);
    assert.equal((await invoke('bag_list')).length, before);
    await tool('Çevrimdışı çanta');
    const save = await $('//aside//button[normalize-space()="Bu sayfayı çantaya kaydet"]');
    await save.waitForDisplayed({ timeout: 8000 });
    assert.equal(await save.isEnabled(), false);
    await $('//aside//p[normalize-space()="Gizli sekmeden kalıcı kayıt yapılmaz."]').waitForDisplayed({ timeout: 5000 });
    await closePanel();
  });

  it('compares a saved copy with the page as it is now', async () => {
    const page = await openTab(article());
    await invoke('bag_save', { pane: page.label.replace(/^pane-/, '') });
    site.story.news = 'Paket fiyatı 80 TL olarak güncellendi.';
    await paneRead(page.label, '(setTimeout(() => location.reload(), 50), true)');
    await until('new text', async () => (await paneRead(page.label, 'document.body.innerText')).includes('80 TL'), { timeout: 20000, interval: 300 });

    await tool('Çevrimdışı çanta');
    const compare = await $('//aside//button[normalize-space()="Karşılaştır"]');
    await compare.waitForClickable({ timeout: 10000 });
    await compare.click();
    const added = await $('li[data-change="added"]');
    await added.waitForDisplayed({ timeout: 10000 });
    assert.match(await added.getText(), /80 TL/);
    assert.match(await $('li[data-change="removed"]').getText(), /120 TL/);
    await shot('karsilastir');
    await $('button=Kapat').click();
    await closePanel();
  });

  it('reads the words of a PDF on the web, and ranks by meaning with the user’s own model', async () => {
    const pdf = `${site.url}belge.pdf`;
    await openTab(pdf).catch(() => {}); // the viewer may give the tab no title
    await until('the PDF is kept', async () => (await found('cezvede telvesiyle')).includes(pdf), { timeout: 30000, interval: 500 });
    assert.deepEqual(await found('espresso'), [], 'no page says it');

    const before = (await invoke('vault_snapshot')).data.local;
    await invoke('local_config_set', { config: { ...before, ai_endpoint: site.url, ai_embed_model: 'deneme-gomme' } });
    await invoke('history_remove', { url: article() });
    await openTab(article());
    await until('kept with its vector', async () => (await found('espresso')).includes(article()), { timeout: 30000, interval: 500 });
    assert.equal((await invoke('recall_search', { text: 'espresso', utcOffsetMin: 0 })).semantic, true);
    await invoke('local_config_set', { config: before });
  });

  it('forgets a page that leaves the history, and everything on request', async () => {
    await invoke('history_remove', { url: article() });
    assert.deepEqual(await found('portafiltre'), []);
    assert.equal(memoryFiles().length, 1, 'only the PDF is left');

    await openTab(article());
    await until('kept again', async () => (await invoke('recall_count')) === 2, { timeout: 20000, interval: 500 });
    await tool('Yerel hafıza');
    const erase = await $('button=Hafızayı sil');
    await erase.waitForClickable({ timeout: 8000 });
    await erase.click();
    await $('button=Evet, hepsini sil').click();
    await until('erased', () => memoryFiles().length === 0, { timeout: 10000 });
    await closePanel();
  });
});
