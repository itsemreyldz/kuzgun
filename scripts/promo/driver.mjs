// Small helpers that drive KUZGUN's own screen like a calm person would: typing letter by letter,
// pausing so a viewer can read. Everything goes through the real interface of the app.
import { pickInPopup } from '../../e2e/test/helpers.mjs';

export const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2'; // the demo vault's throwaway password
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const KEYS = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
};

export function driver(app) {
  const api = {
    app,
    sleep,
    /** Letter by letter into a field. */
    async typeSlow(selector, text, delay = 70) {
      await app.waitFor(selector);
      await app.evaluate(`(() => { const e = ${selector.startsWith('//') ? `document.evaluate(${JSON.stringify(selector)}, document, null, 9, null).singleNodeValue` : `document.querySelector(${JSON.stringify(selector)})`}; e.focus(); e.select?.(); })()`);
      for (const ch of text) {
        await app.send('Input.insertText', { text: ch });
        await sleep(delay);
      }
    },
    async key(name) {
      const k = KEYS[name];
      await app.send('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', ...k });
      await app.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
    },
    /** Type an address in the bar and go. */
    async go(address, { wait = 0.8 } = {}) {
      await app.click('#address-bar');
      await api.typeSlow('#address-bar', address, 55);
      await sleep(300);
      await api.key('Enter');
      await sleep(wait * 1000);
    },
    /** An entry of the "Diğer araçlar" menu. */
    async tool(name) {
      await app.click('[aria-label="Diğer araçlar"]');
      // The menu floats in a window of its own.
      await pickInPopup(name, (script) => app.call('e2e_popup_read', { script }));
    },
    /** Close every tab but the first, so each scene starts clean. */
    async tidy() {
      for (let i = 0; i < 8; i++) {
        const n = await app.evaluate(`document.querySelectorAll('[aria-label$="sekmesini kapat"]').length`);
        if (n <= 1) break;
        await app.evaluate(`document.querySelectorAll('[aria-label$="sekmesini kapat"]')[document.querySelectorAll('[aria-label$="sekmesini kapat"]').length - 1].click()`);
        await sleep(250);
      }
      await api.key('Escape');
    },
    /** Changes one invisible pixel in a corner so that the window sends a frame to the recorder. */
    async nudge() {
      await app.evaluate(`(() => { let e = document.getElementById('kz-nudge'); if (!e) { e = document.createElement('div'); e.id = 'kz-nudge'; e.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;z-index:99999;pointer-events:none'; document.body.appendChild(e); } e.style.background = e.style.background === 'rgb(9, 9, 11)' ? 'rgb(11, 11, 14)' : 'rgb(9, 9, 11)'; })()`).catch(() => {});
    },
    text: (selector) => app.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`),
    /** Wait until `check` (an expression run in the screen) is truthy. */
    async until(check, timeout = 20000) {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        if (await app.evaluate(check).catch(() => false)) return true;
        await sleep(200);
      }
      throw new Error(`timed out waiting for: ${check}`);
    },
  };
  return api;
}
