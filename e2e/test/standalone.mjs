// A second copy of the app launched WITHOUT WebDriver and driven over the DevTools protocol.
// Two things cannot be tested under WebDriver: Google never finishes its bot check there, and
// msedgedriver forces every webview into one profile folder, while KUZGUN keeps its own screen
// and the web pages in separate profiles when extensions are on.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';

export function connect(url) {
  const ws = new WebSocket(url);
  const waiting = new Map();
  let id = 0;
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    waiting.get(msg.id)?.(msg);
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result?.result?.value;
  };
  return new Promise((resolve, reject) => {
    // The app may exit before answering (it restarts or closes itself).
    ws.onclose = () => waiting.forEach((answer) => answer({}));
    ws.onopen = () => resolve({ send, evaluate, close: () => ws.close() });
    ws.onerror = () => reject(new Error('DevTools connection failed'));
  });
}

/** A CSS selector, or an XPath when it starts with `//`. */
const find = (selector) =>
  selector.startsWith('//')
    ? `document.evaluate(${JSON.stringify(selector)}, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue`
    : `document.querySelector(${JSON.stringify(selector)})`;

/**
 * Start a fresh portable app in `run/<name>` with its own empty vault; returns helpers to drive it.
 * `env` adds to the app's environment. `port` is the DevTools port; 0 lets each browser process pick
 * its own (needed when the app restarts itself or runs two profiles), but Chromium then reports
 * `navigator.webdriver`, which Google refuses.
 */
export async function startStandalone(password, { name = 'standalone', env = {}, port = 9377 } = {}) {
  const dir = join(ROOT, 'run', name);
  const exe = join(dir, 'kuzgun-desktop.exe');
  const data = join(dir, 'KuzgunData');
  // A copy stopped a moment ago may still be letting go of its files.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(ROOT, '..', 'target', 'debug', 'kuzgun-desktop.exe'), exe);

  const environment = {
    ...process.env,
    KUZGUN_PORTABLE: '1',
    KUZGUN_E2E_SECOND_INSTANCE: '1',
    KUZGUN_E2E_IMPORT_ROOT: join(dir, 'no-browsers'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    ...env,
  };
  const launch = () => spawn(exe, [], { stdio: 'ignore', env: environment });

  /** Processes of this copy only, including one it started itself. */
  const pids = () =>
    execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `Get-Process kuzgun-desktop -ErrorAction SilentlyContinue | Where-Object Path -eq '${exe}' | ForEach-Object Id; exit 0`],
      { encoding: 'utf8' },
    )
      .split(/\s+/)
      .filter(Boolean)
      .map(Number);

  const stop = () => {
    for (const pid of pids()) {
      try {
        execFileSync('taskkill', ['/F', '/PID', String(pid), '/T'], { stdio: 'ignore' });
      } catch {
        /* already gone */
      }
    }
  };

  const portFile = (folder) => join(data, folder, 'EBWebView', 'DevToolsActivePort');
  const forgetPorts = () => ['webview', 'webview-ui'].forEach((folder) => rmSync(portFile(folder), { force: true }));
  /** With port 0 the chosen one is written into the profile of KUZGUN's own screen. */
  const chosenPort = () => {
    // That screen has its own profile while extensions are on.
    const folder = existsSync(join(data, 'extensions.on')) ? 'webview-ui' : 'webview';
    return readFileSync(portFile(folder), 'utf8').split('\n')[0].trim();
  };
  const targets = async () => {
    const all = await (await fetch(`http://127.0.0.1:${port || chosenPort()}/json`)).json();
    return all.filter((t) => t.type === 'page');
  };

  let shell = null;
  const attach = async () => {
    shell?.close();
    const ui = await until(
      'standalone app started',
      async () => (await targets().catch(() => [])).find((t) => t.url.includes('tauri.localhost')),
      { timeout: 30000, interval: 500 },
    );
    shell = await connect(ui.webSocketDebuggerUrl);
    await sleep(1500);
  };

  /** Call a shell command of this copy. */
  const call = (cmd, args = {}) =>
    shell.evaluate(
      `window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).catch((e) => { throw new Error(e?.message ?? JSON.stringify(e)); })`,
    );

  const waitFor = (selector, timeout = 10000) =>
    until(selector, () => shell.evaluate(`(() => { const e = ${find(selector)}; return !!e && !e.disabled; })()`), { timeout });
  const click = async (selector) => {
    await waitFor(selector);
    await shell.evaluate(`${find(selector)}.click()`);
  };
  /** Replace the contents of an input with typed text. */
  const type = async (selector, text) => {
    await waitFor(selector);
    await shell.evaluate(`(() => { const e = ${find(selector)}; e.focus(); e.select(); })()`);
    await shell.send('Input.insertText', { text });
  };
  const enter = async () => {
    const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    await shell.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key });
    await shell.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  };
  const unlock = async () => {
    await type('//label[normalize-space()="Ana parola"]/../input', password);
    await click('//button[normalize-space()="Kasayı aç"]');
    await waitFor('[data-testid="browser"]', 90000);
  };

  /**
   * Start again and open the vault. `press` makes the app restart itself (its own button);
   * without it the process is ended and started anew. `open: false` leaves the lock screen alone
   * (a vault left as a session opens by itself).
   */
  const restart = async (press, { open = true } = {}) => {
    const old = pids();
    if (press) {
      forgetPorts();
      await press();
    } else {
      stop();
    }
    await until('old process gone', () => !pids().some((p) => old.includes(p)), { timeout: 20000, interval: 500 });
    if (!press) {
      await sleep(1000);
      forgetPorts();
      launch();
    }
    await attach();
    if (open) await unlock();
  };

  try {
    launch();
    await attach();
    await call('vault_create', { password });
  } catch (e) {
    stop();
    throw e;
  }

  return {
    stop,
    pids,
    call,
    click,
    type,
    enter,
    waitFor,
    restart,
    evaluate: (expression) => shell.evaluate(expression),
    /** A raw DevTools command to KUZGUN's own screen (keys, screenshots). */
    send: (method, params) => shell.send(method, params),
    /** Open `url` in a native page and return a handle once a page of `host` exists. */
    async open(url, host, extra = {}) {
      await call('panes_sync', { panes: [{ id: 'standalone', url, private: false, rect: { x: 0, y: 81, w: 1200, h: 700 }, ...extra }] });
      const target = await until(`page on ${host}`, async () => (await targets()).find((t) => new URL(t.url).hostname.includes(host)), { timeout: 30000 });
      const page = await connect(target.webSocketDebuggerUrl);
      return {
        url: async () => (await targets()).find((t) => t.id === target.id)?.url ?? '',
        evaluate: page.evaluate,
        send: page.send,
        screenshot: async () => (await page.send('Page.captureScreenshot', { format: 'png' })).result?.data,
      };
    },
  };
}
