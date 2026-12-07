// A second copy of the app launched WITHOUT WebDriver and driven over the DevTools protocol.
// Google never finishes its bot check for a WebDriver-driven browser, so this is how the real
// result page is verified: the way a user's browser sees it.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';

const PORT = 9377;

function connect(url) {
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
    ws.onopen = () => resolve({ send, evaluate, close: () => ws.close() });
    ws.onerror = () => reject(new Error('DevTools connection failed'));
  });
}

const targets = async () => {
  const all = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  return all.filter((t) => t.type === 'page');
};

/** Start a fresh portable app with its own empty vault; returns helpers to open one page in it. */
export async function startStandalone(password) {
  const dir = join(ROOT, 'run', 'standalone');
  const exe = join(dir, 'kuzgun-desktop.exe');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(ROOT, '..', 'target', 'debug', 'kuzgun-desktop.exe'), exe);
  const app = spawn(exe, [], {
    stdio: 'ignore',
    env: { ...process.env, KUZGUN_PORTABLE: '1', KUZGUN_E2E_SECOND_INSTANCE: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
  });
  const stop = () => {
    try {
      execFileSync('taskkill', ['/F', '/PID', String(app.pid), '/T'], { stdio: 'ignore' });
    } catch {
      /* already gone */
    }
  };

  try {
    const ui = await until(
      'standalone app started',
      async () => (await targets().catch(() => [])).find((t) => t.url.includes('tauri.localhost')),
      { timeout: 30000, interval: 500 },
    );
    const shell = await connect(ui.webSocketDebuggerUrl);
    await sleep(1500);
    const invoke = (cmd, args) => shell.evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then(() => true)`);
    await invoke('vault_create', { password });

    return {
      stop,
      /** Open `url` in a native page and return a handle once a page of `host` exists. */
      async open(url, host) {
        await invoke('panes_sync', { panes: [{ id: 'standalone', url, private: false, rect: { x: 0, y: 81, w: 1200, h: 700 } }] });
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
  } catch (e) {
    stop();
    throw e;
  }
}
