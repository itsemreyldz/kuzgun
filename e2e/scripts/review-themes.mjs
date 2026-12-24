// The twelve looks, each worn by the real window: node review-themes.mjs [output folder]
// Synthetic portable copy only; no page outside this machine is opened.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

const output = process.argv[2] ?? join(ROOT, 'shots', 'themes');
mkdirSync(output, { recursive: true });
/** Adaptive takes its tone from the wallpaper, so it is shown with one. */
const LOOKS = [
  ['light', 'porcelain', 'porselen'], ['light', 'glacier', 'buzul'], ['light', 'lavender', 'lavanta'], ['light', 'champagne', 'şampanya'], ['light', 'rose_quartz', 'pembe-kuvars'],
  ['dark', 'graphite', 'grafit'], ['dark', 'midnight', 'gece-yarısı'], ['dark', 'ocean', 'okyanus'], ['dark', 'forest', 'orman'], ['dark', 'obsidian', 'obsidyen'], ['dark', 'titanium', 'titanyum'],
  ['light', 'adaptive', 'uyarlanan-açık', 'lykia'], ['dark', 'adaptive', 'uyarlanan-koyu', 'lykia'],
];

const app = await startStandalone('Synthetic-Layout!740', { name: 'themes', port: 0 });
try {
  const { data } = await app.call('vault_snapshot');
  await app.call('vault_update_settings', { settings: { ...data.settings, capture_guard: false } });
  let n = 0;
  for (const [side, preset, name, wallpaper = ''] of LOOKS) {
    const mode = side === 'light' ? 'light' : 'obsidian';
    await app.call('vault_update_theme', { theme: { ...data.theme, mode, accent_auto: true, [side === 'light' ? 'light_preset' : 'preset']: preset, wallpaper: { ...data.theme.wallpaper, id: wallpaper } } });
    await app.restart();
    await app.waitFor('#address-bar');
    if (!wallpaper) {
      // The settings page shows more of a palette than an empty start page: controls, trays, a chosen row.
      await app.type('#address-bar', 'kuzgun://settings');
      await app.enter();
      await app.waitFor('[data-testid=settings]');
    }
    await sleep(900);
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(output, `${String(++n).padStart(2, '0')}-${name}.png`)], { stdio: 'pipe' });
  }
  console.log(`${n} pictures in ${output}`);
} finally {
  app.stop();
}
