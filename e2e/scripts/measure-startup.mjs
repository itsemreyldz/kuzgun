// Measures how long KUZGUN takes from process start to its first screen.
// A developer tool, not a test: it prints numbers. Needs a release build with the test feature:
//   cargo build --release -p kuzgun-desktop --features custom-protocol,e2e
//   node scripts/measure-startup.mjs [runs] ["--extra --switches"]
import { spawn, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from '../test/standalone.mjs';
import { ROOT, sleep } from '../test/helpers.mjs';

const runs = Number(process.argv[2] ?? 5);
// Extra engine switches to try, e.g. "--in-process-gpu" (the test build passes them on).
const extra = process.argv[3] ?? '';
const dir = join(ROOT, 'run', 'startup-timing');
const exe = join(dir, 'kuzgun-desktop.exe');
const port = 9377;
const stop = () => execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process kuzgun-desktop -ErrorAction SilentlyContinue | Where-Object Path -eq '${exe}' | Stop-Process -Force; exit 0`]);

const rows = [];
for (let n = 0; n < runs; n++) {
  stop();
  await sleep(1500);
  // Run 1 is a first launch (no profile yet); the rest start with the profile the first one made.
  if (n === 0) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(ROOT, '..', 'target', 'release', 'kuzgun-desktop.exe'), exe);
  }
  const started = performance.now();
  spawn(exe, [], { stdio: 'ignore', env: { ...process.env, KUZGUN_PORTABLE: '1', KUZGUN_E2E_SECOND_INSTANCE: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} ${extra}` } });
  let target = null;
  while (!target && performance.now() - started < 30000) {
    target = (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => [])).find((t) => t.type === 'page' && t.url.includes('tauri.localhost'));
    if (!target) await sleep(10);
  }
  const found = performance.now() - started;
  const page = await connect(target.webSocketDebuggerUrl);
  let drawn = null;
  while (drawn === null && performance.now() - started < 30000) {
    // The first run has no vault yet (a welcome that fades in); later ones show the lock screen.
    const ask = n === 0 ? 'document.body.innerText.trim().length > 20' : 'Boolean(document.querySelector("input[type=password]"))';
    if (await page.evaluate(ask).catch(() => false)) drawn = performance.now() - started;
    else await sleep(10);
  }
  // The first run makes a vault, so the next ones open at the lock screen.
  if (n === 0) await page.evaluate(`window.__TAURI_INTERNALS__.invoke('vault_create', { password: 'Zq7!mTr-4Vx#Lw9pRb2' })`);
  rows.push({ window: found, ready: drawn });
  console.log(`run ${n + 1}: window's page found at ${found.toFixed(0)} ms, the first screen drawn at ${drawn?.toFixed(0)} ms`);
  page.close();
  stop();
}
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const warm = rows.slice(1);
console.log(`first launch: first screen at ${rows[0].ready.toFixed(0)} ms; later launches (median of ${warm.length}): page found ${median(warm.map((r) => r.window)).toFixed(0)} ms, first screen ${median(warm.map((r) => r.ready)).toFixed(0)} ms`);
