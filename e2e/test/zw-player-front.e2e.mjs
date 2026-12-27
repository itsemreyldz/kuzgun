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
    await app.click('button[aria-label^="Yeni sekme"]');
    await until('another tab in front', async () => (await active()) !== id);
    // A page that takes its video back by itself brings nothing forward.
    await read('(document.exitPictureInPicture(), 1)');
    await sleep(700);
    assert.notEqual(await active(), id);
    await app.evaluate(`document.querySelector('[role="tab"][data-tab="${id}"]').click()`);
    await app.click('button[aria-label^="Küçük oynatıcı (video)"]');
    await until('the video in the corner again', () => read('!!document.pictureInPictureElement'), { timeout: 6000 });
    await app.click('button[aria-label^="Yeni sekme"]');
    await until('another tab in front', async () => (await active()) !== id);
    const window = JSON.parse(powershell('identity.ps1', '-RootId', app.pids()[0])).windows.find((w) => w.class.startsWith('Chrome_WidgetWin_') && w.offered);
    // The user pressed something in the player and then went elsewhere: from there on the page cannot bring anything forward.
    powershell('real-pointer.ps1', '-Window', window.hwnd, '-Press', '(?i)sesi|sustur|mute');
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
    await app.click('button[aria-label^="Yeni sekme"]');
    await until('another tab in front', async () => (await active()) !== id);
    const last = JSON.parse(powershell('identity.ps1', '-RootId', app.pids()[0])).windows.find((w) => w.class.startsWith('Chrome_WidgetWin_') && w.offered);
    powershell('real-pointer.ps1', '-Window', last.hwnd, '-Press', '(?i)sekme', '-IdleSeconds', 1);
    await until('the film’s tab in front', async () => (await active()) === id, { timeout: 4000 });
    assert.equal(await read('!film.paused && !document.pictureInPictureElement'), true);
    // The cross is not a way back, not even when the page starts its video again at once.
    await read("(document.addEventListener('leavepictureinpicture', () => film.play()), 1)");
    await sleep(1300);
    await app.click('button[aria-label^="Küçük oynatıcı (video)"]');
    await until('the video in the corner a last time', () => read('!!document.pictureInPictureElement'), { timeout: 6000 });
    await app.click('button[aria-label^="Yeni sekme"]');
    await until('another tab in front', async () => (await active()) !== id);
    const shut = JSON.parse(powershell('identity.ps1', '-RootId', app.pids()[0])).windows.find((w) => w.class.startsWith('Chrome_WidgetWin_') && w.offered);
    powershell('real-pointer.ps1', '-Window', shut.hwnd, '-Press', '(?i)^(kapat|close)', '-IdleSeconds', 1);
    await until('the player gone', () => read('!document.pictureInPictureElement'), { timeout: 4000 });
    await sleep(900);
    assert.equal(await read('!film.paused'), true, 'the page did start it again');
    assert.notEqual(await active(), id);
  });
});
