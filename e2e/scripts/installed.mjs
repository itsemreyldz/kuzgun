// Installs, drives, upgrades and removes a renamed twin of KUZGUN, then says what was left behind.
//   node scripts/installed.mjs <setup.exe | .msi> <new folder for logs> [window]
// KUZGUN_TWIN_OLD=<setup of an earlier version's twin> is installed first, and this one goes over it: a real update of the files.
// Everything but installing, opening and removing needs the test commands (a twin built with the e2e feature):
// a production build lets nobody attach to it. "window" is the short run for a production twin.
// The twin has its own name, program file and identifier, so a real KUZGUN on this computer is never touched;
// this script refuses any other installer. The one file it saves goes to the real Downloads folder and is deleted.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { sleep, until } from '../test/helpers.mjs';
import { FILE_BODY, startSite } from '../test/server.mjs';
import { connect } from '../test/standalone.mjs';

const NAME = 'KUZGUN Kurulum Testi';
const PROGRAM = 'kuzgun-kurulum-testi.exe';
// Another number for another twin: what an earlier one left behind is not touched.
const DATA = `com.kuzgun.installtest${process.env.KUZGUN_TWIN ?? ''}`;
// The twin ties a file ending and a class of its own. One made with the real names takes them from the real KUZGUN when
// it is removed: that happened, and vault files no longer opened by a double click.
const ENDING = '.kuzgun-vault-testi';
const CLASS = `${NAME} Vault`;
const PASSWORD = 'Synthetic-Install!740';
const PORT = 9347;

const [installer, logs] = process.argv.slice(2, 4).map((p) => resolve(p));
const windowOnly = process.argv[4] === 'window';
assert.ok(basename(installer).startsWith(NAME), 'only the renamed twin may be installed by this script');
assert.ok(!existsSync(logs), 'expected a new folder');
mkdirSync(logs, { recursive: true });
const msi = installer.endsWith('.msi');
const dataDirs = [join(process.env.APPDATA, DATA), join(process.env.LOCALAPPDATA, DATA)];
for (const dir of dataDirs) assert.ok(!existsSync(dir), `left from an earlier run: ${dir}`);

const ps = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();
const entry = () => {
  const found = ps(
    `Get-ItemProperty 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object DisplayName -eq '${NAME}' | Select-Object DisplayVersion,InstallLocation,UninstallString,PSChildName | ConvertTo-Json -Compress`,
  );
  return found ? JSON.parse(found) : null;
};
const shortcuts = () =>
  ps(
    `$s = New-Object -ComObject WScript.Shell; 'Programs','CommonPrograms','DesktopDirectory','CommonDesktopDirectory' | ForEach-Object { Get-ChildItem ([Environment]::GetFolderPath($_)) -Recurse -Filter '${NAME}*.lnk' -ErrorAction SilentlyContinue } | ForEach-Object FullName`,
  )
    .split(/\r?\n/)
    .filter(Boolean);
/** What Windows opens a file with: the class of its ending and that class's command, in both places it can stand. */
const tied = (ending, name) =>
  ps(
    `foreach ($h in 'HKCU','HKLM') { $c = (Get-ItemProperty -LiteralPath "\${h}:\\Software\\Classes\\${ending}" -ErrorAction SilentlyContinue).'(default)'; $o = (Get-ItemProperty -LiteralPath "\${h}:\\Software\\Classes\\${name}\\shell\\open\\command" -ErrorAction SilentlyContinue).'(default)'; "$h|$(Test-Path -LiteralPath "\${h}:\\Software\\Classes\\${ending}")|$c|$o" }; exit 0`,
  );
const real = tied('.kuzgun-vault', 'KUZGUN Vault');
const run = (file, args) => {
  const r = spawnSync(file, args, { stdio: 'ignore', timeout: 120000, windowsVerbatimArguments: true });
  assert.equal(r.status, 0, `${basename(file)} ${args.join(' ')} ended with ${r.status}`);
};
const say = (text) => console.log(text);

const folder = join(logs, 'program');
const older = process.env.KUZGUN_TWIN_OLD && resolve(process.env.KUZGUN_TWIN_OLD);
assert.ok(!older || (basename(older).startsWith(NAME) && older.endsWith('.msi') === msi), 'the older setup is a twin of the same kind');
const install = (installer) =>
  msi
    ? run('msiexec.exe', ['/i', `"${installer}"`, '/qn', '/norestart', '/l*v', `"${join(logs, 'install.log')}"`])
    : run(installer, ['/S', '/CurrentUser', `/D=${folder}`]);

const pids = (exe) =>
  ps(`Get-Process '${PROGRAM.replace('.exe', '')}' -ErrorAction SilentlyContinue | Where-Object Path -eq '${exe}' | ForEach-Object Id; exit 0`).split(/\s+/).filter(Boolean).map(Number);
const stop = async (exe) => {
  pids(exe).forEach((pid) => process.kill(pid));
  await until('program closed', () => !pids(exe).length, { timeout: 15000 });
  await sleep(1500);
};
async function start(exe) {
  const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` };
  delete env.KUZGUN_PORTABLE;
  spawn(exe, [], { stdio: 'ignore', env });
  const targets = async () => (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).filter((t) => t.type === 'page');
  const ui = await until('interface', async () => (await targets().catch(() => [])).find((t) => t.url.includes('tauri.localhost')), { timeout: 30000, interval: 300 });
  const shell = await connect(ui.webSocketDebuggerUrl);
  await sleep(1500);
  const call = (cmd, args = {}) =>
    shell.evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).catch((e) => { throw new Error(e?.message ?? JSON.stringify(e)); })`);
  const page = async (url) => {
    await call('panes_sync', { panes: [{ id: 'installed', url, private: false, rect: { x: 0, y: 84, w: 1000, h: 600 } }] });
    const target = await until('page', async () => (await targets()).find((t) => t.url === url), { timeout: 20000 });
    return connect(target.webSocketDebuggerUrl);
  };
  return { shell, call, page };
}

