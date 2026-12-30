// The scenes of the new tab as Windows shows them, and what each of them costs beside the same page without one:
//   node scripts/review-atmosphere.mjs <dark|light> <output folder> [exe] [--measure]
// --measure needs an otherwise idle computer: about a minute for all of them, on an optimised build if the numbers are to mean anything.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT, sleep, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';
import { compositeContrast } from './composite-contrast.mjs';

const args = process.argv.slice(2).filter((a) => a !== '--measure');
const measuring = process.argv.includes('--measure');
const look = args[0] === 'light' ? 'light' : 'dark';
const output = resolve(args[1] || join(ROOT, 'shots', 'atmosphere', look));
mkdirSync(output, { recursive: true });
const SCENES = ['Kapalı', 'Kar', 'Yağmur', 'Sonbahar', 'Sakura', 'Ateş böcekleri', 'Aurora', 'Okyanus', 'Akşam Koyu', 'Sis', 'Yıldızlar', 'Gün ışığı'];
const ps = (script, ...rest) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', script), ...rest], { encoding: 'utf8' });
const mode = look === 'light' ? 'light' : 'obsidian';

const app = await startStandalone('Synthetic-Layout!740', { name: `atmosphere-${look}`, ...(args[2] ? { program: resolve(args[2]) } : {}) });
const rows = [];
try {
  for (const [title, url] of [['Vikipedi', 'https://tr.wikipedia.org/'], ['GitHub', 'https://github.com/'], ['Mozilla', 'https://www.mozilla.org/']]) await app.call('vault_add_bookmark', { title, url, folder: '' });
  const { data } = await app.call('vault_snapshot');
  await app.call('vault_update_theme', { theme: { ...data.theme, mode } });
  await app.call('shell_theme', { mode, light: look === 'light' });
  await app.call('vault_update_settings', { settings: { ...data.settings, capture_guard: false } });
  await app.restart();
  await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  // Only a window in front may move: this copy is told that it is, whatever else is open.
  await app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const names = await (async () => {
    await app.click('[aria-label="Sayfayı düzenle"]');
    return app.evaluate(`[...document.querySelectorAll('[role=radiogroup][aria-label="Ortam"] label')].map((l) => l.textContent.trim())`);
  })();
  if (names.join() !== SCENES.join()) console.error('the names on screen:', names.join(', '));
  for (const [i, name] of names.entries()) {
    if (!(await app.evaluate(`!!document.querySelector('[role=radiogroup][aria-label="Ortam"]')`))) await app.click('[aria-label="Sayfayı düzenle"]');
    await app.evaluate(`[...document.querySelectorAll('[role=radiogroup][aria-label="Ortam"] label')][${i}].querySelector('input').click()`);
    if (i === 1) {
      await sleep(400);
      ps('shot-windows.ps1', '-ProcessId', String(app.pids()[0]), '-Out', join(output, '00-secim.png'));
    }
    await app.click('[aria-label="Sayfayı düzenle"]');
    await until('the editor closed', () => app.evaluate(`!document.querySelector('[role=radiogroup][aria-label="Ortam"]')`));
    await app.evaluate('document.activeElement?.blur()');
    await sleep(name === 'Kar' ? 6000 : 2500);
    ps('shot-windows.ps1', '-ProcessId', String(app.pids()[0]), '-Out', join(output, `${String(i).padStart(2, '0')}-${name.toLocaleLowerCase('tr').replaceAll(' ', '-')}.png`));
    if (!measuring) {
      // Things move: the words are held against two moments, and the weaker one counts.
      const words = [...(await compositeContrast(app)), ...(await sleep(700), await compositeContrast(app))].sort((a, b) => a.ratio / a.need - b.ratio / b.need);
      rows.push({ name, words: words.length / 2, weakest: words[0], low: words.filter((w) => w.ratio < w.need) });
      console.log(name, words[0].ratio, `"${words[0].text}"`, words[0].ratio < words[0].need ? 'LOW' : '');
      continue;
    }
    const frames = app.evaluate(`new Promise((done) => { const gaps = []; let last = performance.now(); const from = last; const tick = (now) => { gaps.push(now - last); last = now; now - from < 2500 ? requestAnimationFrame(tick) : done(gaps); }; requestAnimationFrame(tick); })`);
    const gaps = (await frames).slice(1).sort((a, b) => a - b);
    // The frame watcher above keeps the page drawing; processor, memory and card are read without it.
    const tree = JSON.parse(ps('sample-tree.ps1', '-RootId', String(app.pids()[0]), '-IntervalMs', '2500'));
    const before = new Map(tree.before.map((p) => [p.id, p.cpuMs]));
    const cpu = tree.after.reduce((n, p) => n + p.cpuMs - (before.get(p.id) ?? p.cpuMs), 0) / tree.elapsedMs / tree.logicalCpu;
    const gpu = Number(ps('gpu.ps1', '-Ids', tree.after.map((p) => p.id).join(',')).replace(',', '.'));
    const row = { name, cpu: +(cpu * 100).toFixed(2), gpu, mb: Math.round(tree.after.reduce((n, p) => n + p.privateWS, 0) / 1048576), median: +gaps[Math.floor(gaps.length / 2)].toFixed(1), p95: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1) };
    rows.push(row);
    console.log(JSON.stringify(row));
  }
} finally {
  if (rows.length) writeFileSync(join(output, measuring ? 'olcum.json' : 'kontrast.json'), JSON.stringify(rows, null, 1));
  app.stop();
}
