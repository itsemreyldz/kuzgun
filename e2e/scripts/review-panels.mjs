// Every tool panel behind the "Diğer araçlar" menu, the drawers of the toolbar and the shield of a
// real page, pictured in one look per run: node review-panels.mjs <obsidian|light>
// Synthetic portable copy only; no page outside this machine is opened.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pickInMore, ROOT, sleep, until } from '../test/helpers.mjs';
import { lookAudit } from './look-audit.mjs';
import { startSite } from '../test/server.mjs';
import { startStandalone } from '../test/standalone.mjs';

const mode = process.argv[2] === 'light' ? 'light' : 'obsidian';
const output = join(ROOT, 'shots', 'panels');
mkdirSync(output, { recursive: true });
const TOOLS = ['Tema Stüdyosu', 'Sayfa araçları', 'Sayfayı özetle', 'Okuma görünümü', 'Yerel yardımcı', 'Sayfa ajanı', 'Medya ve sesli dinle', 'Sepet', 'Çevrimdışı çanta', 'Yerel hafıza', 'Çalışma tuvali', 'Stüdyo', 'Sistem Durumu', 'Takip ve makrolar', 'Dosya istasyonu', 'Komut halkası', 'QR ile aktar', 'Cihaz Eşitleme', 'Eklentiler'];
const site = await startSite();
const app = await startStandalone('Synthetic-Layout!740', { name: `panels-${mode}` });
const popupRead = (script) => app.call('e2e_popup_read', { script });
const wide = [];
const audit = lookAudit();
const shot = async (name) => {
  await sleep(700);
  await audit.check(app, name);
  const over = await app.evaluate(`(() => { const box = document.querySelector('aside[role=dialog], aside[aria-label], [role=dialog]'); return box ? [...box.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === 'visible' && e.clientWidth > 0).length : 0; })()`);
  if (over) wide.push(`${name}:${over}`);
  const image = (await app.send('Page.captureScreenshot', { format: 'png' })).result?.data;
  writeFileSync(join(output, `${mode}-${name}.png`), Buffer.from(image, 'base64'));
};
const escape = () => app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
try {
  const snap = await app.call('vault_snapshot');
  await app.call('vault_update_theme', { theme: { ...snap.data.theme, mode } });
  await app.call('shell_theme', { mode, light: mode === 'light' });
  await app.restart();
  await app.type('#address-bar', site.url);
  await app.enter();
  await sleep(1500);
  await app.click('[data-protecting]');
  await shot('kalkan');
  await escape();
  await app.click('[aria-label^="Parolalar"]');
  await shot('parolalar');
  await escape();
  let n = 0;
  for (const name of TOOLS) {
    await until('the menu is gone', async () => !(await app.call('e2e_views')).some((v) => v.label === 'popup'), { timeout: 8000 });
    await sleep(400);
    await app.click('[aria-label="Diğer araçlar"]');
    await pickInMore(name, popupRead);
    await shot(`${String(++n).padStart(2, '0')}-${name.replace(/\s+/g, '-')}`);
    await escape();
    await sleep(150);
    await app.evaluate(`document.querySelector('aside [aria-label="Kapat"], [role=dialog] [aria-label="Kapat"]')?.click()`);
    // Own pages open as tabs: go back to the page for the next tool.
    await app.evaluate(`[...document.querySelectorAll('[role=tab][data-tab]')].find((t) => t.getAttribute('aria-label').startsWith('Kuzgun Test'))?.click()`);
  }
  if (audit.report()) process.exitCode = 1;
  console.log(mode, 'panels', n, 'too wide', wide.join(' ') || 'none');
} finally {
  app.stop();
  await site.close();
}
