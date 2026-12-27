// The pictures of the website and the README, twice as sharp as the screen, in one language and one look:
//   node scripts/site-shots.mjs <tr|en> <light|dark> <output folder> [exe] [only these names, a pattern]
// KUZGUN's own screen and the pages in it are photographed by the engine itself and put together as they lie in the window.
// Synthetic profile, our own pages (site-pages.mjs), nothing outside this computer is opened.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pickInPopup, ROOT, sleep, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';
import { addressOf, startPages, titleOf } from './site-pages.mjs';

const [lang, look, out, program, pattern] = process.argv.slice(2);
const output = resolve(out, `${lang}-${look}`);
mkdirSync(output, { recursive: true });
const only = pattern ? new RegExp(pattern) : null;
const SCALE = 2;
const PASSWORD = 'Synthetic-Layout!740';
const DARK = look === 'dark';
const words = {};
if (lang !== 'tr') {
  for (let i = 1; i <= 7; i++) Object.assign(words, (await import(`../../shared-ui/src/locales/${lang}/part${i}.ts`)).default);
}
const t = (text) => words[text] ?? text;
const say = (tr, en) => (lang === 'tr' ? tr : en);

const pages = await startPages(lang);
const missed = [];
let app;
let film;
const png = async (from) => Buffer.from((await from('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, ...(await size(from)), scale: SCALE } })).data, 'base64');
const size = async (from) => {
  const { result } = await from('Runtime.evaluate', { expression: '[innerWidth, innerHeight]', returnByValue: true });
  return { width: result.value[0], height: result.value[1] };
};
const shell = async (method, params) => (await app.send(method, params)).result;
const pane = (id) => (method, params) => app.call('e2e_pane_cdp', { id, method, params });
const views = () => app.call('e2e_views');

/** One picture: KUZGUN's screen with every page that is on it. */
async function picture(name) {
  const file = join(output, `${name}.png`);
  const layers = [];
  writeFileSync(file, await png(shell));
  for (const v of (await views()).filter((x) => x.visible && x.label.startsWith('pane-'))) {
    const part = join(output, `${name}.${layers.length}.part.png`);
    writeFileSync(part, await png(pane(v.label.slice(5))));
    layers.push([part, v]);
  }
  if (!layers.length) return;
  const whole = join(output, `${name}.whole.png`);
  const chain = layers.map(([, v], i) => `[${i ? `s${i}` : '0'}][${i + 1}]overlay=${v.x * SCALE}:${v.y * SCALE}[s${i + 1}]`).join(';');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, ...layers.flatMap(([part]) => ['-i', part]), '-filter_complex', chain, '-map', `[s${layers.length}]`, '-frames:v', '1', whole]);
  writeFileSync(file, readFileSync(whole));
  for (const f of [whole, ...layers.map(([part]) => part)]) rmSync(f);
}
/** The small player is a window of the engine: twice as large on the desktop, it lies in the picture as sharp as the rest. */
async function withPlayer(name) {
  const ps = (script, ...args) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', script), ...args.map(String)], { encoding: 'utf8' });
  const player = JSON.parse(ps('identity.ps1', '-RootId', app.pids()[0])).windows.find((w) => w.class.startsWith('Chrome_WidgetWin_') && w.offered);
  const [file, part, whole] = ['', '.player', '.whole'].map((x) => join(output, `${name}${x}.png`));
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Namespace K -Name P -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetWindowPos(System.IntPtr h, System.IntPtr a, int x, int y, int w, int v, uint f);'; [void][K.P]::SetWindowPos(${player.hwnd}, 0, 200, 200, 840, 473, 0x14)`]);
  await sleep(700);
  ps('press-window.ps1', '-Window', player.hwnd, '-Hover', '420,200');
  await sleep(600);
  ps('press-window.ps1', '-Window', player.hwnd, '-Shot', part);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-i', part, '-filter_complex', '[0][1]overlay=W-w-56:H-h-56', '-frames:v', '1', whole]);
  writeFileSync(file, readFileSync(whole));
  for (const f of [part, whole]) rmSync(f);
}
const screen = async (name, open, { wait = 900, close, beside } = {}) => {
  if (only && !only.test(name)) return;
  try {
    await open?.();
    await sleep(wait);
    await picture(name);
    if (beside) await withPlayer(name);
    console.log(lang, look, name);
  } catch (error) {
    missed.push(`${name}: ${error.message.split('\n')[0]}`);
  }
  await close?.().catch((e) => missed.push(`${name} (close): ${e.message}`));
};

const key = (name, ctrlKey = true, shiftKey = false) => app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({ key: name, ctrlKey, shiftKey, bubbles: true, cancelable: true })}))`);
const label = (text) => `[aria-label="${t(text)}"]`;
const popupRead = (script) => app.call('e2e_popup_read', { script });
const popupGone = () => until('the menu is gone', async () => !(await views()).some((v) => v.label === 'popup'), { timeout: 8000 });
async function more(...path) {
  await popupGone();
  await sleep(400);
  await app.click(label('Diğer araçlar'));
  await until('the menu is drawn', () => popupRead(`!!document.querySelector('[role=menu]')`).catch(() => false));
  for (const step of path) await pickInPopup(t(step), popupRead);
  await popupGone();
}
const escape = async () => {
  await app.call('popup_close').catch(() => {});
  for (let i = 0; i < 2; i++) await key('Escape', false);
  await sleep(400);
};
const update = async (change) => {
  const { data } = await app.call('vault_snapshot');
  const next = change(data);
  if (next.settings) await app.call('vault_update_settings', { settings: { ...data.settings, ...next.settings } });
  if (next.theme) await app.call('vault_update_theme', { theme: { ...data.theme, ...next.theme } });
};
const go = async (address) => {
  await app.type('#address-bar', address);
  await app.enter();
};
const loaded = (kind) => until(kind, async () => (await views()).some((v) => v.visible && v.title === titleOf(kind, lang)), { timeout: 20000 });
const tab = (kind, group) => ({ url: addressOf(kind, lang), title: titleOf(kind, lang), pinned: false, tag: null, ...(group ? { group } : {}) });
const pickTab = (kind) => app.evaluate(`[...document.querySelectorAll('[role=tab][data-tab]')].find((e) => e.getAttribute('aria-label')?.includes(${JSON.stringify(titleOf(kind, lang))}))?.click()`);
const GROUP = say('Gezi', 'Trip');
const section = async (name) => {
  await go('kuzgun://settings');
  await app.click(`//nav[@aria-label="${t('Ayar bölümleri')}"]//button[normalize-space()="${t(name)}"]`);
};
const open = async () => {
  await app.type('input[type=password]', PASSWORD);
  await app.click(`//button[normalize-space()="${t('Kasayı aç')}"]`);
  await app.waitFor('#address-bar', 60000);
};
/** Wide enough for the tab strip to show the names of its tabs. */
const widen = () => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Namespace K -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetWindowPos(System.IntPtr h, System.IntPtr a, int x, int y, int w, int v, uint f); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'; [void][K.W]::SetProcessDPIAware(); [void][K.W]::SetWindowPos((Get-Process -Id ${app.pids()[0]}).MainWindowHandle, 0, 60, 40, 1440, 900, 0x14)`]);
const again = async () => {
  await app.restart(undefined, { open: false });
  widen();
  await open();
};
/** The new tab in one arrangement of colours, wallpaper and weather. */
const dressed = async (theme, name, wait = 1200) => {
  await update(() => ({ theme }));
  await again();
  await key('t');
  await screen(name, undefined, { wait });
};

