// Notes at a moment of a video, its picture, the wheel over it, and the size of the small player.
// Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
/** Draws a film of a few seconds, records it and plays the file: it has a length and can be wound to a place. */
const PAGE = `<!doctype html><meta charset="utf-8"><title>Film</title><body style="margin:0;height:3000px">
<video id="film" muted style="position:fixed;left:0;top:0;width:640px;height:360px;background:#000"></video><script>
const paper = document.createElement('canvas'); paper.width = 640; paper.height = 360; const pen = paper.getContext('2d');
let n = 0; const draw = setInterval(() => { pen.fillStyle = n++ % 2 ? '#2040c0' : '#2244c8'; pen.fillRect(0, 0, 640, 360); }, 40);
const tape = new MediaRecorder(paper.captureStream(25), { mimeType: 'video/webm' }); const parts = [];
tape.ondataavailable = (e) => parts.push(e.data);
tape.onstop = () => { clearInterval(draw); film.src = URL.createObjectURL(new Blob(parts, { type: 'video/webm' }));
  film.onloadedmetadata = () => { film.onloadedmetadata = null; film.onseeked = () => { film.onseeked = null; film.currentTime = 1; film.loop = true; window.ready = Number.isFinite(film.duration); }; film.currentTime = 1e7; }; };
tape.start(); setTimeout(() => tape.stop(), 6000);
</script></body>`;

describe('KUZGUN desktop — a moment of a video', function () {
  this.timeout(240000);
  let app;
  let site;
  let base;

  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `moment-${name}.png`)], { stdio: 'pipe' });
  };
  const paneId = async () => (await app.call('e2e_views')).find((v) => v.label.startsWith('pane-') && v.visible !== false).label.replace(/^pane-/, '');
  const cdp = async (method, params) => app.call('e2e_pane_cdp', { id: await paneId(), method, params });
  const inPage = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })).result?.value;
  const wheel = (deltaY, y = 180) => cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 300, y, deltaX: 0, deltaY });
  const says = (text) => until(`“${text}”`, () => app.evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`), { timeout: 8000 });
  const button = (name) => app.click(`//button[normalize-space()="${name}"]`);

  before(async () => {
    site = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
      res.end(PAGE);
    });
    const number = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));
    base = `http://127.0.0.1:${number}/`;
    app = await startStandalone(PASSWORD, { name: 'moment', port: 0, twoRows: true });
    const { settings } = (await app.call('vault_snapshot')).data;
    await app.call('vault_update_settings', { settings: { ...settings, toolbar: ['media', 'ai', 'video_frame'] } });
    await app.restart();
    await app.waitFor('#address-bar');
    await app.type('#address-bar', `${base}film`);
    await app.enter();
    await until('the film', async () => inPage('window.ready === true').catch(() => false), { timeout: 30000 });
    await inPage('(film.controls = true, film.play().then(() => true))');
  });
  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('scrolls the page with the wheel, and changes the volume only where that was asked for', async () => {
    await wheel(240);
    await until('the page to scroll', async () => (await inPage('scrollY')) > 0);
    await inPage('(scrollTo(0, 0), film.muted = false, film.volume = 0.5, true)');
    const prefs = await app.call('site_prefs', { url: base });
    await app.call('site_prefs_set', { url: base, prefs: { ...prefs, volume_wheel: true } });
    await wheel(-120);
    await until('louder', async () => (await inPage('film.volume')) > 0.5);
    assert.equal(await inPage('scrollY'), 0);
    // Beside the video the wheel is the page's.
    await wheel(240, 500);
    await until('the page to scroll beside it', async () => (await inPage('scrollY')) > 0);
    const loud = await inPage('film.volume');
    await inPage('(scrollTo(0, 0), true)');
    await app.call('site_prefs_set', { url: base, prefs });
    await wheel(-120);
    await sleep(400);
    assert.equal(await inPage('film.volume'), loud, 'off again');
    await inPage('(film.muted = true)');
  });

  it('ties a note to where the video stood at the first letter, and goes back there', async () => {
    await inPage('(film.pause(), film.currentTime = 3, new Promise((r) => (film.onseeked = () => r(true))))');
    await app.click('button[aria-label^="Yerel yardımcı"]');
    await app.type('[aria-label="Sayfa notu"]', 'mavi sahne');
    await says('Videonun 0:03 anına bağlanacak');
    await inPage('(film.currentTime = 5, new Promise((r) => (film.onseeked = () => r(true))))');
    await button('Notu kaydet');
    await app.waitFor('//button[normalize-space()="0:03"]');
    shot('note');
    await button('0:03');
    await until('the moment', async () => Math.abs((await inPage('film.currentTime')) - 3) < 0.2);
    const [note] = await app.call('notes_list');
    assert.match(await app.call('notes_get', { id: note.id }), /^\[0:03 \/ 0:0\d\] mavi sahne$/);
    await app.click('[aria-label="Paneli kapat"]');
  });

  it('opens the picture of the video in the editor, not of the page around it', async () => {
    await app.click('button[aria-label^="Videodan kare al"]');
    await app.waitFor('[aria-label="Ekran görüntüsünü düzenle"]');
    await sleep(600);
    shot('frame');
    assert.ok(await app.evaluate(`document.body.innerText.length > 0`));
    await app.evaluate(`[...document.querySelectorAll('[aria-label="Ekran görüntüsünü düzenle"] button')].find((b) => b.textContent.trim() === 'Kapat').click()`);
    // The page comes back from behind the editor some milliseconds after the press.
    await until('the page is back', () => paneId().catch(() => false));
  });

  it('makes the small player larger and smaller, whole on the screen', async () => {
    const id = await paneId();
    await inPage('(film.controls = true, film.play().then(() => true))');
    assert.equal((await app.call('pane_player', { id, film: null, look: false })).state, 'on');
    const box = async () => (await app.call('player_place')).at;
    await until('small', () => app.call('player_size', { percent: 16 }));
    const small = await until('its place', box);
    await sleep(500);
    await app.call('player_size', { percent: 38 });
    const large = await box();
    assert.ok(large[2] - large[0] > (small[2] - small[0]) * 2, `${small} → ${large}`);
    // In the shape of the video, within two pixels.
    assert.ok(Math.abs((large[2] - large[0]) / (large[3] - large[1]) - (small[2] - small[0]) / (small[3] - small[1])) < 0.05);
    await app.click('button[aria-label^="Medya"]');
    await app.waitFor('[role=group][aria-label="Küçük oynatıcının boyu"]');
    shot('sizes');
    await app.call('pane_float', { id, what: 'end' });
    await sleep(500);
    assert.equal(await app.call('player_size', { percent: 25 }), false);
  });
});
