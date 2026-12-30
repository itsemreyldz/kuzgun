import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, '..');
export const SHOTS = join(ROOT, 'shots');
/** The copies under test live here. Two runs at the same time need a folder each (`scripts/suite.mjs`). */
export const RUN = join(ROOT, process.env.KUZGUN_E2E_RUN || 'run');
mkdirSync(SHOTS, { recursive: true });

/** The program under test. One that is older than the built interface shows yesterday's screens and passes or fails for nothing. */
export function programUnderTest() {
  const exe = join(process.env.CARGO_TARGET_DIR || join(ROOT, '..', 'target'), 'debug', 'kuzgun-desktop.exe');
  if (!existsSync(exe)) throw new Error(`build the app first: npm run build:app  (missing ${exe})`);
  const built = join(ROOT, '..', 'shared-ui', 'dist', 'index.html');
  if (existsSync(built) && statSync(exe).mtimeMs < statSync(built).mtimeMs) throw new Error(`${exe} is older than the interface: run npm run build:app, or set CARGO_TARGET_DIR to where it was built`);
  return exe;
}

/** The WebdriverIO browser of the running session (set by hooks.mjs). */
export const session = { browser: null, pid: 0 };
const b = () => session.browser;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Poll until `fn` returns a truthy value; returns it. Throws a readable error on timeout. */
export async function until(what, fn, { timeout = 20000, interval = 150 } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(interval);
  }
  throw new Error(`timed out after ${timeout} ms waiting for: ${what}${last instanceof Error ? ` (${last.message})` : ''}`);
}

/** Real state of every native webview (WebView2's own IsVisible / Bounds / Source / DocumentTitle). */
export async function views() {
  const r = await b().executeAsync((done) => {
    window.__TAURI_INTERNALS__.invoke('e2e_views').then(done, (e) => done({ error: String(e?.message ?? JSON.stringify(e)) }));
  });
  if (r && r.error) throw new Error(`e2e_views: ${r.error}`);
  return r;
}

export const panes = async () => (await views()).filter((v) => v.label.startsWith('pane-'));
export const visiblePanes = async () => (await panes()).filter((v) => v.visible);

export async function evalInPane(label, script) {
  const id = label.replace(/^pane-/, '');
  const r = await b().executeAsync(
    (id, script, done) => {
      window.__TAURI_INTERNALS__.invoke('e2e_pane_eval', { id, script }).then(() => done(null), (e) => done(String(e?.message ?? JSON.stringify(e))));
    },
    id,
    script,
  );
  if (r) throw new Error(`e2e_pane_eval: ${r}`);
}

export const dpr = () => b().execute(() => window.devicePixelRatio);

/** A DevTools command to the main window (tauri-driver hands it on to msedgedriver). */
export async function cdp(cmd, params = {}) {
  const r = await fetch(`http://127.0.0.1:4444/session/${b().sessionId}/ms/cdp/execute`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ cmd, params }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(`${cmd}: ${JSON.stringify(body).slice(0, 300)}`);
  return body.value;
}

/** Screenshot of the whole window, native page webviews included. */
/** A picture of a KUZGUN window: the one under WebDriver unless another process is given. */
export async function shot(name, pid = session.pid) {
  const out = join(SHOTS, `${name}.png`);
  execFileSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot.ps1'), '-ProcessId', String(pid), '-Out', out],
    { stdio: 'pipe' },
  );
  return out;
}

export async function typeAddress(url) {
  const input = await b().$('#address-bar');
  await input.click();
  // Not setValue(): its "clear" step never reaches React, which can put the old address back
  // and leave the new text appended to it. Select and type, as a user would.
  await b().execute(() => document.querySelector('#address-bar').select());
  await b().keys([...url]);
  await b().keys('Enter');
}

/** The placeholder box of a pane as the page sees it, converted to physical pixels. */
export async function placeholderRects() {
  return b().execute(() =>
    [...document.querySelectorAll('[data-testid="native-pane"]')].map((el) => {
      const r = el.getBoundingClientRect();
      const k = window.devicePixelRatio;
      return { id: el.getAttribute('data-pane-id'), x: r.left * k, y: r.top * k, w: r.width * k, h: r.height * k };
    }),
  );
}

