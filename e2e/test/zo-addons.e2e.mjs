// The built-in add-ons in the real window: off until asked, then working on real pages.
// Leaks and the market ask the internet and the tunnel needs its own profile folder:
// those are covered by unit tests and zn-tunnel.
import assert from 'node:assert/strict';
import { session, shot, sleep, typeAddress, until, visiblePanes } from './helpers.mjs';
import { startSite } from './server.mjs';

const $ = (selector) => session.browser.$(selector);
let site;
const local = () => site.url.replace('127.0.0.1', 'localhost');

const press = async (selector) => {
  const element = await $(selector);
  await element.waitForClickable({ timeout: 10000 });
  await element.click();
};
const button = (text) => press(`//aside//button[normalize-space()="${text}"]`);
const panel = async () => {
  await press('[aria-label="Komut paleti"]');
  const input = await $('[role="combobox"][aria-controls="palette-list"]');
  await input.waitForDisplayed({ timeout: 5000 });
  await input.setValue('Yerleşik eklentiler');
  await session.browser.keys('Enter');
  const back = await $('//aside//button[normalize-space()="Tüm eklentiler"]');
  if (await back.isExisting()) await back.click();
  await $('[data-testid="addon-list"]').waitForDisplayed({ timeout: 10000 });
};
const toggle = (name) => `//ul[@data-testid="addon-list"]//div[normalize-space(text())="${name}"]/../../button[@role="switch"]`;
const use = async (name) => {
  await panel();
  const flip = await $(toggle(name));
  if ((await flip.getAttribute('aria-checked')) !== 'true') await flip.click();
  await button(`Aç: ${name}`);
};
const close = () => press('[aria-label="Paneli kapat"]');
const visit = async (path) => {
  await typeAddress(`${local()}${path}`);
  return until(`${path} loaded`, async () => (await visiblePanes()).find((v) => v.url.endsWith(path) && v.title), { timeout: 30000, interval: 300 });
};
const textOf = async (selector) => (await $(selector)).getText();

describe('KUZGUN desktop — built-in add-ons', function () {
  before(async () => (site = await startSite()));
  after(() => site.close());

  it('starts with every add-on off', async () => {
    await panel();
    const states = await session.browser.execute(() => [...document.querySelectorAll('[data-testid="addon-list"] [role="switch"]')].map((s) => s.getAttribute('aria-checked')));
    assert.equal(states.length, 10);
    assert.deepEqual([...new Set(states)], ['false']);
    await close();
  });

  it('cites a page and keeps it in the bibliography', async () => {
    await visit('makale');
    await use('Kaynakça üreteci');
    await button('Bu sayfadan kaynak çıkar');
    await until('a citation', async () => (await textOf('[data-testid="citation"]')).includes('Uzun Makale'));
    await button('Kaynakçaya ekle');
    await until('kept', async () => (await textOf('aside')).includes('KAYNAKÇA • 1'));
    await close();
  });

  it('reads the page’s type and lets a colour be picked from its picture', async () => {
    await visit('makale');
    await use('Tasarımcı aracı');
    await button('Yazı ve renkleri oku');
    await until('fonts listed', async () => (await textOf('aside')).includes('16px'));
    await button('Görüntüde ölç ve renk al');
    const picture = await $('[data-testid="page-picture"]');
    await picture.waitForDisplayed({ timeout: 15000 });
    // The picture is drawn from a data: address, which the window's own rules must allow.
    await until('drawn', () => session.browser.execute(() => document.querySelector('[data-testid="page-picture"]').width > 300), { timeout: 15000 });
    // The page’s own colour, not the monitor’s rendering of it: the box is #ffccaa.
    await session.browser.execute(() => {
      const c = document.querySelector('[data-testid="page-picture"]');
      const r = c.getBoundingClientRect();
      const scale = r.width / c.width;
      c.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + (c.width - 120 * devicePixelRatio) * scale, clientY: r.top + 100 * devicePixelRatio * scale }));
    });
    await until('the box’s colour', async () => (await textOf('[role="dialog"][aria-modal="true"]')).includes('#FFCCAA'));
    await shot('tasarim');
    await session.browser.keys('Escape');
    await close();
  });

  it('reads a feed and marks what was opened', async () => {
    await use('Akış okuyucu');
    await (await $('//aside//label[normalize-space()="Akış adresi (RSS veya Atom)"]/../input')).setValue(`${local()}akis.xml`);
    await button('Akış ekle');
    await sleep(1500);
    await button('Yenile');
    await press('//ul[@aria-label="Başlıklar"]//button[contains(., "İkinci haber")]');
    await until('opened in a tab', async () => (await visiblePanes()).some((v) => v.url.endsWith('/second')), { timeout: 30000, interval: 300 });
    await close();
  });

  it('closes the chosen site while focusing and opens it again afterwards', async () => {
    await use('Derin odak');
    await (await $('//aside//textarea')).setValue('localhost');
    await button('Odağı başlat');
    await (await $('[data-testid="focus-running"]')).waitForDisplayed({ timeout: 10000 });
    await close();
    await typeAddress(`${local()}akis`);
    await (await $('[data-testid="error-page"]')).waitForDisplayed({ timeout: 15000 });
    assert.ok(!(await visiblePanes()).some((v) => v.url.endsWith('/akis')), 'no page behind the warning');
    await press('//button[normalize-space()="Odağı bitir ve aç"]');
    await until('open again', async () => (await visiblePanes()).some((v) => v.url.endsWith('/akis') && v.title), { timeout: 30000, interval: 300 });
  });

  it('switches them off again', async () => {
    await panel();
    for (const name of ['Derin odak', 'Akış okuyucu', 'Tasarımcı aracı', 'Kaynakça üreteci']) {
      await press(toggle(name));
      await until(`${name} off`, async () => (await (await $(toggle(name))).getAttribute('aria-checked')) === 'false');
    }
    await close();
  });
});