try {
  app = await startStandalone(PASSWORD, { name: `site-${lang}-${look}`, program: program && resolve(program), env: { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=0 ${pages.switches}` } });
  const { data } = await app.call('vault_snapshot');
  const plain = data.theme;
  await app.call('lang_set', { lang });
  await app.call('shell_theme', { mode: DARK ? 'obsidian' : 'light', light: !DARK });
  await update(() => ({ settings: { language: lang, capture_guard: false }, theme: { mode: DARK ? 'obsidian' : 'light', wallpaper: { ...plain.wallpaper, id: 'lykia' } } }));
  if (process.env.SITE_SHOTS_DEBUG) console.log(JSON.stringify(data.settings), JSON.stringify(plain));
  for (const kind of ['trail', 'table', 'garden']) await app.call('vault_add_bookmark', { title: titleOf(kind, lang), url: addressOf(kind, lang), folder: '' });
  for (const kind of ['garden', 'news', 'table', 'trail']) await app.call('history_record', { url: addressOf(kind, lang), title: titleOf(kind, lang) });
  await app.call('passwords_add', { input: { title: say('Yol Notları', 'Trail Notes'), username: 'ornek', password: 'Synthetic-1!aaaa', url: addressOf('trail', lang), notes: '', totp_secret: null } }).catch((e) => missed.push(`password: ${e.message}`));
  await app.call('session_save', { tabs: [tab('trail', GROUP), tab('table', GROUP), tab('news')] });
  await app.restart(undefined, { open: false });
  await app.waitFor('input[type=password]');
  widen();
  await sleep(600);
  await screen('lock');
  await open();
  await app.click(`//button[normalize-space()="${t('Devam et')}"]`);
  await until('the tabs are back', () => app.evaluate(`document.querySelectorAll('[role=tab][data-tab]').length >= 3`));
  await loaded('trail').catch(() => pickTab('trail').then(() => loaded('trail')));
  await key('t');
  await screen('hero', undefined, { wait: 1500 });
  await screen('atmosphere-panel', () => app.click(label('Sayfayı düzenle')), { close: () => app.click(label('Sayfayı düzenle')) });
  await pickTab('trail');
  await loaded('trail');
  await screen('page');
  await screen('player', async () => {
    await key('t');
    await go(`${addressOf('trail', lang)}film`);
    const id = await app.evaluate(`document.querySelector('[role="tab"][data-tab][aria-selected="true"]').dataset.tab`);
    const read = (script) => app.call('e2e_pane_read', { id, script });
    await until('the film', () => read('document.querySelector("video")?.videoWidth > 0 && !document.querySelector("video").paused').catch(() => false), { timeout: 15000 });
    await app.click(`button[aria-label^="${t('Küçük oynatıcı (video)')}"]`);
    await until('the small player', () => read('!!document.pictureInPictureElement'));
    film = id;
    await pickTab('table');
    await loaded('table');
  }, { wait: 1500, beside: true, close: async () => {
    await app.evaluate(`document.querySelector('[role="tab"][data-tab="${film}"]').click()`);
    await key('w');
    await pickTab('trail');
    await loaded('trail');
  } });
  await screen('split', async () => {
    await more('Görünüm', 'Bölünmüş görünüm');
    await until('two pages', async () => (await views()).filter((v) => v.visible && v.label.startsWith('pane-')).length === 2);
  }, { wait: 1800, close: () => more('Görünüm', 'Bölünmüş görünüm') });
  await screen('shield', async () => {
    await pickTab('news');
    await loaded('news');
    await sleep(1500);
    await app.click('[data-protecting]');
  }, { close: escape });
  await screen('xray', () => more('Bu sayfa', 'X-Ray aç/kapat'), { close: () => more('Bu sayfa', 'X-Ray aç/kapat') });
  await screen('private', () => key('n', true, true), { close: () => key('w') });
  await screen('themes', () => more('Görünüm', 'Tema Stüdyosu'), { close: escape });
  await key('t');
  await screen('settings-look', () => section('Görünüm'));
  await screen('settings-vault', () => section('Kasa'));
  await screen('settings-speed', () => section('Performans'));
  await screen('draw', async () => {
    await go('kuzgun://studio');
    await app.click(`//button[@role="tab" and normalize-space()="${t('Çizim')}"]`);
    const field = `input[type=file][aria-label="${t('Görsel veya çizim projesi')}"]`;
    await app.waitFor(field);
    const [head, a, b, c, d] = lang === 'tr' ? ['Elektrik faturası', 'Abone: Örnek Kişi', 'Adres: Deneme Sokak 1', 'Tutar: 412,60 TL', 'Son ödeme: 5 Ocak'] : ['Electricity bill', 'Customer: Sample Person', 'Address: 1 Example Street', 'Amount: 412.60', 'Due: 5 January'];
    await app.evaluate(`(async () => { const c = document.createElement('canvas'); c.width = 1100; c.height = 720; const x = c.getContext('2d'); x.fillStyle = '#fbfaf6'; x.fillRect(0, 0, 1100, 720); x.fillStyle = '#17324a'; x.fillRect(0, 0, 1100, 96); x.fillStyle = '#fff'; x.font = '600 38px "Segoe UI"'; x.fillText(${JSON.stringify(head)}, 48, 62); x.fillStyle = '#20262d'; x.font = '27px "Segoe UI"'; ${JSON.stringify([a, b, c, d])}.forEach((w, i) => x.fillText(w, 48, 180 + i * 62)); const v = [70, 96, 84, 120, 150, 132]; v.forEach((h, i) => { x.fillStyle = i === 4 ? '#d2703c' : '#5ba9b8'; x.fillRect(620 + i * 68, 420 - h * 1.6, 44, h * 1.6); }); const blob = await new Promise((r) => c.toBlob(r)); const box = new DataTransfer(); box.items.add(new File([blob], ${JSON.stringify(say('fatura.png', 'bill.png'))}, { type: 'image/png' })); const f = document.querySelector(${JSON.stringify(field)}); f.files = box.files; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await app.waitFor('[data-testid="shot-canvas"][data-page="1100x720"]');
    await sleep(600);
    const at = (x, y) => app.evaluate(`(() => { const s = document.querySelector('.kz-paper').getBoundingClientRect(); return [s.left + ${x} * s.width / 1100, s.top + ${y} * s.width / 1100]; })()`);
    const drag = async (from, to) => {
      const [p, q] = [await at(...from), await at(...to)];
      const mouse = (type, [x, y]) => app.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
      await mouse('mousePressed', p);
      for (let i = 1; i <= 6; i++) await mouse('mouseMoved', [p[0] + ((q[0] - p[0]) * i) / 6, p[1] + ((q[1] - p[1]) * i) / 6]);
      await mouse('mouseReleased', q);
      await sleep(120);
    };
    await app.click(label('Karart'));
    // From the first letter after the colon to the end of the line.
    const line = (words) => app.evaluate(`(() => { const x = document.createElement('canvas').getContext('2d'); x.font = '27px "Segoe UI"'; return [48 + x.measureText(${JSON.stringify(words.split(': ')[0] + ': ')}).width - 3, 56 + x.measureText(${JSON.stringify(words)}).width]; })()`);
    for (const [words, y] of [[a, 148], [b, 210]]) {
      const [from, to] = await line(words);
      await drag([from, y], [to, y + 42]);
    }
    await app.click(label('Dikdörtgen'));
    await drag([36, 266], [330, 324]);
    await app.click(label('Ok'));
    await drag([800, 130], [905, 172]);
  }, { wait: 700 });
  await screen('update-ready', async () => {
    await section('Yazılım güncelleme');
    await sleep(600);
    await app.call('e2e_update', { version: '3.0.1', notes: say('## Yenilikler\n- Küçük düzeltmeler', '## New\n- Small fixes') });
  });
  // Colours and weather on the same page, one after another: the pairs of the "look" part of the site.
  const looks = DARK ? ['graphite', 'midnight', 'ocean', 'forest', 'obsidian', 'titanium'] : ['porcelain', 'glacier', 'lavender', 'champagne', 'rose_quartz'];
  if (!only || only.test('look-')) {
    for (const preset of looks) await dressed({ [DARK ? 'preset' : 'light_preset']: preset, accent_auto: true, wallpaper: { ...plain.wallpaper, id: '' }, atmosphere: { ...plain.atmosphere, id: '' } }, `look-${preset}`);
  }
  if (!only || only.test('scene-')) {
    for (const [scene, id] of [['snow', 'mountain'], ['rain', 'lykia'], ['sakura', 'lykia'], ['aurora', 'night']]) {
      await update(() => ({ theme: { [DARK ? 'preset' : 'light_preset']: looks[0], wallpaper: { ...plain.wallpaper, id }, atmosphere: { ...plain.atmosphere, id: scene } } }));
      await again();
      await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
      await app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await key('t');
      await screen(`scene-${scene}`, undefined, { wait: 5000 });
    }
  }
} finally {
  app?.stop();
  await pages.close();
}
console.log(missed.length ? `missed:\n  ${missed.join('\n  ')}` : 'none missed');
if (missed.length) process.exitCode = 1;
