// One program in the eyes of Windows: the small player is a window of the engine, and still KUZGUN's. Runs without WebDriver.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const KEY = 'button[aria-label^="Küçük oynatıcı (video)"]';
const ID = 'com.kuzgun.browser';
const powershell = (script, ...args) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', script), ...args.map(String)], { encoding: 'utf8' });

for (const [name, installed, port] of [['installed', true, 9395], ['portable', false, 9396]]) {
  describe(`KUZGUN desktop — its windows as Windows sees them, ${name} copy`, function () {
    this.timeout(120000);
    let app;
    let site;
    let id;
    const place = () => join(app.data, 'player.place');
    const windows = () => JSON.parse(powershell('identity.ps1', '-RootId', app.pids()[0])).windows;
    const player = () => windows().find((w) => w.class.startsWith('Chrome_WidgetWin_') && w.offered);
    const read = (script) => app.call('e2e_pane_read', { id, script });
    const out = async () => (await read('document.pictureInPictureElement?.id ?? ""')) === 'film';
    const active = () => app.evaluate(`document.querySelector('[role="tab"][data-tab][aria-selected="true"]').dataset.tab`);
    const press = async (goes) => {
      await app.click(KEY);
      await until(goes ? 'the video in the corner' : 'the video back in the page', async () => (await out()) === goes, { timeout: 6000 });
    };
    const openFilm = async () => {
      await app.waitFor('#address-bar');
      id = await active();
      await app.type('#address-bar', `${site.url}film?v=1`);
      await app.enter();
      await until('the page', () => read(`document.readyState === 'complete' && !!window.__kz`).catch(() => false));
      await until('the film', async () => {
        for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id, method: 'Input.dispatchMouseEvent', params: { type, x: 60, y: 60, button: 'left', clickCount: 1 } });
        return read('!!film.srcObject && film.videoWidth > 0 && !film.paused');
      }, { timeout: 8000, interval: 300 });
    };
    before(async () => {
      site = await startSite();
      app = await startStandalone('Synthetic-Identity!3110', { name: `identity-${name}`, port, env: installed ? { KUZGUN_E2E_INSTALLED: '1' } : {} });
      await app.restart();
      await openFilm();
    });
    after(async () => {
      app?.stop();
      await site?.close();
    });

    it('gives the small player its name, its icon and its place in the group', async () => {
      await press(true);
      const seen = await until('a named player', () => [player()].find((w) => w?.title.includes('KUZGUN') && w.ownIcon), { timeout: 5000 });
      assert.equal(seen.topmost, true);
      if (installed) assert.equal(seen.appId, ID);
      else assert.notEqual(seen.appId, ID, 'a portable copy claims no identity');
      assert.ok(windows().filter((w) => w.offered).every((w) => w.ownIcon && w.title.includes('KUZGUN')), 'no window without KUZGUN’s name');
    });

    it('lets the player go behind other windows, and keeps that', async () => {
      await app.call('player_on_top', { on: false });
      await until('no longer on top', () => player().topmost === false, { timeout: 4000 });
      assert.equal(JSON.parse(readFileSync(place(), 'utf8')).on_top, false);
      await app.call('player_on_top', { on: true });
      await until('on top again', () => player().topmost === true, { timeout: 4000 });
    });

    it('keeps where the player was moved to, and opens it there again', async () => {
      const before = player();
      powershell('press-window.ps1', '-Window', before.hwnd, '-Nudge', '-60,-40');
      const kept = await until('the place on disk', () => existsSync(place()) && JSON.parse(readFileSync(place(), 'utf8')).at, { timeout: 5000 });
      const moved = player();
      assert.ok(moved.x < before.x && moved.y < before.y, 'it moved');
      assert.deepEqual(kept, [moved.x, moved.y, moved.x + moved.width, moved.y + moved.height]);
      await press(false);
      await press(true);
      await until('the same place', () => { const now = player(); return now && now.x === moved.x && now.y === moved.y && now.width === moved.width; }, { timeout: 5000 });
      await press(false);
    });

    it('comes back whole after the screen it was on is gone', async () => {
      writeFileSync(place(), JSON.stringify({ at: [90000, 90000, 90480, 90270], on_top: true }));
      await app.restart();
      await openFilm();
      await press(true);
      const seen = await until('a player of that width', () => [player()].find((w) => w?.width === 480), { timeout: 5000 });
      assert.ok(seen.x + seen.width < 20000 && seen.x > -20000, 'on a screen that is there');
      await press(false);
    });
  });
}
