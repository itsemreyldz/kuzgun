// The interface at every size and scale a screen gives it, down to the smallest window: is anything a person must press
// or read outside the window, or cut off where nothing scrolls to it? A fault is planted first; a check that misses it fails.
//   node scripts/review-sizes.mjs [tr,de,ru] [folder for pictures of the smallest window] [exe]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sleep } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

const [langs = 'tr,de,ru', out, program] = process.argv.slice(2);
const PASSWORD = 'Synthetic-Size!3110';
const SCREENS = [[1280, 720], [1366, 768], [1600, 900], [1920, 1080], [2560, 1440], [3840, 2160]];
const SCALES = [1, 1.25, 1.5, 1.75, 2];
/** In the units the interface counts in, each once: whole screens and their halves, never under the smallest window. */
const sizes = new Map([['640x480@1', [640, 480, 1]]]);
for (const [w, h] of SCREENS) for (const k of SCALES) for (const part of [1, 2]) {
  const at = [Math.max(640, Math.round(w / k / part)), Math.max(480, Math.round(h / k)), k];
  sizes.set(`${at[0]}x${at[1]}`, at);
}

const CHECK = `(() => {
  const found = new Set(), name = (e) => (e.getAttribute('aria-label') || e.innerText || e.className || e.tagName).toString().trim().replace(/\\s+/g, ' ').slice(0, 60);
  if (document.documentElement.scrollWidth > innerWidth + 1) found.add('the page is wider than the window');
  for (const e of document.querySelectorAll('button, a[href], input, select, textarea, [role=tab], [role=switch], h1, h2, h3, p, label, dt, dd')) {
    if (e.closest('[aria-hidden=true], .sr-only, [inert]') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    let across = true, down = true;
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const c = getComputedStyle(p), b = p.getBoundingClientRect();
      if (/auto|scroll/.test(c.overflowX)) across = false;
      else if (across && /hidden|clip/.test(c.overflowX) && (r.right > b.right + 2 || r.left < b.left - 2)) { found.add('cut: ' + name(e)); break; }
      if (/auto|scroll/.test(c.overflowY)) down = false;
      else if (down && /hidden|clip/.test(c.overflowY) && (r.bottom > b.bottom + 2 || r.top < b.top - 2)) { found.add('cut below: ' + name(e)); break; }
      if (c.position === 'fixed') break;
    }
    if (across && (r.right > innerWidth + 1 || r.left < -1)) found.add('outside: ' + name(e));
    if (down && (r.bottom > innerHeight + 1 || r.top < -1)) found.add('below the window: ' + name(e));
    if (e.matches('select') && e.selectedOptions[0]) {
      const c = getComputedStyle(e), pen = (window.kzPen ??= document.createElement('canvas').getContext('2d'));
      pen.font = c.font;
      if (pen.measureText(e.selectedOptions[0].text).width > e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) + 1) found.add('choice cut: ' + e.selectedOptions[0].text);
    }
    if (e.matches('button, [role=tab]') && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== 'visible' && !e.querySelector('.truncate') && !e.title) found.add('text cut in: ' + name(e));
  }
  return [...found].slice(0, 8);
})()`;

const app = await startStandalone(PASSWORD, { name: 'sizes', program: program && resolve(program) });
if (out) mkdirSync(out, { recursive: true });
/** Start again and open the vault by the form itself: its button speaks the language under review. */
const again = async (lang, look) => {
  await app.restart(undefined, { open: false });
  await app.waitFor('input[type=password]');
  await sleep(500);
  if (look) await review(lang, 'lock');
  await app.type('input[type=password]', PASSWORD);
  await app.enter();
  await app.waitFor('#address-bar', 90000);
};
const key = (code, more = {}) => app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ key: code, bubbles: true, cancelable: true, ...more })}))`);
const size = ([width, height, deviceScaleFactor]) => app.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
let looked = 0;
const faults = new Map();
const review = async (lang, place) => {
  for (const [name, at] of sizes) {
    await size(at);
    await sleep(70);
    looked++;
    for (const fault of await app.evaluate(CHECK)) {
      const row = `${lang}, ${place}: ${fault}`;
      faults.set(row, [...(faults.get(row) ?? []), name]);
    }
    if (out && name === '640x480@1') {
      const shot = await app.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, `${lang}-${place}.png`), Buffer.from(shot.data ?? shot.result.data, 'base64'));
    }
  }
  await app.send('Emulation.clearDeviceMetricsOverride', {});
};
try {
  await app.restart();
  await app.waitFor('#address-bar');
  await app.evaluate(`document.body.append(Object.assign(document.createElement('button'), { id: 'planted', textContent: 'planted', style: 'position:fixed;left:calc(100vw - 40px);top:200px;width:120px;height:30px' }))`);
  if (!(await app.evaluate(CHECK)).some((f) => f.includes('planted'))) throw new Error('the check does not see a planted fault');
  await app.evaluate(`document.getElementById('planted').remove()`);
  for (const lang of langs.split(',')) {
    await app.call('lang_set', { lang });
    for (const rows of [false, true]) {
      const { data } = await app.call('vault_snapshot');
      await app.call('vault_update_settings', { settings: { ...data.settings, language: lang, compact_bar: !rows, show_status_bar: rows } });
      await again(lang, rows);
      const said = await app.evaluate('document.documentElement.lang');
      if (said !== lang) throw new Error(`the interface speaks ${said}, not ${lang}`);
      await review(lang, rows ? 'new tab, two rows' : 'new tab');
      if (rows) continue;
      for (const page of ['settings', 'history', 'downloads']) {
        await app.type('#address-bar', `kuzgun://${page}`);
        await app.enter();
        await sleep(600);
        await review(lang, page);
      }
      await app.click('[data-protecting]');
      await sleep(300);
      await review(lang, 'shield');
      await app.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
      for (let n = 0; n < 9; n++) await key('t', { ctrlKey: true });
      await sleep(500);
      await review(lang, 'twelve tabs');
    }
  }
} finally {
  app.stop();
}
for (const [row, at] of faults) console.log(`${row}   (${at.length}: ${at.slice(0, 5).join(' ')})`);
console.log(`${looked} views at ${sizes.size} sizes, ${faults.size} fault(s)`);
process.exit(faults.size ? 1 : 0);
