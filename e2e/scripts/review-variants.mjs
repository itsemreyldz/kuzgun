// The three ways the first screens could look, in the same window with the same content, side by side:
//   node scripts/review-variants.mjs <output folder>
//   1 plain graphite/porcelain, no picture · 2 glass over the coast, the bar takes its tone · 3 no motion, no transparency
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT, sleep, until } from '../test/helpers.mjs';
import { startSite } from '../test/server.mjs';
import { startStandalone } from '../test/standalone.mjs';

const output = resolve(process.argv[2] || join(ROOT, 'shots', 'variants'));
mkdirSync(output, { recursive: true });
const shot = (pid, name) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(pid), '-Out', join(output, `${name}.png`)], { stdio: 'pipe' });
const VARIANTS = {
  '1-sade': { theme: { site_tint: false }, picture: '' },
  '2-kiyi-cam': { theme: { site_tint: true, tone: 'wallpaper' }, picture: 'lykia' },
  '3-erisilebilir': { theme: { site_tint: false, motion: 'off', glass_opacity: 0.95, glass_blur: 0, text_size: 110 }, picture: '', system: ['prefers-reduced-motion', 'prefers-reduced-transparency'] },
};
const site = await startSite();
const app = await startStandalone('Synthetic-Layout!740', { name: 'variants' });
const report = [];
try {
  for (const [title, url] of [['Vikipedi', 'https://tr.wikipedia.org/'], ['GitHub', 'https://github.com/'], ['Mozilla', 'https://www.mozilla.org/'], ['Rust', 'https://doc.rust-lang.org/'], ['MDN', 'https://developer.mozilla.org/']]) await app.call('vault_add_bookmark', { title, url, folder: '' });
  for (const look of ['light', 'dark']) {
    const mode = look === 'light' ? 'light' : 'obsidian';
    for (const [name, v] of Object.entries(VARIANTS)) {
      const { data } = await app.call('vault_snapshot');
      await app.call('vault_update_theme', { theme: { ...data.theme, ...v.theme, mode, wallpaper: { ...data.theme.wallpaper, id: v.picture } } });
      await app.call('shell_theme', { mode, light: look === 'light' });
      await app.call('vault_update_settings', { settings: { ...data.settings, capture_guard: false } });
      const began = Date.now();
      await app.restart();
      if (v.system) await app.send('Emulation.setEmulatedMedia', { features: v.system.map((name) => ({ name, value: 'reduce' })) });
      await app.waitFor('.kz-search');
      report.push({ look, name, ready: Date.now() - began });
      await sleep(1000);
      shot(app.pids()[0], `${look}-${name}-yeni-sekme`);
      await app.type('#address-bar', `${site.url}makale`);
      await app.enter();
      await until('the page', async () => (await app.call('e2e_views')).some((w) => w.visible && w.label.startsWith('pane-')), { timeout: 20000 });
      await sleep(900);
      shot(app.pids()[0], `${look}-${name}-canli`);
    }
  }
} finally {
  app.stop();
  await site.close();
}
writeFileSync(join(output, 'olcum.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report));
