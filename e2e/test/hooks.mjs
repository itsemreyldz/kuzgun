// Root hooks: start tauri-driver (which starts msedgedriver), open a WebdriverIO session on a fresh
// portable copy of the app, and tear everything down afterwards.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { remote } from 'webdriverio';
import { ROOT, session, shot, sleep, until, views } from './helpers.mjs';

const APP_SRC = join(ROOT, '..', 'target', 'debug', 'kuzgun-desktop.exe');
const RUN_DIR = join(ROOT, 'run');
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
/** A KUZGUN that is not the test copy is running (the developer's own). */
const otherKuzgunRunning = () =>
  execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process kuzgun-desktop -ErrorAction SilentlyContinue | Where-Object { $_.Path -notlike (Join-Path $env:KZ_RUN_DIR '*') } | Select-Object -First 1 -ExpandProperty Id; exit 0`], {
    encoding: 'utf8',
    env: { ...process.env, KZ_RUN_DIR: RUN_DIR },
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

export async function unlock(password) {
  const field = await session.browser.$('//label[normalize-space()="Ana parola"]/../input');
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

function killStragglers() {
  ours('Stop-Process -Force');
  for (const name of ['msedgedriver.exe', 'tauri-driver.exe']) {
    try {
      execFileSync('taskkill', ['/F', '/IM', name, '/T'], { stdio: 'ignore' });
    } catch {
      /* none running */
    }
  }
}

const portOpen = () =>
  new Promise((res) => {
    const s = net.connect(PORT, '127.0.0.1');
    s.once('connect', () => (s.destroy(), res(true)));
    s.once('error', () => res(false));
  });

export const mochaHooks = {
  async beforeAll() {
    if (!existsSync(APP_SRC)) throw new Error(`build the app first: npm run build:app  (missing ${APP_SRC})`);
    if (!existsSync(EDGE_DRIVER)) throw new Error('missing msedgedriver: npm run drivers');
    killStragglers();
    await sleep(500);
    rmSync(RUN_DIR, { recursive: true, force: true }); // a brand-new, empty vault every run
    mkdirSync(RUN_DIR, { recursive: true });
    copyFileSync(APP_SRC, APP);
    writeImportFixture();
    mkdirSync(PICK_DIR, { recursive: true });

    // KUZGUN_PORTABLE keeps vault + WebView2 profile next to the copied exe (run/KuzgunData).
    driver = spawn('tauri-driver', ['--native-driver', EDGE_DRIVER], {
      stdio: ['ignore', 'inherit', 'inherit'],
      env: {
        ...process.env,
        KUZGUN_PORTABLE: '1',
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
    if (this.currentTest?.state !== 'failed') return;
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
  },

  async afterAll() {
    try {
      await session.browser?.deleteSession();
    } catch {
      /* already gone */
    }
    driver?.kill();
    killStragglers();
  },
};
