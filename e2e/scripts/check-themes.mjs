// Each of the twelve looks in the real window: seen before it is kept, taken back, kept, and still there after a restart; then
// the contrast of every word on the new tab over two different pictures, measured on the finished picture.
//   node scripts/check-themes.mjs <light|dark> <output folder>
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT, sleep, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';
import { compositeContrast } from './composite-contrast.mjs';

const side = process.argv[2] === 'light' ? 'light' : 'dark';
const output = resolve(process.argv[3] ?? join(ROOT, 'shots', 'theme-checks'));
mkdirSync(output, { recursive: true });
const LOOKS = {
  light: [['porcelain', 'Porselen'], ['glacier', 'Buzul'], ['lavender', 'Lavanta'], ['champagne', 'Şampanya'], ['rose_quartz', 'Pembe kuvars'], ['adaptive', 'Uyumlu']],
  dark: [['graphite', 'Grafit'], ['midnight', 'Gece yarısı'], ['ocean', 'Okyanus'], ['forest', 'Orman'], ['obsidian', 'Obsidyen'], ['titanium', 'Titanyum'], ['adaptive', 'Uyumlu']],
}[side];
const PICTURES = side === 'light' ? ['lykia', 'landscape'] : ['lykia', 'aurora'];
const key = side === 'light' ? 'light_preset' : 'preset';
const mode = side === 'light' ? 'light' : 'obsidian';

const app = await startStandalone('Synthetic-Layout!740', { name: `check-themes-${side}` });
const report = [];
const worn = () => app.evaluate(`(() => { const s = getComputedStyle(document.documentElement); return [...document.documentElement.style].filter((p) => p.startsWith('--')).map((p) => p + s.getPropertyValue(p)).join(';'); })()`);
const kept = async () => (await app.call('vault_snapshot')).data.theme;
const pick = (name) => app.evaluate(`(() => { const l = [...document.querySelectorAll('[role=dialog] label')].find((e) => e.querySelector('.kz-swatch-tile') && e.textContent.trim() === ${JSON.stringify(name)}); l.querySelector('input').click(); return true; })()`);
const press = (name) => app.click(`//*[@role="dialog"]//button[normalize-space()="${name}"]`);
const wear = async (theme) => (await app.call('vault_update_theme', { theme }), await app.restart(), await app.waitFor('[data-testid=start-page]'), await sleep(500));
try {
  for (const [title, url] of [['Vikipedi', 'https://tr.wikipedia.org/'], ['GitHub', 'https://github.com/'], ['Mozilla', 'https://www.mozilla.org/']]) await app.call('vault_add_bookmark', { title, url, folder: '' });
  const { data } = await app.call('vault_snapshot');
  await app.call('vault_update_settings', { settings: { ...data.settings, capture_guard: false } });
  await wear({ ...data.theme, mode, accent_auto: true, [key]: LOOKS[1][0], wallpaper: { ...data.theme.wallpaper, id: PICTURES[0] } });
  for (const [id, name] of LOOKS) {
    const row = { id, name, side };
    await app.type('#address-bar', 'kuzgun://settings');
    await app.enter();
    await app.click('//button[normalize-space()="Stüdyoyu aç"]');
    await app.waitFor('[role=dialog]');
    const [before, was] = [await worn(), (await kept())[key]];
    await pick(name);
    await until('preview', async () => (await worn()) !== before);
    row.previewed = (await kept())[key] === was;
    const now = await worn();
    await press('Geri al');
    row.takenBack = await until('taken back', async () => (await worn()) === before);
    await pick(name);
    await press('Kaydet');
    row.kept = await until('kept', async () => (await kept())[key] === id);
    row.contrast = {};
    for (const picture of PICTURES) {
      await wear({ ...(await kept()), wallpaper: { ...data.theme.wallpaper, id: picture } });
      if (picture === PICTURES[0]) row.reopened = (await kept())[key] === id && (id === 'adaptive' || (await worn()) === now);
      const words = await compositeContrast(app);
      row.contrast[picture] = { words: words.length, weakest: words[0], low: words.filter((w) => w.ratio < w.need) };
      execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(output, `${side}-${id}-${picture}.png`)], { stdio: 'pipe' });
    }
    report.push(row);
    const low = Object.values(row.contrast).flatMap((c) => c.low);
    console.log(id, JSON.stringify({ previewed: row.previewed, takenBack: row.takenBack, kept: row.kept, reopened: row.reopened }), Object.entries(row.contrast).map(([p, c]) => `${p}: ${c.words} words, weakest ${c.weakest.ratio} "${c.weakest.text}"`).join(' · '), low.length ? `LOW ${JSON.stringify(low)}` : '');
  }
} finally {
  app.stop();
  writeFileSync(join(output, `${side}.json`), JSON.stringify(report, null, 1));
}
