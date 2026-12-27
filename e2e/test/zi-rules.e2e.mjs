// Faz 7 on the real engine: plain focus, own rules per site and a site kept dark.
import assert from 'node:assert/strict';
import { paneRead, session, shot, tool, typeAddress, until, visiblePanes } from './helpers.mjs';
import { startSite } from './server.mjs';

const $ = (selector) => session.browser.$(selector);

const openTab = async (url) => {
  const opener = await $('[aria-label="Yeni sekme"]:not([role="tab"])');
  await opener.waitForClickable({ timeout: 10000 });
  await opener.click();
  await typeAddress(url);
  return until(`${url} loaded`, async () => (await visiblePanes()).find((v) => v.url === url && v.title), { timeout: 30000, interval: 300 });
};
const look = async (view) =>
  JSON.parse(
    await paneRead(
      view.label,
      `JSON.stringify({ related: getComputedStyle(document.getElementById('related')).display,
        color: getComputedStyle(document.getElementById('own')).color, ran: document.documentElement.dataset.kural || '' })`,
    ),
  );
const seen = (view, what, ok) => until(what, async () => ok(await look(view)), { timeout: 10000, interval: 300 });
const flip = async (label) => {
  const toggle = await $(`//aside//div[normalize-space(text())="${label}"]/../../button[@role="switch"]`);
  await toggle.waitForEnabled({ timeout: 8000 });
  await toggle.scrollIntoView({ block: 'center' });
  await toggle.click();
};
const write = async (label, text) => {
  // A filled box adds its text to the label's, hence the prefix.
  const box = await $(`//label[starts-with(normalize-space(),"${label}")]/textarea`);
  await box.waitForExist({ timeout: 8000 });
  await box.scrollIntoView({ block: 'center' });
  if (text) return box.setValue(text);
  // Emptied by hand: the driver's own clearing tells the interface nothing.
  await box.click();
  await session.browser.keys(['Control', 'a']);
  await session.browser.keys(['Backspace']);
};

describe('KUZGUN desktop — site rules', function () {
  let site;
  // Test builds give the local name the focus rule of a video site.
  const page = () => `${site.url.replace('127.0.0.1', 'localhost')}akis`;

  before(async () => (site = await startSite()));
  after(() => site.close());

  it('hides the recommendations with plain focus and brings them back', async () => {
    const view = await openTab(page());
    await seen(view, 'shown', (l) => l.related === 'block');
    await tool('Sayfa araçları');
    await flip('Sade odak');
    await seen(view, 'hidden', (l) => l.related === 'none');
    await flip('Sade odak');
    await seen(view, 'back', (l) => l.related === 'block');
    await $('[aria-label="Paneli kapat"]').click();
  });

  it('runs the own CSS and JavaScript on that site only, until they are removed', async () => {
    await openTab(page());
    await tool('Sayfa araçları');
    await write('Kendi CSS’iniz', '#own { color: rgb(1, 2, 3) }');
    await write('Kendi JavaScript’iniz', 'document.documentElement.dataset.kural = location.hostname;');
    await $('//aside//button[normalize-space()="Kuralları kaydet"]').click();
    await $('[aria-label="Paneli kapat"]').click();

    const again = await openTab(page());
    await seen(again, 'both applied on load', (l) => l.color === 'rgb(1, 2, 3)' && l.ran === 'localhost');
    const other = await openTab(`${site.url}akis`);
    const elsewhere = await look(other);
    assert.equal(elsewhere.color, 'rgb(17, 17, 17)');
    assert.equal(elsewhere.ran, '', 'the script stays on its site');

    await openTab(page());
    await tool('Sayfa araçları');
    await write('Kendi CSS’iniz', '');
    await write('Kendi JavaScript’iniz', '');
    await $('//aside//button[normalize-space()="Kuralları kaydet"]').click();
    await $('[aria-label="Paneli kapat"]').click();
    const clean = await openTab(page());
    await seen(clean, 'gone', (l) => l.color === 'rgb(17, 17, 17)' && l.ran === '');
  });

  it('keeps a site dark when asked', async () => {
    await openTab(page());
    await tool('Sayfa araçları');
    await flip('Her zaman koyu');
    await $('[aria-label="Paneli kapat"]').click();
    await openTab(page());
    await new Promise((r) => setTimeout(r, 1500));
    await shot('koyu-site'); // the engine paints dark; computed styles do not change
    await tool('Sayfa araçları');
    await flip('Her zaman koyu');
    await $('[aria-label="Paneli kapat"]').click();
  });
});
