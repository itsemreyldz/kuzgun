// The first screens somebody meets, as Windows shows them, with what was measured on each:
//   node review-first.mjs <dark|light> [output folder] [only these names, a pattern]
// First run, lock, new tab, live page (1, 2 and 12 tabs, narrow and wide, address in and out of focus) and the Shield card, once in a new
// profile and once in one that comes from 2.0.1. Synthetic portable copy only; no page outside this machine is opened.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT, sleep, TWO_ROWS, until } from '../test/helpers.mjs';
import { startSite } from '../test/server.mjs';
import { startStandalone } from '../test/standalone.mjs';

const look = process.argv[2] === 'light' ? 'light' : 'dark';
const output = resolve(process.argv[3] || join(ROOT, 'shots', 'first', look));
const only = process.argv[4] ? new RegExp(process.argv[4], 'i') : null;
mkdirSync(output, { recursive: true });
const PASSWORD = 'Synthetic-Layout!740';
const mode = look === 'light' ? 'light' : 'obsidian';
const run = (script, ...args) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', script), ...args], { stdio: 'pipe' });

/** What is on screen, in CSS pixels. */
const MEASURE = `(() => {
  const box = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10); };
  const small = [...document.querySelectorAll('button, [role=tab], a[href], input:not(.sr-only)')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && (r.width < 24 || r.height < 24) && !e.closest('.sr-only'); }).map((e) => e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30));
  const over = document.documentElement.scrollWidth - innerWidth;
  const at = document.querySelector('#address-bar')?.closest('.kz-well, form, [data-room] > *')?.getBoundingClientRect();
  return { window: [innerWidth, innerHeight], scale: devicePixelRatio, top: box('.kz-frame, header'), address: box('#address-bar'), well: at && [at.left, at.top, at.width, at.height].map(Math.round), offCentre: at && Math.round(at.left + at.width / 2 - innerWidth / 2), card: box('.kz-pane'), shield: box('[role=dialog]'), search: box('.kz-search'), tooSmall: small, overflow: Math.max(0, over) };
})()`;

