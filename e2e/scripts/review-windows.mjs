// Every screen as Windows shows it, live pages and floating menus included: node review-windows.mjs <dark|light> [only these names, a pattern] [--rows]
// The window wears the single row of a new profile; --rows gives it the two rows of 2.x. Pictures go to shots/windows/<mode>[-rows]/. Synthetic portable copy only; no page outside this machine is opened.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pickInMore, pickInPopup, ROOT, sleep, until } from '../test/helpers.mjs';
import { startSite } from '../test/server.mjs';
import { startStandalone } from '../test/standalone.mjs';
import { lookAudit } from './look-audit.mjs';

const look = process.argv[2] === 'light' ? 'light' : 'dark';
const mode = look === 'light' ? 'light' : 'obsidian';
const twoRows = process.argv.includes('--rows');
const output = join(ROOT, 'shots', 'windows', twoRows ? `${look}-rows` : look);
const only = process.argv[3] && process.argv[3] !== '--rows' ? new RegExp(process.argv[3], 'i') : null;
if (!only) rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const PASSWORD = 'Synthetic-Layout!740';
const TOOLS = ['Tema Stüdyosu', 'Sayfa araçları', 'Sayfayı özetle', 'Okuma görünümü', 'Yerel yardımcı', 'Sayfa ajanı', 'Medya ve sesli dinle', 'Sepet', 'Çevrimdışı çanta', 'Yerel hafıza', 'Çalışma tuvali', 'Stüdyo', 'Sistem Durumu', 'Takip ve makrolar', 'Dosya istasyonu', 'Komut halkası', 'QR ile aktar', 'Cihaz Eşitleme', 'Eklentiler', 'X-Ray aç/kapat'];
const SECTIONS = ['Görünüm', 'Gizlilik ve güvenlik', 'Arama ve temizlik', 'Gezinme', 'Performans', 'Ağ', 'Çalışma alanları', 'Kasa', 'İndirmeler', 'Ertelenen sekmeler', 'Uygulama'];
const HISTORY = [
  ['https://tr.wikipedia.org/wiki/Kuzgun', 'Kuzgun – Vikipedi'],
  ['https://github.com/rust-lang/rust', 'rust-lang/rust'],
  ['https://www.mozilla.org/', 'Mozilla'],
  ['https://developer.mozilla.org/docs/Web/CSS', 'CSS: Cascading Style Sheets | MDN'],
  ['https://docs.rs/tauri', 'tauri - Rust'],
];

let app;
let taken = 0;
const missed = [];
const picture = (pid, name, ...more) => {
  if (only && !only.test(name)) return void taken++;
  const file = `${String(++taken).padStart(2, '0')}-${name.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, '-')}.png`;
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(pid), '-Out', join(output, file), ...more], { stdio: 'pipe' });
};
const audit = lookAudit();
const site = await startSite();

async function beforeCreate(shell) {
  await shell.waitFor('#ob-h0');
  // The first screens follow Windows, which has one look at a time.
  await shell.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: look }] });
  await shell.evaluate(`window.__TAURI_INTERNALS__.invoke('shell_theme', ${JSON.stringify({ mode, light: look === 'light' })})`);
  const press = (name) => shell.click(`//button[normalize-space()="${name}"]`);
  const say = async (name) => (await sleep(1000), picture(shell.pid(), `ilk-açılış-${name}`));
  await say('karşılama');
  await press('Başla');
  await shell.click('[data-way=protected] input');
  await say('kullanım');
  await press('Devam');
  await shell.type('//label[normalize-space()="Ana parola"]/..//input', PASSWORD);
  await shell.type('//label[normalize-space()="Parolayı doğrulayın"]/../input', PASSWORD);
  await shell.click('[data-testid=no-recovery]');
  await say('parola');
  await press('Kasayı oluştur');
  await shell.waitFor('[data-extra=look]', 60000);
  await say('hazır');
  await shell.click('[data-extra=look]');
  await shell.click(`//label[normalize-space()="${look === 'light' ? 'Açık tema' : 'Koyu tema'}"]`);
  await say('görünüm');
  await press('Tamam');
  await press('KUZGUN’u başlat');
  await shell.waitFor('#address-bar');
}
const key = (name, ctrlKey = true, shiftKey = false) =>
  app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({ key: name, ctrlKey, shiftKey, bubbles: true, cancelable: true })}))`);
const popupRead = (script) => app.call('e2e_popup_read', { script });
const popupGone = () => until('the menu is gone', async () => !(await app.call('e2e_views')).some((v) => v.label === 'popup'), { timeout: 8000 });
/** One screen: open it, picture it, put everything back. A screen that does not open is reported, not hidden. */
const screen = async (name, open, { wait = 800, close, pid, more = [] } = {}) => {
  if (only && !only.test(name)) {
    taken++;
    // The page the other screens stand on is opened all the same.
    if (name === 'canlı sayfa' || name === 'kilit ekranı') await open?.();
    return;
  }
  try {
    await open?.();
    await sleep(wait);
    picture(pid ?? app.pids()[0], name, ...more);
    await audit.check(app, name);
    if ((await app.call('e2e_views')).some((v) => v.label === 'popup')) await audit.check({ evaluate: popupRead }, `${name} (menü)`);
  } catch (error) {
    missed.push(`${name}: ${error.message.split('\n')[0]}`);
  }
  await close?.();
};
const escape = async () => {
  await app.call('popup_close').catch(() => {});
  await popupGone();
  for (let i = 0; i < 2; i++) await key('Escape', false);
  await app.evaluate(`document.querySelector('aside [aria-label="Kapat"], aside [aria-label="Paneli kapat"], [role=dialog] [aria-label="Kapat"]')?.click()`);
  await sleep(400);
};
const toPage = () => app.evaluate(`[...document.querySelectorAll('[role=tab][data-tab]')].find((t) => /Uzun Makale/.test(t.getAttribute('aria-label')))?.click()`);
const visit = async (address, title) => {
  await app.type('#address-bar', address);
  await app.enter();
  if (title) await until(title, async () => (await app.call('e2e_views')).some((v) => v.visible && v.title === title), { timeout: 20000 });
};
const popupShown = (what) => until('the menu is drawn', () => popupRead(`!!document.querySelector(${JSON.stringify(what)})`).catch(() => false), { timeout: 10000 });
const menu = async (button) => {
  await popupGone();
  await sleep(400);
  await app.click(button);
  await popupShown('[role=menu]');
};
/** A tool where this arrangement keeps it: on the bar, in the menu at its left end, or in the More menu. */
const tool = async (onBar, name, from = '[aria-label="Diğer araçlar"]') => {
  if (twoRows) return app.click(onBar);
  await menu(from);
  await pickInMore(name, popupRead);
};
const PLACES = '[aria-label="Sekmeler ve çalışma alanları"]';
const settings = async (patch) => {
  const { data } = await app.call('vault_snapshot');
  await app.call('vault_update_settings', { settings: { ...data.settings, ...patch } });
};
const rightClick = (selector) =>
  app.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.bottom - 4 })); })()`);