const site = await startSite();
let exe;
let saved;
try {
  install(older ?? installer);
  const first = await until('uninstall entry', entry, { timeout: 20000 });
  exe = msi ? join(process.env.ProgramFiles, NAME, PROGRAM) : join(folder, PROGRAM);
  assert.ok(existsSync(exe), `program file at ${exe}`);
  assert.equal(tied('.kuzgun-vault', 'KUZGUN Vault'), real, 'this twin ties the vault files of the real KUZGUN to itself: give it an ending of its own');
  if (!msi) assert.ok(tied(ENDING, CLASS).includes(`HKCU|True|${CLASS}|"${exe}" "%1"`), `a vault file opens with it: ${tied(ENDING, CLASS)}`);
  say(`installed ${first.DisplayVersion}, ${shortcuts().length} shortcuts`);

  if (windowOnly) {
    spawn(exe, [], { stdio: 'ignore' });
    const title = () => ps(`Get-Process '${PROGRAM.replace('.exe', '')}' -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | ForEach-Object { "$($_.MainWindowTitle)|$($_.Responding)" }`);
    assert.equal(await until('window', title, { timeout: 30000 }), 'KUZGUN Lykia|True');
    say('window opens and answers');
    await sleep(3000);
    assert.equal(pids(exe).length, 1, 'still running');
  } else {
  let app = await start(exe);
  await app.call('vault_create', { password: PASSWORD });
  assert.ok(existsSync(dataDirs[0]), 'the vault lives in the user profile, not beside the program');
  assert.ok(!existsSync(join(dirname(exe), 'KuzgunData')), 'an installed copy is not portable');

  const page = await app.page(site.url + 'second');
  await until('page ready', () => page.evaluate('document.readyState === "complete" && location.pathname === "/second"'));
  await sleep(800); // A click during the first load would be part of that load, not a download.
  await page.send('Runtime.evaluate', { expression: 'location.href = "/file"', userGesture: true });
  const item = await until('download', async () => (await app.call('downloads_list')).find((d) => d.state === 'ready'), { timeout: 30000 });
  const real = ps(`(New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path`);
  assert.ok(!existsSync(join(real, item.file_name)), 'nothing reaches the Downloads folder before "Kaydet"');
  saved = await app.call('download_save', { id: item.id });
  assert.equal(dirname(saved).toLowerCase(), real.toLowerCase());
  assert.deepEqual(readFileSync(saved), Buffer.from(FILE_BODY));
  say('download saved whole into the real Downloads folder');
  app.shell.close();
  await stop(exe);

  install(installer); // The same version over itself: the path an update takes, with the vault in place.
  app = await start(exe);
  await app.call('vault_unlock', { password: PASSWORD });
  if (older) assert.notEqual(entry().DisplayVersion, first.DisplayVersion, 'another version is installed now');
  say(`vault opens after installing ${entry().DisplayVersion} over ${first.DisplayVersion}`);
  // The same installation without a password: only an installed copy may offer it.
  await app.call('usage_to_standard', { password: PASSWORD });
  app.shell.close();
  await stop(exe);
  install(installer);
  app = await start(exe);
  await until('the browser, without being asked', () => app.shell.evaluate(`!!document.querySelector('#address-bar')`), { timeout: 20000 });
  assert.deepEqual(await app.call('usage_status'), { mode: 'standard', offered: true, has_password: true, has_code: false });
  say('in Standart use it opens by itself after installing over it');
  const guests = join(dataDirs[1], 'guest'); // it does not roam with the account
  const known = pids(exe);
  await app.call('guest_start');
  await until('a guest session', () => existsSync(guests) && readdirSync(guests).length === 1 && pids(exe).length > known.length, { timeout: 20000 });
  await sleep(4000);
  await stop(exe);
  app = await start(exe);
  await until('what the guest left is gone', () => !existsSync(guests) || !readdirSync(guests).length, { timeout: 20000 });
  say('a guest session runs beside it, and one that was cut off is cleared at the next start');
  app.shell.close();
  await stop(exe);
  }
} finally {
  if (exe) await stop(exe).catch(() => {});
  if (saved) rmSync(saved, { force: true });
  await site.close();
  const left = entry();
  if (left) {
    if (msi) run('msiexec.exe', ['/x', left.PSChildName, '/qn', '/norestart', '/l*v', `"${join(logs, 'remove.log')}"`]);
    else run(left.UninstallString.replace(/^"|"$/g, ''), ['/S']);
    await until('uninstall entry gone', () => !entry(), { timeout: 60000, interval: 1000 });
    await sleep(2000);
  }
}
assert.ok(!existsSync(exe), 'program file removed');
assert.deepEqual(shortcuts(), [], 'shortcuts removed');
assert.equal(tied('.kuzgun-vault', 'KUZGUN Vault'), real, 'the vault files of the real KUZGUN are tied as before');
const leftTied = tied(ENDING, CLASS);
say(`removed; program folder ${existsSync(dirname(exe)) ? 'left behind' : 'gone'}, vault ${existsSync(dataDirs[0]) ? 'kept for the user' : 'gone'}`);
for (const dir of dataDirs) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
// The installer keeps the last folder there for a later installation, as it does for every product.
ps(`Remove-Item 'HKCU:\\Software\\kuzgun\\${NAME}' -Recurse -ErrorAction SilentlyContinue; exit 0`);
assert.ok(!/True/.test(leftTied), `its file ending is still tied to a class that is gone: ${leftTied}`);
