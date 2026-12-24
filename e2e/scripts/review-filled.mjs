// The screens that only show their shape with something in them: history, bookmarks, tabs of
// several sites, menus, the palette, the vertical and the one-line layout, an error page.
// Synthetic portable copy only; no page outside this machine is opened.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from '../test/helpers.mjs';
import { lookAudit } from './look-audit.mjs';
import { startSite } from '../test/server.mjs';
import { connect, startStandalone } from '../test/standalone.mjs';

const output = join(ROOT, 'shots', 'filled');
mkdirSync(output, { recursive: true });
const PASSWORD = 'Synthetic-Layout!740';
const SITES = [
  ['https://tr.wikipedia.org/wiki/Kuzgun', 'Kuzgun – Vikipedi'],
  ['https://github.com/rust-lang/rust', 'rust-lang/rust'],
  ['https://news.ycombinator.com/', 'Hacker News'],
  ['https://www.mozilla.org/', 'Mozilla'],
  ['https://developer.mozilla.org/docs/Web/CSS', 'CSS: Cascading Style Sheets | MDN'],
  ['https://www.trtworld.com/', 'TRT World'],
  ['https://eksisozluk.com/', 'Ekşi Sözlük'],
  ['https://docs.rs/tauri', 'tauri - Rust'],
];
const only = process.argv.slice(2);
const site = await startSite();
const app = await startStandalone(PASSWORD, { name: 'filled-review' });
const key = (name, ctrlKey = true, shiftKey = false) =>
  app.evaluate(`window.dispatchEvent(new KeyboardEvent("keydown",${JSON.stringify({ key: name, ctrlKey, shiftKey, bubbles: true, cancelable: true })}))`);
const save = async (from, name) => {
  const image = (await from.send('Page.captureScreenshot', { format: 'png' })).result?.data;
  if (image) writeFileSync(join(output, `${name}.png`), Buffer.from(image, 'base64'));
  else console.log('no picture', name);
};
const audit = lookAudit();
const shot = async (name, wait = 450) => {
  await sleep(wait);
  await audit.check(app, name);
  await save(app, name);
};
/** The window a menu or the palette is drawn in. */
async function popup(name) {
  const port = readFileSync(join(app.data, 'webview', 'EBWebView', 'DevToolsActivePort'), 'utf8').split('\n')[0].trim();
  const page = await until('popup page', async () => {
    const all = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    for (const t of all.filter((x) => x.type === 'page' && x.url.includes('tauri.localhost'))) {
      const found = await connect(t.webSocketDebuggerUrl);
      if (await found.evaluate("!!window.__KZ_POPUP__ && !!document.querySelector('[role=menu],[role=combobox]')")) return found;
      found.close();
    }
    return null;
  });
  await sleep(500);
  await save(page, name);
  await audit.check(page, name);
  page.close();
}
const settings = async (patch) => {
  const snap = await app.call('vault_snapshot');
  await app.call('vault_update_settings', { settings: { ...snap.data.settings, ...patch } });
};
try {
  for (const [url, title] of SITES) await app.call('history_record', { url, title });
  for (const [url, title] of SITES.slice(0, 4)) await app.call('vault_add_bookmark', { title, url, folder: '' });
  for (const mode of ['obsidian', 'light']) {
    if (only.length && !only.includes(mode)) continue;
    const snap = await app.call('vault_snapshot');
    await app.call('vault_update_theme', { theme: { ...snap.data.theme, mode } });
    await settings({ vertical_tabs: false, compact_bar: false, bookmarks_bar: false });
    await app.call('shell_theme', { mode, light: mode === 'light' });
    await app.restart();
    await app.waitFor('#address-bar');
    await shot(`${mode}-start`, 900);
    await key('h');
    await app.waitFor('[data-testid="history-page"] li');
    await shot(`${mode}-history`);
    await app.type('#address-bar', site.url);
    await app.enter();
    await sleep(1500);
    await key('t');
    await app.type('#address-bar', 'mo');
    await shot(`${mode}-suggest`);
    await key('b');
    await app.waitFor('aside[role=dialog]');
    await shot(`${mode}-bookmarks`);
    await app.click('aside [aria-label="Kart görünümü"]');
    await shot(`${mode}-bookmark-cards`);
    await key('Escape', false);
    await app.click('[aria-label="Diğer araçlar"]');
    await popup(`${mode}-menu`);
    await app.call('popup_close').catch(() => {});
    await key('Escape', false);
    await sleep(300);
    await key('k');
    await popup(`${mode}-palette`);
    await app.call('popup_close').catch(() => {});
    await sleep(300);
    await app.click('[aria-label="Tüm sekmeleri göster"]');
    await app.waitFor('[role=dialog] [role=option]');
    await shot(`${mode}-overview`);
    await key('Escape', false);
    await app.type('#address-bar', 'https://yok.invalid/');
    await app.enter();
    await app.waitFor('[data-testid="error-page"]', 20000);
    await shot(`${mode}-error`);
    await settings({ vertical_tabs: true, bookmarks_bar: true });
    await app.restart();
    await key('t');
    await key(',');
    await app.type('#address-bar', site.url);
    await app.enter();
    await shot(`${mode}-vertical`, 1500);
    await settings({ vertical_tabs: false, compact_bar: true });
    await app.restart();
    await key('t');
    await shot(`${mode}-oneline`, 700);
  }
  if (audit.report()) process.exitCode = 1;
} finally {
  app.stop();
  await site.close();
}
