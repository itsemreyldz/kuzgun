// Faz 8 on the real app: the agent, a saved workflow and the night researcher,
// against a stand-in model server on this computer. Runs after the other suites.
import assert from 'node:assert/strict';
import { invoke, paneRead, session, shot, text, tool, typeAddress, until, visiblePanes } from './helpers.mjs';
import { startSite } from './server.mjs';

const $ = (selector) => session.browser.$(selector);
const click = async (selector) => {
  const el = await $(selector);
  await el.waitForClickable({ timeout: 10000 });
  await el.click();
};
const press = (name) => click(`//aside//button[normalize-space()="${name}"]`);
const type = async (selector, value) => {
  const field = await $(selector);
  await field.waitForDisplayed({ timeout: 10000 });
  await field.setValue(value);
};
const card = () => $('[role="alertdialog"]');
const asked = async (pattern) => until(`asked ${pattern}`, async () => (await card().isExisting()) && pattern.test(await text('[role="alertdialog"]')), { timeout: 30000 });

let site;
const shop = () => visiblePanes().then((all) => all.find((v) => v.url.includes('/siparis')));
const openShop = async () => {
  await click('[aria-label="Yeni sekme"]:not([role="tab"])');
  await typeAddress(`${site.url}siparis`);
  return until('the shop loaded', async () => (await shop())?.title === 'Sipariş Sayfası' && shop(), { timeout: 30000 });
};

describe('KUZGUN desktop — agent, workflows and researcher', function () {
  before(async () => {
    site = await startSite();
    const { data } = await invoke('vault_snapshot');
    await invoke('local_config_set', { config: { ...data.local, ai_endpoint: site.url, ai_model: '' } });
  });
  after(() => site?.close());

  it('reads on its own but presses only after a yes', async () => {
    const page = await openShop();
    await tool('Sayfa ajanı');
    await type('//aside//textarea', 'Fiyatları topla ve sipariş ver');
    await press('Başlat');

    await asked(/Sipariş ver/);
    await shot('ajan-onay');
    await press('Reddet');
    assert.equal(await paneRead(page.label, 'document.title'), 'Sipariş Sayfası', 'refused: nothing was pressed');

    await asked(/Sipariş ver/);
    await press('İzin ver');
    await until('the answer', async () => /Sipariş işi bitti/.test(await text('[data-testid="agent-answer"]')), { timeout: 30000 });
    assert.equal(await paneRead(page.label, 'document.title'), 'Sipariş 1', 'pressed exactly once');
    assert.match(await text('aside table'), /Çay90 TL/);

    // Neither the password box nor anything from it ever reached the model.
    const sent = site.asked.filter((a) => a.path === '/v1/chat/completions').map((a) => a.body).join();
    assert.ok(sent.includes('Sipariş ver') && !sent.includes('Parola'), 'the password box was not listed');
    await click('[aria-label="Paneli kapat"]');
  });

  it('keeps a workflow, reorders its steps and runs it with a yes before each change', async () => {
    const page = await shop();
    await tool('Sayfa ajanı');
    await press('Akışlar');
    await type('//aside//input[@aria-label="Akışın adı"]', 'Not yaz ve sipariş ver');
    const step = async (index, kind) => {
      await press('Adım ekle');
      await (await $(`//aside//select[@aria-label="${index}. adımın türü"]`)).selectByVisibleText(kind);
    };
    await step(1, 'Öğeye bas');
    await type('(//aside//input[@aria-label="Öğenin adı"])[1]', 'Sipariş ver');
    await step(2, 'Kutuya yaz');
    await type('//aside//input[@aria-label="Kutunun adı"]', 'Not');
    await type('//aside//input[@aria-label="Yazılacak metin"]', 'kapıya bırakın');
    await click('(//aside//button[@aria-label="Yukarı taşı"])[2]');
    await press('Kaydet');
    const saved = await until('saved', async () => (await invoke('workflows_list')).find((f) => f.name === 'Not yaz ve sipariş ver'));
    assert.deepEqual(saved.steps.map((s) => s.kind), ['fill', 'click']);

    await press('Çalıştır');
    await asked(/kapıya bırakın/);
    await press('İzin ver');
    await asked(/Sipariş ver/);
    await press('İzin ver');
    await until('finished', async () => (await $('[data-testid="flow-result"]').isExisting()), { timeout: 30000 });
    assert.equal(await paneRead(page.label, 'document.getElementById("not").value'), 'kapıya bırakın');
    assert.equal(await paneRead(page.label, 'document.title'), 'Sipariş 2');
  });

  it('researches a topic by itself and lists the sources under the report', async () => {
    await press('Araştırma');
    await press('Konu ekle');
    await type('//aside//input[@aria-label="Konunun adı"]', 'Çay');
    await type('//aside//textarea[@aria-label="Soru"]', 'Çay kaç lira?');
    await type('//aside//textarea[@aria-label="Kaynak adresleri"]', `${site.url}cay-haberi`);
    await press('Kaydet');
    // The end-to-end build counts the computer as idle, so the thread runs at once.
    const report = await until('a report by itself', async () => (await invoke('research_list')).reports[0], { timeout: 30000 });
    assert.equal(report.text, 'Çay 90 lira oldu [1].');
    assert.deepEqual(report.sources, [{ title: 'Çay haberi', url: `${site.url}cay-haberi` }]);
    await until('shown', async () => /Çay 90 lira oldu[\s\S]*Çay haberi/.test(await text('aside article')), { timeout: 20000 });
    await shot('arastirma');

    await press('Şimdi araştır');
    await until('a second report', async () => (await invoke('research_list')).reports.length === 2, { timeout: 30000 });
    assert.ok(!(await invoke('vault_snapshot')).data.reports?.length, 'reports stay out of the vault view');

    // Switched off again so that no later run starts one.
    await click('//aside//button[@role="switch"]');
    await until('off', async () => !(await invoke('research_list')).topics[0].enabled);
    await click('[aria-label="Paneli kapat"]');
  });
});