try {
  app = await startStandalone(PASSWORD, { name: `windows-${look}`, beforeCreate, twoRows });
  const { data } = await app.call('vault_snapshot');
  await app.call('vault_update_theme', { theme: { ...data.theme, mode } });
  await app.call('shell_theme', { mode, light: look === 'light' });
  // Windows keeps the vault and private tabs out of every picture; the user's own switch lets this copy be pictured.
  await settings({ capture_guard: false });
  for (const [url, title] of HISTORY) await app.call('history_record', { url, title });
  for (const [url, title] of HISTORY.slice(0, 4)) await app.call('vault_add_bookmark', { title, url, folder: '' });
  await app.restart(undefined, { open: false });

  await screen('kilit ekranı', () => app.waitFor('input[type=password]'));
  await app.type('input[type=password]', PASSWORD);
  await app.click('//button[normalize-space()="Kasayı aç"]');
  await app.waitFor('#address-bar');
  await screen('başlangıç sayfası', undefined, { wait: 1200 });
  await screen('öneriler', async () => app.type('#address-bar', 'mo'), { close: () => key('Escape', false) });
  await screen('canlı sayfa', () => visit(`${site.url}makale`, 'Uzun Makale'), { wait: 1200 });
  await screen('başlatıcı menüsü', () => menu(twoRows ? '[aria-label="KUZGUN başlatıcı"]' : PLACES), { close: escape });
  await screen('çalışma alanları menüsü', async () => {
    if (twoRows) return menu('[aria-label^="Çalışma alanı"]');
    await menu('[aria-label="Diğer araçlar"]');
    await pickInPopup('Çalışma alanları', popupRead);
  }, { close: escape });
  await screen('diğer menüsü', () => menu('[aria-label="Diğer araçlar"]'), { close: escape });
  await screen('sekme menüsü', async () => (await popupGone(), await sleep(400), await rightClick('[role=tab][aria-selected=true]'), popupShown('[role=menu]')), { close: escape });
  await screen('komut paleti', async () => (await popupGone(), await sleep(400), await key('k'), popupShown('[role=combobox]')), { close: escape });
  await screen('sekme önizleme', () => tool('[aria-label="Tüm sekmeleri göster"]', 'Tüm sekmeler', PLACES), { close: escape });
  await screen('kalkan', () => app.click('[data-protecting], [aria-label="Kalkan denetimi"]'), { close: escape });
  await screen('parolalar', () => tool('[aria-label^="Parolalar"]', 'Parolalar'), { close: escape });
  await screen('yer imleri', () => key('b'));
  await screen('yer imi kartları', () => app.click('aside [aria-label="Kart görünümü"]'), { close: escape });
  for (const name of TOOLS) {
    await screen(name, async () => (await menu('[aria-label="Diğer araçlar"]'), pickInMore(name, popupRead)), {
      wait: 1300,
      close: async () => {
        await escape();
        await toPage();
        await sleep(300);
      },
    });
  }
  await screen('bölünmüş görünüm', async () => (await menu('[aria-label="Diğer araçlar"]'), pickInMore('Bölünmüş görünüm', popupRead)), { wait: 1500 });
  await app.restart();
  await screen('geçmiş', () => key('h'));
  await screen('indirilenler', () => key('j'));
  await key('t');
  await visit('kuzgun://settings');
  await app.waitFor('[data-testid="settings"]');
  for (const name of SECTIONS) await screen(`ayarlar ${name}`, () => app.click(`//nav[@aria-label="Ayar bölümleri"]//button[normalize-space()="${name}"]`));
  const browsing = () => app.click('//nav[@aria-label="Ayar bölümleri"]//button[normalize-space()="Gezinme"]');
  await screen('ayarlar hızlı çubuk çakışması', async () => {
    await browsing();
    const { data: now } = await app.call('vault_snapshot');
    if (!now.settings.launcher) await app.click('//button[@role="switch"][@aria-label="Hızlı çubuk"] | //div[normalize-space(text())="Hızlı çubuk"]/../../button[@role="switch"]');
    await app.evaluate(`[...document.querySelectorAll('[data-testid=settings] section[aria-label="Hızlı çubuk"]')][0]?.scrollIntoView({ block: 'center' })`);
  });
  await screen('hızlı çubuk', () => app.call('e2e_launcher_toggle'), { wait: 1800, more: ['-Alone'], close: () => app.call('e2e_launcher_toggle') });
  await screen('ayarlar kısayol haritası', async () => {
    await browsing();
    await app.evaluate(`(() => { const b = [...document.querySelectorAll('[data-testid=settings] button')].find((x) => x.textContent === 'Düzenle'); b.click(); setTimeout(() => b.scrollIntoView({ block: 'start' }), 100); })()`);
  });
  // Its key may belong to another program here; the note about that would lie over the screens that follow.
  await settings({ launcher: false });
  await screen('gizli sekme', () => key('n', true, true));
  await screen('onay penceresi', () => tool('[aria-label="Oturumu temizle"]', 'Oturumu temizle'), { close: escape });
  await screen('hata sayfası', async () => (await key('t'), await visit('https://yok.invalid/'), app.waitFor('[data-testid="error-page"]', 20000)));
  await screen('taklit adres uyarısı', async () => (await key('t'), await visit('https://paypa1.com/'), app.waitFor('[data-testid="lookalike-page"]', 20000)));
  await screen('güncelleme bildirimi', () => app.call('e2e_update', { version: '9.9.0', notes: '## Yenilikler\n- Deneme maddesi' }));
  await screen('panik ekranı', () => key('x', true, true), { wait: 1200, close: () => key('x', true, true) });
  await settings({ vertical_tabs: true, bookmarks_bar: true });
  await app.restart();
  await screen('dikey sekmeler ve yer imleri çubuğu', async () => (await key('t'), visit(`${site.url}makale`, 'Uzun Makale')), { wait: 1200 });
  await settings({ vertical_tabs: false, bookmarks_bar: false, compact_bar: true });
  await app.restart();
  await screen('tek satırlı çubuk', async () => (await key('t'), visit(`${site.url}makale`, 'Uzun Makale')), { wait: 1200 });
  // New in 3.0; after the others so that their numbers still match the pictures taken before it.
  if (twoRows) await settings({ compact_bar: false });
  await app.restart();
  await screen('ayarlar sekmeler ve düzen', async () => {
    await menu('[aria-label="Diğer araçlar"]');
    await pickInMore('Ayarlar', popupRead);
    await app.click('//nav[@aria-label="Ayar bölümleri"]//button[normalize-space()="Sekmeler ve düzen"]');
  });
  for (const id of ['lykia', 'mountain', 'aurora']) {
    await screen(`duvar kâğıdı ${id}`, async () => {
      const { data: now } = await app.call('vault_snapshot');
      await app.call('vault_update_theme', { theme: { ...now.theme, wallpaper: { ...now.theme.wallpaper, id } } });
      await app.restart();
      await key('t');
    });
  }
  await screen('yeni sekme düzenleme', () => app.click('//button[@aria-label="Sayfayı düzenle"]'));
  await screen('ayarlar hakkında', async () => {
    await app.restart();
    await menu('[aria-label="Diğer araçlar"]');
    await pickInMore('Ayarlar', popupRead);
    await app.click('//nav[@aria-label="Ayar bölümleri"]//button[normalize-space()="Hakkında"]');
    // The folder of this copy names the person at the computer; the picture is for others.
    await until('the data folder', () => app.evaluate(`(() => { const e = [...document.querySelectorAll('[data-testid=settings] *')].find((x) => !x.children.length && /KuzgunData$/.test(x.textContent)); if (e) e.textContent = '…\\\\KuzgunData'; return !!e; })()`));
  });
  await screen('lykia’da neler yeni', async () => {
    await app.call('e2e_from_two');
    await app.restart();
    await key('t');
    await app.waitFor('[data-testid=whats-new]');
  });
  console.log(look, 'pictures', taken, 'missed', missed.length ? `\n  ${missed.join('\n  ')}` : 'none');
  if (audit.report() || missed.length) process.exitCode = 1;
} finally {
  app?.stop();
  await site.close();
}