/** A trusted key press delivered to one page through the engine's input pipeline. */
export async function paneKey(label, key, vk, { ctrl = false, shift = false, alt = false } = {}) {
  const id = label.replace(/^pane-/, '');
  const r = await b().executeAsync(
    (args, done) => {
      window.__TAURI_INTERNALS__.invoke('e2e_pane_key', args).then(() => done(null), (e) => done(String(e?.message ?? JSON.stringify(e))));
    },
    { id, key, vk, ctrl, shift, alt },
  );
  if (r) throw new Error(`e2e_pane_key: ${r}`);
}

/** Call a shell command from the UI webview. */
export async function invoke(cmd, args = {}) {
  const r = await b().executeAsync(
    (cmd, args, done) => {
      window.__TAURI_INTERNALS__.invoke(cmd, args).then((value) => done({ value }), (e) => done({ error: String(e?.message ?? JSON.stringify(e)) }));
    },
    cmd,
    args,
  );
  if (r.error) throw new Error(`${cmd}: ${r.error}`);
  return r.value;
}

/** Evaluate an expression inside a page and return its value. */
export const paneRead = (label, script) => invoke('e2e_pane_read', { id: label.replace(/^pane-/, ''), script });

/** The same without the engine taking it for something the person did: `paneRead` counts as a press on the page. */
export const paneLook = async (label, script) => {
  const params = { expression: script, returnByValue: true, userGesture: false };
  return (await invoke('e2e_pane_cdp', { id: label.replace(/^pane-/, ''), method: 'Runtime.evaluate', params })).result.value;
};

/** Menus float in a window of their own (the popup): run a script in that window. */
export const popupRead = (script) => invoke('e2e_popup_read', { script });

/**
 * A menu that was just closed cannot be reopened for a moment (the click that closed it by
 * moving focus must not open it again): wait that moment out before asking for the next one.
 */
export async function beforeMenu() {
  await until('the previous popup is gone', async () => !(await invoke('e2e_views')).some((v) => v.label === 'popup'), { timeout: 10000 });
  await sleep(400);
}

/** Click a line of the open popup menu (by its visible text) the way a user would. */
export async function pickInPopup(name, read = popupRead) {
  const wanted = JSON.stringify(name);
  const script = `(() => {
    const line = [...document.querySelectorAll('[role^="menuitem"]')].find((x) => x.textContent.replace(/[›✓]/g, '').trim().startsWith(${wanted}));
    if (!line) return false;
    line.click();
    return true;
  })()`;
  await until(`popup menu line ${name}`, async () => {
    if (read === popupRead && !(await views()).some((v) => v.label === 'popup')) return false;
    try {
      return await read(script);
    } catch {
      return false;
    }
  });
}

/**
 * The command palette floats in the popup window. Type into it, press Enter, and wait until it has
 * closed (a query that matches nothing leaves it open, and that fails here).
 */
