// Needs the desktop to itself: the way back is pressed in the engine's own player with the real pointer, which is put
// back afterwards. Runs without WebDriver.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const powershell = (script, ...args) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', script), ...args.map(String)], { encoding: 'utf8' });

describe('KUZGUN desktop — back from the small player', function () {
  this.timeout(90000);
  let app;
  let site;
  before(async () => {
    site = await startSite();
    app = await startStandalone('Synthetic-Way-Back!3110', { name: 'player-front', port: 9397, env: { KUZGUN_E2E_INSTALLED: '1' } });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  it('brings the video’s own tab forward and lets it play on', async () => {
    const active = () => app.evaluate(`document.querySelector('[role="tab"][data-tab][aria-selected="true"]').dataset.tab`);
    const id = await active();
    const read = (script) => app.call('e2e_pane_read', { id, script });
    await app.type('#address-bar', `${site.url}film?v=1`);
    await app.enter();
    await until('the page', () => read(`document.readyState === 'complete' && !!window.__kz`).catch(() => false));
    await until('the film', async () => {
      for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id, method: 'Input.dispatchMouseEvent', params: { type, x: 60, y: 60, button: 'left', clickCount: 1 } });
      return read('!!film.srcObject && film.videoWidth > 0 && !film.paused');
    }, { timeout: 8000, interval: 300 });
    await app.click('button[aria-label^="Küçük oynatıcı (video)"]');
    await until('the video in the corner', () => read('!!document.pictureInPictureElement'), { timeout: 6000 });
    await app.click('button[aria-label="Yeni sekme"]:not([role="tab"])');
    await until('another tab in front', async () => (await active()) !== id);
    // A page that takes its video back by itself brings nothing forward.
    await read('(document.exitPictureInPicture(), 1)');
    await sleep(700);
    assert.notEqual(await active(), id);
    await app.evaluate(`document.querySelector('[role="tab"][data-tab="${id}"]').click()`);
    await app.click('button[aria-label^="Küçük oynatıcı (video)"]');
    await until('the video in the corner again', () => read('!!document.pictureInPictureElement'), { timeout: 6000 });
    await app.click('button[aria-label="Yeni sekme"]:not([role="tab"])');
    await until('another tab in front', async () => (await active()) !== id);
    const window = JSON.parse(powershell('identity.ps1', '-RootId', app.pids()[0])).windows.find((w) => w.class.startsWith('Chrome_WidgetWin_') && w.offered);
    await sleep(1300);
    // The user pressed something in the player and then went elsewhere: from there on the page cannot bring anything forward.
    powershell('real-pointer.ps1', '-Window', window.hwnd, '-Press', '(?i)sesi|sustur|mute', '-Patience', 40);
    await sleep(1300); // our own press counts as somebody using the computer
    const main = JSON.parse(powershell('identity.ps1', '-RootId', app.pids()[0])).windows.find((w) => w.pid === app.pids()[0] && w.offered);
    powershell('real-pointer.ps1', '-Window', main.hwnd, '-Press', '(?i)^adres', '-IdleSeconds', 1);
    await sleep(600);
    await read('(document.exitPictureInPicture(), 1)');
    await sleep(700);
    assert.notEqual(await active(), id);
    await app.evaluate(`document.querySelector('[role="tab"][data-tab="${id}"]').click()`);
    await app.click('button[aria-label^="Küçük oynatıcı (video)"]');
    await until('the video in the corner once more', () => read('!!document.pictureInPictureElement'), { timeout: 6000 });
    await app.click('button[aria-label="Yeni sekme"]:not([role="tab"])');
    await until('another tab in front', async () => (await active()) !== id);
    const last = JSON.parse(powershell('identity.ps1', '-RootId', app.pids()[0])).windows.find((w) => w.class.startsWith('Chrome_WidgetWin_') && w.offered);
    powershell('real-pointer.ps1', '-Window', last.hwnd, '-Press', '(?i)sekme|back to tab', '-IdleSeconds', 1);
    await until('the film’s tab in front', async () => (await active()) === id, { timeout: 4000 });
    assert.equal(await read('!film.paused && !document.pictureInPictureElement'), true);
    // The cross stops a recorded film (a live one it cannot), and is no way back, not even when the page starts it again
    // at once. The way back still works in the film after that.
    await read(`(async () => {
      const tape = [], r = new MediaRecorder(film.srcObject);
      r.ondataavailable = (e) => tape.push(e.data);
      r.onstop = () => { film.srcObject = null; film.loop = true; film.muted = false; film.src = URL.createObjectURL(new Blob(tape)); film.play().then(() => (window.recorded = true)); };
      r.start();
      setTimeout(() => r.stop(), 5000);
      // Whether the engine says first that the film stopped or first that it left the player.
      film.addEventListener('pause', () => { if (!film.srcObject) { window.again = true; film.play(); } });
    })(), 1`);
    await until('the recorded film', () => read('window.recorded === true && film.videoWidth > 0'), { timeout: 9000 });
    for (const [button, back] of [['(?i)^(kapat|close)', false], ['(?i)sekme|back to tab', true]]) {
      if ((await active()) !== id) await app.evaluate(`document.querySelector('[role="tab"][data-tab="${id}"]').click()`);
      await until('the film’s tab', async () => (await active()) === id);
      await read('window.again = false');
      await app.click('button[aria-label^="Küçük oynatıcı (video)"]');
      await until(`the film in the corner, then ${button}`, () => read('!!document.pictureInPictureElement'), { timeout: 6000 }).catch(async (e) => {
        throw new Error(`${e.message}; the window says: ${await app.evaluate(`[...document.querySelectorAll('[role="status"], [role="alert"]')].map((x) => x.textContent).join(' | ')`)}; the page: ${await read('JSON.stringify([film.paused, film.readyState, film.videoWidth, document.visibilityState, document.pictureInPictureEnabled])')}`);
      });
      await app.click('button[aria-label="Yeni sekme"]:not([role="tab"])');
      await until('another tab in front', async () => (await active()) !== id);
      await sleep(1300);
      const player = JSON.parse(powershell('identity.ps1', '-RootId', app.pids()[0])).windows.find((w) => w.class.startsWith('Chrome_WidgetWin_') && w.offered);
      powershell('real-pointer.ps1', '-Window', player.hwnd, '-Press', button, '-IdleSeconds', 1);
      await until('the player gone', () => read('!document.pictureInPictureElement'), { timeout: 4000 });
      await sleep(900);
      assert.equal(await read('window.again'), !back, 'only the cross stops the film');
      assert.equal(await read('!film.paused'), true);
      assert.equal((await active()) === id, back);
    }
  });

  it('thrown, the small player glides on and lies against the edge; put down, it stays where the hand left it', async () => {
    await app.click('button[aria-label="Yeni sekme"]:not([role="tab"])');
    await sleep(300);
    const id = await app.evaluate(`document.querySelector('[role="tab"][data-tab][aria-selected="true"]').dataset.tab`);
    const read = (script) => app.call('e2e_pane_read', { id, script });
    await app.type('#address-bar', `${site.url}film?v=0`);
    await app.enter();
    await until('the page', () => read(`document.readyState === 'complete' && location.search === '?v=0' && !!window.__kz`).catch(() => false));
    await until('the film', async () => {
      for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id, method: 'Input.dispatchMouseEvent', params: { type, x: 60, y: 60, button: 'left', clickCount: 1 } });
      return read('!!film.srcObject && film.videoWidth > 0 && !film.paused');
    }, { timeout: 8000, interval: 300 });
    await app.click('button[aria-label^="Küçük oynatıcı (video)"]');
    await until('the video in the corner', () => read('!!document.pictureInPictureElement'), { timeout: 6000 });
    await until('a small one', () => app.call('player_size', { percent: 16 }));
    await sleep(500);
    const window = JSON.parse(powershell('identity.ps1', '-RootId', app.pids()[0])).windows.find((w) => w.class.startsWith('Chrome_WidgetWin_') && w.offered);
    const drag = (by, ...more) => JSON.parse(powershell('real-pointer.ps1', '-Window', window.hwnd, '-Drag', by, ...more));
    const place = async () => (await app.call('player_place')).at;
    const free = (way) => way.filter((p) => !p.held);
    // Held still before it is let go: it lies where the hand put it, and that place is remembered. (Windows itself
    // takes a few pixels before it begins to move a window, and may be set to move it only at the end.)
    const [x] = await place().then((at) => at ?? [0]);
    const put = free(drag('-500,-300', '-Rest', '-IdleSeconds', 1)).at(-1);
    assert.ok(Math.abs(x - 500 - put.x) <= 24, `put at ${put.x}, from ${x}`);
    assert.deepEqual((await place()).slice(0, 2), [put.x, put.y]);
    await sleep(1300);
    // Let go in full movement: on by many small steps, never back, soon at rest, and the end is the remembered place.
    const way = free(drag('-450,0', '-IdleSeconds', 1));
    const end = way.at(-1);
    assert.ok(way.length >= 6, `${way.length} steps: ${JSON.stringify(way)}`);
    assert.ok(way.every((p, i) => !i || p.x <= way[i - 1].x), JSON.stringify(way));
    assert.ok(put.x - end.x > 450 + 30 && put.x - end.x < 450 + 160 && end.ms < 400, JSON.stringify(way));
    assert.equal((await place())[0], end.x);
    // Without movement it is there at once, at the same kind of place.
    const { theme } = (await app.call('vault_snapshot')).data;
    await app.call('vault_update_theme', { theme: { ...theme, motion: 'off' } });
    await sleep(1300);
    const plain = free(drag('450,0', '-IdleSeconds', 1));
    assert.ok(plain.length <= 3 && plain.at(-1).x - end.x > 450 + 30, JSON.stringify(plain));
    await app.call('vault_update_theme', { theme });
    await read('(document.exitPictureInPicture(), 1)');
    await sleep(700);
  });
});
