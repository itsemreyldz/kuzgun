// What happens on screen in each clip. Every step is a real action in the real app; the pauses are
// there so a viewer can read. `ctx.site` is the demo site, `ctx.model` the stand-in model server
// (the agent's answers in the AI clips come from it: the captions say so).
import { PASSWORD } from './driver.mjs';

const sheet = (legend) => `//fieldset[legend[normalize-space()="${legend}"]]`;

export const scenes = {
  /** The lock screen, the master password, the browser. */
  async unlock(d) {
    await d.app.click('[aria-label="Kasayı kilitle"]');
    await d.sleep(1800);
    await d.typeSlow('//label[normalize-space()="Ana parola"]/../input', PASSWORD, 90);
    await d.sleep(500);
    await d.app.click('//button[normalize-space()="Kasayı aç"]');
    await d.app.waitFor('[data-testid="browser"]', 90000);
    await d.sleep(2200);
  },

  /** The start page, then a news page that tries to track the visit. */
  async browse(d, { site }) {
    await d.sleep(1500);
    await d.go(site.url);
    await d.until(`[...document.querySelectorAll('[role="tab"]')].some((t) => t.textContent.includes('Kuzgun'))`);
    await d.sleep(3500);
  },

  /** What the Shield did on this page, and the per-site wipe. */
  async shield(d) {
    await d.app.click('[aria-label="Kalkan denetimi"]');
    await d.sleep(3200);
    const toggle = `//div[@role="dialog" and @aria-label="Kalkan denetimi"]//div[starts-with(normalize-space(text()), "Sekme kapanınca")]/../../button[@role="switch"]`;
    await d.app.click(toggle);
    await d.sleep(2600);
    await d.key('Escape');
    await d.sleep(600);
  },

  /** The live list of what was blocked. */
  async xray(d) {
    await d.tool('X-Ray aç/kapat');
    await d.app.waitFor('aside[aria-label^="X-Ray"]');
    await d.sleep(4500);
    await d.app.click('aside[aria-label^="X-Ray"] header button');
    await d.sleep(500);
  },

  /** Two pages side by side. */
  async split(d, { site }) {
    await d.app.click('[aria-label="Yeni sekme"]');
    await d.sleep(600);
    await d.go(`${site.url}rehber`);
    await d.sleep(1800);
    await d.app.click('[aria-label="Bölünmüş görünüm"]');
    await d.app.waitFor('[data-testid="pane-split"]');
    await d.sleep(3800);
    await d.app.click('[aria-label="Bölünmüş görünüm"]');
    await d.until(`!document.querySelector('[data-testid="pane-split"]')`);
    await d.tidy();
  },

  /** The command palette finds a tool by a few letters. */
  async palette(d) {
    await d.app.click('[aria-label="Komut paleti"]');
    await d.sleep(900);
    await d.typeSlow('input[aria-label^="Sekme, yer imi"]', 'tuval', 120);
    await d.sleep(2200);
    await d.key('Escape');
    await d.sleep(500);
  },

  /** A board with a live page and a note. */
  async canvas(d, { site }) {
    await d.tool('Çalışma tuvali');
    const board = (text) => `//section[@data-testid="canvas"]//button[normalize-space()="${text}"]`;
    await d.app.click(board('Yeni pano'));
    await d.sleep(900);
    await d.app.click(board('Web kartı'));
    await d.typeSlow('//input[@aria-label="Kartın adresi"]', `${site.url}rehber`, 40);
    await d.key('Enter');
    await d.sleep(3000);
    await d.app.click(board('Not kartı'));
    await d.typeSlow('//textarea[@aria-label="Not metni"]', 'Kuzgunlar alet kullanır', 80);
    await d.sleep(2200);
    await d.tidy();
  },

  /** The page agent reads freely and asks before it presses anything. */
  async agent(d, { site }) {
    await d.app.click('[aria-label="Yeni sekme"]');
    await d.sleep(600);
    await d.go(`${site.url}siparis`);
    await d.until(`[...document.querySelectorAll('[role="tab"]')].some((t) => t.textContent.includes('Sipariş'))`);
    await d.sleep(1200);
    await d.tool('Sayfa ajanı');
    await d.typeSlow('//aside//textarea', 'Fiyatları topla ve sipariş ver', 55);
    await d.sleep(500);
    await d.app.click('//aside//button[normalize-space()="Başlat"]');
    for (let i = 0; i < 2; i++) {
      await d.until(`!!document.querySelector('[role="alertdialog"]')`, 40000);
      await d.sleep(2600);
      // The first question is refused (nothing is pressed); the second is allowed.
      await d.app.click(`//aside//button[normalize-space()="${i === 0 ? 'Reddet' : 'İzin ver'}"]`);
      await d.sleep(900);
    }
    await d.until(`/Sipariş işi bitti/.test(document.querySelector('[data-testid="agent-answer"]')?.textContent ?? '')`, 40000);
    await d.sleep(3000);
    await d.app.click('[aria-label="Paneli kapat"]');
    await d.tidy();
  },

  /** The settings card that says what quick unlock accepts. */
  async fingerprint(d) {
    await d.go('kuzgun://settings');
    await d.app.waitFor('[data-testid="settings"]', 30000);
    await d.sleep(800);
    await d.typeSlow('input[aria-label="Ayarlarda ara"]', 'parmak', 110);
    await d.sleep(4200);
    await d.tidy();
  },

  /** What the browser is using, honestly measured. */
  async health(d) {
    await d.go('kuzgun://health');
    await d.sleep(4500);
    await d.tidy();
  },

  /** The look of the whole interface is the user's. */
  async theme(d) {
    await d.app.click('[aria-label="Tema Stüdyosu"]');
    await d.sleep(1800);
    await d.app.click(`${sheet('Hazır renkler')}//button[2]`);
    await d.sleep(2200);
    await d.app.click(`${sheet('Hazır renkler')}//button[3]`);
    await d.sleep(2200);
    await d.key('Escape');
    await d.sleep(400);
  },
};
