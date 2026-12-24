// Root hooks: start tauri-driver (which starts msedgedriver), open a WebdriverIO session on a fresh
// portable copy of the app, and tear everything down afterwards.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { remote } from 'webdriverio';
import { webview2Version } from '../scripts/webview2.mjs';
import { invoke, programUnderTest, ROOT, session, shot, sleep, typeAddress, until, views, RUN } from './helpers.mjs';
import { openSites } from './server.mjs';

const RUN_DIR = RUN;
/** This run holds only files that start copies of their own: no WebDriver session is opened. */
const ALONE = process.env.KUZGUN_E2E_ALONE === '1';
export const APP = join(RUN_DIR, 'kuzgun-desktop.exe');
/**
 * Processes of the test copy only, never a KUZGUN the developer is using. The
 * path reaches PowerShell through the environment, so no quoting can break it.
 */
const ours = (then) =>
  execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process kuzgun-desktop -ErrorAction SilentlyContinue | Where-Object { $_.Path -like (Join-Path $env:KZ_RUN_DIR '*') } | ${then}; exit 0`], {
    encoding: 'utf8',
    env: { ...process.env, KZ_RUN_DIR: RUN_DIR },
  }).trim();
/** A KUZGUN that is not a test copy is running (the developer's own). The copies of a run beside this one never take the hand-over. */
const otherKuzgunRunning = () =>
  execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process kuzgun-desktop -ErrorAction SilentlyContinue | Where-Object { $_.Path -notlike (Join-Path $env:KZ_ROOT 'run*') } | Select-Object -First 1 -ExpandProperty Id; exit 0`], {
    encoding: 'utf8',
    env: { ...process.env, KZ_ROOT: ROOT },
  }).trim() !== '';
const EDGE_DRIVER = join(ROOT, 'drivers', 'msedgedriver.exe');
const PORT = 4444;

/** Test builds open no system file windows: they use this folder instead. */
export const PICK_DIR = join(RUN_DIR, 'pick');
export const CLIPBOARD_SECONDS = 4;

let driver = null;

/** Stand-in for %LOCALAPPDATA%: the test build never reads the real browsers. */
const IMPORT_ROOT = join(RUN_DIR, 'import-root');

function writeImportFixture() {
  const profile = join(IMPORT_ROOT, 'Google', 'Chrome', 'User Data', 'Default');
  mkdirSync(profile, { recursive: true });
  const url = (name, address) => ({ type: 'url', name, url: address });
  const bar = {
    type: 'folder',
    name: 'Bookmarks bar',
    children: [
      url('Aktarılan Bir', 'https://bir.example/'),
      { type: 'folder', name: 'İş', children: [url('Aktarılan İki', 'https://iki.example/'), url('Ayarlar', 'chrome://settings')] },
    ],
  };
  writeFileSync(join(profile, 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: bar } }));
}

/** Launch the app under a fresh WebDriver session (also used to restart it). */
export async function startApp() {
  session.browser = await remote({
    hostname: '127.0.0.1',
    port: PORT,
    logLevel: 'warn',
    connectionRetryCount: 1,
    capabilities: { 'tauri:options': { application: APP }, 'wdio:enforceWebDriverClassic': true },
  });
  // No setWindowSize: msedgedriver emulates the viewport instead of resizing the window, which would
  // desynchronise CSS pixels from the native webview bounds this suite compares them with.
  session.pid = Number(ours('Select-Object -First 1 -ExpandProperty Id'));
  if (!session.pid) throw new Error('app process not found');
}

let lastPassword = null;
export async function unlock(password) {
  lastPassword = password;
  const field = await session.browser.$('//label[normalize-space()="Ana parola"]/..//input');
  await field.waitForDisplayed({ timeout: 30000 });
  await field.setValue(password);
  await session.browser.$('button=Kasayı aç').click();
  await session.browser.$('[data-testid="browser"]').waitForDisplayed({ timeout: 90000 });
}