export async function typeInPalette(command) {
  await until('the palette in the popup', async () => {
    try {
      return await popupRead(`!!document.querySelector('[role="combobox"][aria-controls="palette-list"]')`);
    } catch {
      return false;
    }
  }, { timeout: 8000 });
  await popupRead(`(() => {
    const box = document.querySelector('[role="combobox"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ${JSON.stringify(command)});
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  // A frame for the result list to follow the text, then the first row is chosen.
  await sleep(150);
  await popupRead(`(() => {
    document.querySelector('[role="combobox"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    return true;
  })()`);
  await until(`the palette closed (is there a command called “${command}”?)`, async () => !(await invoke('e2e_views')).some((v) => v.label === 'popup'), { timeout: 5000 });
  // The reopen guard: the next palette cannot open in the first moment after this one closed.
  await sleep(400);
}

/** Where a command of the "Diğer araçlar" menu lives; those not named are on its first level. */
export const MORE_GROUPS = {
  Görünüm: ['Bölünmüş görünüm', 'Sade görünüm', 'Yer imleri çubuğu', 'Okuma görünümü', 'Gece modu (bu sekme)', 'Tema Stüdyosu'],
  'Bu sayfa': ['Sayfada bul', 'Yazdır', 'Sayfayı büyüt', 'Sayfayı küçült', 'Sayfayı gerçek boyuta getir', 'Küçük oynatıcı (video)', 'Sayfa araçları', 'Sayfayı özetle', 'Medya ve sesli dinle', 'Ekran görüntüsü', 'Alandan metin oku', 'QR ile aktar', 'Sayfa ajanı', 'X-Ray aç/kapat'],
  Araçlar: ['Kayıtlı oturumlar', 'Yinelenen sekmeleri toparla', 'Çalışma tuvali', 'Stüdyo', 'Yerel yardımcı', 'Yerel hafıza', 'Sepet', 'Çevrimdışı çanta', 'Dosya istasyonu', 'Takip ve makrolar', 'Komut halkası', 'Oyun Modu', 'Sistem Durumu', 'Cihaz Eşitleme'],
};
/** With that menu open: walk to a command and press it. */
export async function pickInMore(name, read = popupRead) {
  const group = Object.keys(MORE_GROUPS).find((g) => MORE_GROUPS[g].includes(name));
  if (group) await pickInPopup(group, read);
  await pickInPopup(name, read);
}

/** The two-row arrangement of 2.x, which whoever comes from there keeps: most of this suite walks in it. The single row of a new
 * profile has tests of its own (zz-single). */
export const TWO_ROWS = { compact_bar: false, show_status_bar: true, toolbar: ['passwords', 'palette', 'clear', 'lock'] };

/** Pick an entry of the "Diğer araçlar" menu. */
export async function tool(name) {
  await beforeMenu();
  await b().$('[aria-label="Diğer araçlar"]').click();
  await pickInMore(name);
}

/** `kuzgun://settings` is a tab of its own; these reach into it. */
export const settingSwitch = (label) => `//section[@data-testid="settings"]//div[normalize-space(text())="${label}"]/../../button[@role="switch"]`;
/** One section is on screen at a time: open the one the switch is in (its name in the side list). */
export async function settingsSection(name) {
  const entry = await b().$(`//section[@data-testid="settings"]//nav//button[normalize-space()="${name}"]`);
  await entry.waitForClickable({ timeout: 10000 });
  await entry.click();
}
/** Walk the side list, as a person would, until the wanted control is on the page. */
export async function findSetting(selector) {
  const entries = '//section[@data-testid="settings"]//nav//button';
  await b().$(entries).waitForClickable({ timeout: 10000 });
  if (await b().$(selector).isExisting()) return b().$(selector);
  for (const entry of await b().$$(entries)) {
    await entry.click();
    if (await b().$(selector).isExisting()) return b().$(selector);
  }
  throw new Error(`no settings section holds ${selector}`);
}
export async function toggleSetting(label) {
  const button = await findSetting(settingSwitch(label));
  await button.waitForClickable({ timeout: 10000 });
  await button.click();
}
export async function closeSettings() {
  await b().keys(['Control', 'w']);
  await b().$('[data-testid="settings"]').waitForExist({ reverse: true, timeout: 5000 });
}

/** History and Downloads are tabs of their own: close the one in view, which goes back to where it was opened. */
export async function closeOwnPage(testId) {
  await b().keys(['Control', 'w']);
  await b().$(`[data-testid="${testId}"]`).waitForExist({ reverse: true, timeout: 5000 });
}

/** Pick an entry of a tab's context menu (index in strip order); more names walk into submenus. */
export async function tabMenu(index, ...names) {
  await beforeMenu();
  const tabs = await b().$$('[role="tab"]');
  await tabs[index].click({ button: 'right' });
  for (const name of names) await pickInPopup(name);
}

/** A side panel is open and the visible pages end where it starts. */
export async function besidePanel() {
  const edge = await b().execute(() => {
    const panel = document.querySelector('aside[role="dialog"]');
    // Layout position: the slide-in transform must not move the measurement.
    return panel ? (window.innerWidth - panel.offsetWidth) * window.devicePixelRatio : null;
  });
  const shown = await visiblePanes();
  return edge !== null && shown.length > 0 && shown.every((v) => v.x + v.w <= edge + 3);
}

export const tabNames = () => b().execute(() => [...document.querySelectorAll('[role="tab"]')].map((t) => t.getAttribute('aria-label')));
export const text = (selector) => b().execute((s) => document.querySelector(s)?.textContent ?? '', selector);
