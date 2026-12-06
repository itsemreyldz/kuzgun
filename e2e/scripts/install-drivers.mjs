// Installs what the suite needs: tauri-driver (cargo) and the msedgedriver that matches the
// machine's WebView2 runtime *exactly* (a different build is rejected at session start).
import { execFileSync, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '..', 'drivers');
mkdirSync(dir, { recursive: true });

function webview2Version() {
  const keys = [
    'HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKLM\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKCU\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
  ];
  for (const k of keys) {
    const r = spawnSync('reg', ['query', k, '/v', 'pv'], { encoding: 'utf8' });
    const m = /pv\s+REG_SZ\s+([\d.]+)/.exec(r.stdout ?? '');
    if (m) return m[1];
  }
  throw new Error('WebView2 runtime not found');
}

const version = webview2Version();
const exe = join(dir, 'msedgedriver.exe');
const have = existsSync(exe) ? spawnSync(exe, ['--version'], { encoding: 'utf8' }).stdout : '';
if (have.includes(version)) {
  console.log(`msedgedriver ${version} already installed`);
} else {
  const zip = join(dir, 'edgedriver.zip');
  const url = `https://msedgedriver.microsoft.com/${version}/edgedriver_win64.zip`;
  console.log(`downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(zip));
  execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Force '${zip}' '${dir}'`], { stdio: 'inherit' });
  rmSync(zip);
}
console.log(execFileSync(exe, ['--version'], { encoding: 'utf8' }).trim());

const td = spawnSync('tauri-driver', ['--help'], { encoding: 'utf8', shell: true });
if (td.status === 0) console.log('tauri-driver present');
else {
  console.log('installing tauri-driver (cargo install tauri-driver --locked)');
  execFileSync('cargo', ['install', 'tauri-driver', '--locked'], { stdio: 'inherit' });
}
