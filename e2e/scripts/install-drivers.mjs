// Installs what the suite needs: tauri-driver (cargo) and the msedgedriver that matches the
// machine's WebView2 runtime (the suite refuses to start with a driver of another major version).
import { execFileSync, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { webview2Version } from './webview2.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '..', 'drivers');
mkdirSync(dir, { recursive: true });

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