let app;
const report = [];
const missed = [];
const site = await startSite();
const take = async (name, shell, pid) => {
  if (only && !only.test(name)) return;
  run('shot-windows.ps1', '-ProcessId', String(pid), '-Out', join(output, `${name}.png`));
  const seen = await shell.evaluate(MEASURE);
  const page = (await shell.evaluate(`window.__TAURI_INTERNALS__.invoke('e2e_views').catch(() => [])`)).find((v) => v.visible && !['main', 'popup'].includes(v.label));
  report.push({ name, ...seen, page: page && { x: page.x, y: page.y, w: page.w ?? page.width, h: page.h ?? page.height } });
};
const step = async (name, open, wait = 700) => {
  try {
    await open?.();
    await sleep(wait);
    await take(name, app, app.pids()[0]);
  } catch (error) {
    missed.push(`${name}: ${error.message.split('\n')[0]}`);
  }
};
const size = async (width, height) => {
  run('resize.ps1', '-ProcessId', String(app.pids()[0]), '-Width', String(width), '-Height', String(height));
  await sleep(500);
};
const key = (name, ctrlKey = true, shiftKey = false) =>
  app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({ key: name, ctrlKey, shiftKey, bubbles: true, cancelable: true })}))`);
const visit = async (address) => {
  await app.type('#address-bar', address);
  await app.enter();
  await until(address, async () => (await app.call('e2e_views')).some((v) => v.visible && v.label !== 'main' && v.label !== 'popup'), { timeout: 20000 });
  await app.evaluate('document.activeElement?.blur()');
};

async function firstRun(shell) {
  await shell.waitFor('#ob-h0');
  await shell.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: look }] });
  await shell.evaluate(`window.__TAURI_INTERNALS__.invoke('shell_theme', ${JSON.stringify({ mode, light: look === 'light' })})`);
  const say = async (name) => (await sleep(700), take(name, shell, shell.pid()));
  await say('08-1-karsilama');
  await shell.click('main footer button:last-child');
  await shell.waitFor('#ob-h1');
  await say('08-2-kullanim');
  await shell.click('[data-way=protected] input');
  await say('08-2b-kullanim-secili');
  await shell.click('//button[normalize-space()="Devam"]');
  await say('08-4-parola');
  await shell.type('main form input', PASSWORD);
  await shell.type('//label[normalize-space()="Parolayı doğrulayın"]/../input', PASSWORD);
  await shell.click('[data-testid=no-recovery]');
  await shell.click('//button[normalize-space()="Kasayı oluştur"]');
  await shell.waitFor('[data-extra=look]', 60000);
  await say('08-3-hazir');
  for (const extra of ['import', 'look', 'privacy']) {
    await shell.click(`[data-extra=${extra}]`);
    await say(`08-3-${extra}`);
    await shell.click('//button[normalize-space()="Tamam"]');
  }
  await shell.click('//button[normalize-space()="KUZGUN’u başlat"]');
  await shell.waitFor('#address-bar');
}
const wear = async () => {
  const { data } = await app.call('vault_snapshot');
  await app.call('vault_update_theme', { theme: { ...data.theme, mode } });
  await app.call('shell_theme', { mode, light: look === 'light' });
  await app.call('vault_update_settings', { settings: { ...data.settings, capture_guard: false } });
};

try {
  app = await startStandalone(PASSWORD, { name: `first-${look}`, beforeCreate: firstRun });
  await wear();
  await app.restart(undefined, { open: false });
  await step('08-5-kilit', () => app.waitFor('input[type=password]'));
  await app.type('input[type=password]', PASSWORD);
  await app.click('//button[normalize-space()="Kasayı aç"]');
  await app.waitFor('#address-bar');
  await step('09-1-yeni-sekme-bos', () => app.evaluate('document.activeElement?.blur()'), 1200);
  await step('09-2-yeni-sekme-odakta', () => app.evaluate(`document.querySelector('.kz-search input').focus()`));
  for (const [title, url] of [['Vikipedi', 'https://tr.wikipedia.org/'], ['GitHub', 'https://github.com/'], ['Mozilla', 'https://www.mozilla.org/'], ['Rust', 'https://doc.rust-lang.org/'], ['MDN', 'https://developer.mozilla.org/']]) await app.call('vault_add_bookmark', { title, url, folder: '' });
  await app.restart();
  await step('09-3-yeni-sekme-dolu', undefined, 1200);
  await step('10-1-canli-sayfa', () => visit(`${site.url}makale`), 1200);
  await step('10-2-adres-odakta', () => app.evaluate(`(() => { const e = document.querySelector('#address-bar'); e.focus(); e.select(); })()`));
  await app.evaluate('document.activeElement?.blur()');
  await step('10-3-kalkan', () => app.click('[aria-label="Kalkan denetimi"]'), 900);
  await key('Escape', false);
  await step('10-4-iki-sekme', async () => (await key('t'), await visit(`${site.url}prototype`)), 1000);
  await step('10-5-koyu-sayfa', async () => { const id = await app.evaluate(`document.querySelector('[role=tab][aria-selected=true]').dataset.tab`); await app.call('e2e_pane_eval', { id, script: `document.documentElement.style.background='#101418';document.body.style.cssText='background:#101418;color:#e8edf2'` }); });
  await step('10-6-dar', () => size(900, 600));
  await size(1266, 792);
  for (let i = 0; i < 10; i++) await key('t');
  await step('10-7-on-iki-sekme', () => visit(`${site.url}makale`), 1000);
  await step('10-8-on-iki-sekme-dar', () => size(900, 600));
  await step('10-9-genis', () => size(1840, 900), 900);
  await size(1266, 792);
  // Who comes from 2.x keeps the two rows; the way to the single one is offered.
  await app.call('vault_update_settings', { settings: { ...(await app.call('vault_snapshot')).data.settings, ...TWO_ROWS } });
  await app.call('e2e_from_two');
  await step('11-1-eski-profil', async () => (await app.restart(), await app.waitFor('#address-bar')), 1200);
  await step('11-2-eski-profil-sade', () => app.click('//button[normalize-space()="Sade Lykia düzenini uygula"]'), 900);
} finally {
  app?.stop();
  await site.close();
}
writeFileSync(join(output, 'olcum.json'), JSON.stringify(report, null, 1));
for (const r of report) console.log(r.name, JSON.stringify({ window: r.window, top: r.top, address: r.address, offCentre: r.offCentre, card: r.card, search: r.search, page: r.page, overflow: r.overflow }), r.tooSmall.length ? `SMALL ${r.tooSmall.join(' | ')}` : '');
console.log('pictures', report.length, 'missed', missed.length ? `\n  ${missed.join('\n  ')}` : 'none');
if (missed.length) process.exitCode = 1;