/** Close the app, start it again and open the vault. */
export async function restart(password) {
  await session.browser.deleteSession();
  await until('app closed', () => !ours('Select-Object -ExpandProperty Id'), { timeout: 20000, interval: 500 });
  await startApp();
  await unlock(password);
}

/**
 * Engine processes of the test copies: their data folder is in `run`, or it is the throw-away folder
 * msedgedriver made. The developer's own KUZGUN keeps its data elsewhere and never matches.
 */
const engines = (then) =>
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $c = $_.CommandLine; $c -and $c.Contains('--webview-exe-name=kuzgun-desktop.exe') -and ($c.Contains($env:KZ_RUN_DIR + '\\') -or ($env:KZ_ALONE -ne '1' -and $c.Contains('--test-type=webdriver') -and $c.Contains('\\scoped_dir'))) } | ${then}; exit 0`,
    ],
    { encoding: 'utf8', env: { ...process.env, KZ_RUN_DIR: RUN_DIR, KZ_ALONE: ALONE ? '1' : '' } },
  ).trim();

function killStragglers() {
  ours('Stop-Process -Force');
  if (ALONE) return;
  // Never stop a different project's WebDriver by image name.
  execFileSync('powershell', ['-NoProfile', '-Command', 'Get-Process msedgedriver -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:KZ_DRIVER } | Stop-Process -Force; exit 0'], {
    env: { ...process.env, KZ_DRIVER: EDGE_DRIVER },
  });
}

/** msedgedriver talks to the engine in its own version's terms; Windows updates the engine by itself. */
function checkDriver() {
  const driverVersion = /[\d.]+\d/.exec(execFileSync(EDGE_DRIVER, ['--version'], { encoding: 'utf8' }))[0];
  const engine = webview2Version();
  if (driverVersion.split('.')[0] !== engine.split('.')[0]) throw new Error(`msedgedriver ${driverVersion} does not match WebView2 ${engine}: npm run drivers`);
}

/**
 * After a failure, put back what the next tests start from: an open vault, no menu or dialog in the way,
 * the interface in Turkish. The failure stays a failure; it only stops being everyone else's too.
 */
async function settle() {
  const $ = (selector) => session.browser.$(selector);
  await invoke('popup_close');
  const field = await $('input[type="password"]');
  if (lastPassword && !(await $('[data-testid="browser"]').isExisting()) && (await field.isExisting())) {
    await field.setValue(lastPassword);
    await session.browser.keys('Enter');
    await $('[data-testid="browser"]').waitForDisplayed({ timeout: 90000 });
  }
  for (let i = 0; i < 3 && (await $('[role="dialog"][aria-modal="true"]').isExisting()); i++) {
    await session.browser.keys('Escape');
    await sleep(300);
  }
  if ((await session.browser.execute(() => document.documentElement.lang)) === 'tr') return;
  // Every step here works whatever language the words are in.
  await session.browser.keys(['Control', 't']);
  await typeAddress('kuzgun://settings');
  const select = await $('[data-testid="language"]');
  await select.waitForDisplayed({ timeout: 10000 });
  await select.selectByAttribute('value', 'tr');
  await until('Turkish again', () => session.browser.execute(() => document.documentElement.lang === 'tr'));
  await session.browser.keys(['Control', 'w']);
}

/**
 * Mocha ends when nothing is left to wait for. Should something still be open a while after the last
 * test, say what it is and end with a failure, rather than hold the terminal for good.
 */
function endOnTime() {
  setTimeout(() => {
    console.error('  still open after the last test:', process.getActiveResourcesInfo().join(', '), ...[...openSites].map((site) => site.url));
    // Mocha sets the number of failures as the exit code in its own listener; this one runs after it.
    process.on('exit', () => (process.exitCode ||= 1));
    process.exit();
  }, 15000).unref();
}

const portOpen = () =>
  new Promise((res) => {
    const s = net.connect(PORT, '127.0.0.1');
    s.once('connect', () => (s.destroy(), res(true)));
    s.once('error', () => res(false));
  });

export const mochaHooks = {
  async beforeAll() {
    const built = programUnderTest();
    if (ALONE) {
      killStragglers();
      rmSync(RUN_DIR, { recursive: true, force: true });
      mkdirSync(RUN_DIR, { recursive: true });
      return;
    }
    if (!existsSync(EDGE_DRIVER)) throw new Error('missing msedgedriver: npm run drivers');
    checkDriver();
    killStragglers();
    engines('Invoke-CimMethod -MethodName Terminate | Out-Null');
    await sleep(500);
    rmSync(RUN_DIR, { recursive: true, force: true }); // a brand-new, empty vault every run
    mkdirSync(RUN_DIR, { recursive: true });
    copyFileSync(built, APP);
    writeImportFixture();
    mkdirSync(PICK_DIR, { recursive: true });
    // The whole suite can be run in the engine's other way of drawing pages: KUZGUN_E2E_DRAWING=optimized (drawing.rs).
    if (process.env.KUZGUN_E2E_DRAWING) {
      mkdirSync(join(RUN_DIR, 'KuzgunData'), { recursive: true });
      writeFileSync(join(RUN_DIR, 'KuzgunData', 'pages.drawing'), process.env.KUZGUN_E2E_DRAWING);
    }

    // KUZGUN_PORTABLE keeps vault + WebView2 profile next to the copied exe (run/KuzgunData).
    driver = spawn('tauri-driver', ['--native-driver', EDGE_DRIVER], {
      stdio: ['ignore', 'inherit', 'inherit'],
      env: {
        ...process.env,
        KUZGUN_PORTABLE: '1',
        // Someone may be using the computer: a menu must not close because another program came to the front.
        KUZGUN_E2E_KEEP_MENUS: '1',
        // With the developer's own KUZGUN running, the test copy must not hand over to it. Otherwise the
        // single-instance hand-over stays on: the tests of files opened with KUZGUN rely on it.
        ...(otherKuzgunRunning() ? { KUZGUN_E2E_SECOND_INSTANCE: '1' } : {}),
        KUZGUN_E2E_IMPORT_ROOT: IMPORT_ROOT,
        KUZGUN_E2E_PICK_DIR: PICK_DIR,
        KUZGUN_E2E_CLIPBOARD_SECONDS: String(CLIPBOARD_SECONDS),
      },
      shell: false,
    });
    driver.on('error', (e) => console.error('tauri-driver:', e.message));
    await until('tauri-driver listening', portOpen, { timeout: 30000, interval: 250 });

    await startApp();
  },

  /** On a failure leave evidence: a screenshot and the real native state. */
  async afterEach() {
    if (this.currentTest?.state !== 'failed' || ALONE) return;
    const name = 'FAIL-' + this.currentTest.title.replace(/[^a-z0-9]+/gi, '-').slice(0, 50);
    try {
      await shot(name);
      console.log('  native views at failure:', JSON.stringify(await views()));
      const dom = await session.browser.execute(() => ({
        tabs: [...document.querySelectorAll('[role=tab]')].map((t) => t.textContent),
        placeholders: document.querySelectorAll('[data-testid=native-pane]').length,
        toast: document.querySelector('[role=status]')?.textContent ?? null,
      }));
      console.log('  dom:', JSON.stringify(dom));
    } catch (e) {
      console.log('  (no evidence: ' + e.message + ')');
    }
    try {
      await settle();
    } catch (e) {
      console.log('  (not settled: ' + e.message + ')');
    }
  },

  async afterAll() {
    try {
      await session.browser?.deleteSession();
    } catch {
      /* already gone */
    }
    driver?.kill();
    killStragglers();
    // The engine ends by itself once its KUZGUN is gone; one that does not is worth knowing about.
    const list = "ForEach-Object { '{0} since {1:HH:mm:ss}' -f $_.ProcessId, $_.CreationDate }";
    try {
      await until('the engines closed', () => !engines(list), { timeout: 10000, interval: 500 });
    } catch {
      console.log('  engine processes left behind, stopped now:', engines(list).replace(/\s*\n/g, ', '));
      engines('Invoke-CimMethod -MethodName Terminate | Out-Null');
    }
    endOnTime();
  },
};
