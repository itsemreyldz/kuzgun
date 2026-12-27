// Short films of the interface moving, for a person to look at: node review-motion.mjs <output folder>
// Takes KUZGUN's own window only (see scripts/promo/capture.mjs), of a synthetic copy. Smoothness is not judged here:
// a film has 60 pictures a second whatever the screen did. measure-frames.mjs measures that.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { FFMPEG, place, record, windowOf } from '../../scripts/promo/capture.mjs';
import { sleep, until, RUN } from '../test/helpers.mjs';
import { startSite } from '../test/server.mjs';
import { startStandalone } from '../test/standalone.mjs';

const output = process.argv[2];
if (!output) throw new Error('an output folder is needed');
mkdirSync(output, { recursive: true });
const raw = join(RUN, 'motion-raw');
mkdirSync(raw, { recursive: true });
const site = await startSite();
const app = await startStandalone('Synthetic-Layout!740', { name: 'motion', port: 0 });
let made = 0;
// Windows may ask for less motion; the films are about the motion.
const calm = () => app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
const run = (script) => app.evaluate(`(() => { ${script} })()`);

/** A still window sends no pictures, and the recorder waits for one before it stops: two pixels in the corner change. */
const nudge = () => run(`let e = document.getElementById('kz-nudge'); if (!e) { e = document.createElement('div'); e.id = 'kz-nudge'; e.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;z-index:99999;pointer-events:none'; document.body.append(e); } e.style.background = e.style.background === 'rgb(9, 9, 11)' ? 'rgb(11, 11, 14)' : 'rgb(9, 9, 11)';`);

async function film(name, act) {
  const file = join(raw, `${made + 1}.mkv`);
  const hwnd = windowOf(app.pids()[0]);
  place(hwnd, 1440, 900);
  await sleep(500);
  const tape = record(hwnd, file, { nudge });
  for (let n = 0; n < 8; n++) (await nudge(), await sleep(180));
  await act();
  await sleep(700);
  await tape.stop();
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '0.8', '-i', file, '-vf', 'scale=1440:-2', '-c:v', 'libx264', '-crf', '24', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', join(output, `${String(++made).padStart(2, '0')}-${name}.mp4`)]);
}

try {
  const { data } = await app.call('vault_snapshot');
  await app.call('vault_update_settings', { settings: { ...data.settings, capture_guard: false } });
  await app.call('vault_update_theme', { theme: { ...data.theme, mode: 'light' } });
  await app.restart();
  await app.waitFor('#address-bar');
  await calm();
  await film('sekme-açma-ve-kapatma', async () => {
    for (let n = 0; n < 3; n++) (await app.click('[aria-label="Yeni sekme"]:not([role="tab"])'), await sleep(450));
    for (let n = 0; n < 3; n++) {
      await run(`const t = document.querySelectorAll('[role=tab][data-tab]'); t[t.length - 1].parentElement.querySelector('button[aria-label$="sekmesini kapat"]').click();`);
      await sleep(450);
    }
  });
  await film('yan-panel', async () => {
    for (let n = 0; n < 2; n++) {
      await app.click('[aria-label^="Parolalar"]');
      await sleep(900);
      await run(`document.querySelector('aside [aria-label="Kapat"], aside [aria-label="Paneli kapat"]').click();`);
      await sleep(600);
    }
  });
  await app.type('#address-bar', 'kuzgun://settings');
  await app.enter();
  await app.waitFor('[data-testid=settings]');
  await app.click('//nav[@aria-label="Ayar bölümleri"]//button[normalize-space()="Görünüm"]');
  await app.waitFor('.kz-segment-option');
  await film('açık-ve-koyu-tema', async () => {
    for (const name of ['Koyu tema', 'Açık tema', 'Koyu tema']) {
      await run(`[...document.querySelectorAll('.kz-segment-option')].find((e) => e.textContent.trim() === '${name}').click();`);
      await sleep(1000);
    }
  });
  await app.type('#address-bar', `${site.url}makale`);
  await app.enter();
  await until('the page', async () => (await app.call('e2e_views')).some((v) => v.visible && v.url?.endsWith('/makale')), { timeout: 15000 });
  await sleep(800);
  await film('canlı-sayfanın-yanında-panel', async () => {
    await app.click('[aria-label^="Parolalar"]');
    await sleep(1000);
    await run(`document.querySelector('aside [aria-label="Kapat"], aside [aria-label="Paneli kapat"]').click();`);
    await sleep(800);
  });
  await film('bağlantıya-göz-atma', async () => {
    const page = (await app.call('e2e_views')).find((v) => v.visible && v.url?.endsWith('/makale')).label.slice('pane-'.length);
    const at = await app.call('e2e_pane_read', { id: page, script: `(() => { const a = Object.assign(document.createElement('a'), { href: ${JSON.stringify(`${site.url}second`)}, textContent: 'Bağlantı' }); a.style.cssText = 'position:fixed;left:60px;top:90px;padding:12px;background:#fff;color:#1f5f86'; document.body.append(a); const r = a.getBoundingClientRect(); return { x: r.x + 20, y: r.y + 12 }; })()` });
    // 1 is Alt.
    for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id: page, method: 'Input.dispatchMouseEvent', params: { type, ...at, button: 'left', clickCount: 1, modifiers: 1 } });
    await sleep(1600);
    await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await sleep(900);
  });
  console.log(`${made} films in ${output}`);
} finally {
  app.stop();
  await site.close();
  rmSync(raw, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
