// A second copy of the app launched WITHOUT WebDriver and driven over the DevTools protocol.
// Two things cannot be tested under WebDriver: Google never finishes its bot check there, and
// msedgedriver forces every webview into one profile, while KUZGUN keeps its own screen
// and the web pages in separate profiles of one browser process.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { programUnderTest, ROOT, sleep, TWO_ROWS, until, RUN } from './helpers.mjs';

export function connect(url) {
  const ws = new WebSocket(url);
  const waiting = new Map();
  let id = 0;
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    const answer = waiting.get(msg.id);
    waiting.delete(msg.id);
    answer?.(msg);
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      // A closed socket drops what is sent without a word: whoever asked would wait for ever.
      if (ws.readyState !== WebSocket.OPEN) return resolve({});
      waiting.set(++id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? JSON.stringify(r.result.exceptionDetails));
    return r.result?.result?.value;
  };
  return new Promise((resolve, reject) => {
    // The app may exit before answering (it restarts or closes itself).
    ws.onclose = () => {
      waiting.forEach((answer) => answer({}));
      waiting.clear();
    };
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
 * its own (needed when the app restarts itself or opens a container), but Chromium then reports
 * `navigator.webdriver`, which Google refuses. `drawing` is how pages are drawn (drawing.rs); without it, what a new
 * computer gets, unless the whole run asks for one with KUZGUN_E2E_DRAWING. `twoRows` puts the vault in the arrangement of 2.x before its first use.
 */
export async function startStandalone(password, { name = 'standalone', env = {}, port = 0, beforeCreate, program, twoRows = false, drawing = process.env.KUZGUN_E2E_DRAWING } = {}) {
  const dir = join(RUN, name);
  const exe = join(dir, 'kuzgun-desktop.exe');
  const data = join(dir, 'KuzgunData');
  // A copy stopped a moment ago may still be letting go of its files.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  mkdirSync(dir, { recursive: true });
  copyFileSync(program ?? programUnderTest(), exe);
  if (drawing) {
    mkdirSync(data, { recursive: true });
    writeFileSync(join(data, 'pages.drawing'), drawing);
  }

  const environment = {
    ...process.env,
    KUZGUN_PORTABLE: '1',
    KUZGUN_E2E_SECOND_INSTANCE: '1',
    // As in hooks.mjs: another program coming to the front does not close this copy's menus.
    KUZGUN_E2E_KEEP_MENUS: '1',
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
        // Only the process whose executable path was matched above. A tree
        // kill requires privileges that a Windows AppContainer does not have.
        process.kill(pid);
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
  };

  const portFile = (folder) => join(data, folder, 'EBWebView', 'DevToolsActivePort');
  const forgetPorts = () => rmSync(portFile('webview'), { force: true });
  /** With port 0 the browser process writes the chosen one into its data folder. */
  const chosenPort = () => {
    return readFileSync(portFile('webview'), 'utf8').split('\n')[0].trim();
  };
  const targets = async (endpoint = port || chosenPort()) => {
    const all = await (await fetch(`http://127.0.0.1:${endpoint}/json`)).json();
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
    await type('input[type=password]', password);
    await click('//button[normalize-space()="Kasayı aç"]');
    await waitFor('[data-testid="browser"]', 90000);
  };

  /**
   * Start again and open the vault. `press` makes the app restart itself (its own button);
   * without it KUZGUN is closed and started anew, or cut off first (`crash`). `open: false` leaves the lock screen alone
   * (a vault left as a session opens by itself).
   */
  const restart = async (press, { open = true, crash = false } = {}) => {
    const old = pids();
    if (press) {
      forgetPorts();
      await press();
    } else {
      if (!crash) {
        await call('e2e_exit').catch(() => {});
        await until('an ordinary end', () => !pids().some((p) => old.includes(p)), { timeout: 8000 }).catch(() => {});
      }
      shell?.close();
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
    if (beforeCreate) await beforeCreate({ send: shell.send, evaluate: shell.evaluate, click, type, waitFor, pid: () => pids()[0] });
    // The first run may have made it by itself.
    if (!(await call('app_info')).vault_exists) await call('vault_create', { password });
    if (twoRows) await call('vault_update_settings', { settings: { ...(await call('vault_snapshot')).data.settings, ...TWO_ROWS } });
  } catch (e) {
    stop();
    throw e;
  }

  return {
    stop: () => { shell?.close(); stop(); },
    pids,
    call,
    click,
    type,
    enter,
    waitFor,
    restart,
    /** Let go of KUZGUN's own screen, so that nothing debugs it. */
    /** The DevTools port in use, also when the engine chose it. */
    port: () => port || chosenPort(),
    detach: () => shell?.close(),
    /** Connect again after KUZGUN's own screen was replaced (`fresh`: by a new engine process). */
    async reattach(fresh = false) {
      if (fresh) forgetPorts();
      await attach();
    },
    data,
    exe,
    evaluate: (expression) => shell.evaluate(expression),
    /** A raw DevTools command to KUZGUN's own screen (keys, screenshots). */
    send: (method, params) => shell.send(method, params),
    /** Open `url` in a native page and return a handle once a page of `host` exists. */
    async open(url, host, extra = {}, profile = 'webview') {
      await call('panes_sync', { panes: [{ id: 'standalone', url, private: false, rect: { x: 0, y: 81, w: 1200, h: 700 }, ...extra }] });
      // The engine writes the file only for a port it chose itself.
      const pages = async () => targets(port || readFileSync(portFile(profile), 'utf8').split('\n')[0].trim());
      const target = await until(`page on ${host}`, async () => (await pages().catch(() => [])).find((t) => !t.url.includes('tauri.localhost') && new URL(t.url).hostname.includes(host)), { timeout: 30000 });
      const page = await connect(target.webSocketDebuggerUrl);
      return {
        url: async () => (await pages()).find((t) => t.id === target.id)?.url ?? '',
        evaluate: page.evaluate,
        send: page.send,
        screenshot: async () => (await page.send('Page.captureScreenshot', { format: 'png' })).result?.data,
      };
    },
  };
}

/** The DevTools handle of the popup window, once it exists. */
export async function popupPage(port) {
  const handle = await until(
    'the popup page',
    async () => {
      const all = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      for (const t of all.filter((t) => t.type === 'page' && t.url.includes('tauri.localhost'))) {
        const page = await connect(t.webSocketDebuggerUrl);
        if (await page.evaluate("'__KZ_POPUP__' in window").catch(() => false)) return page;
        page.close();
      }
      return null;
    },
    { timeout: 30000, interval: 500 },
  );
  return handle;
}
