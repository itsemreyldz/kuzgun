// The shell stands still: whatever is chosen in Settings, its bar stays at the top of the window. Runs without WebDriver.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN desktop — the shell stands still', function () {
  this.timeout(120000);
  let app;
  let site;

  /** How far anything that should not scroll has moved, and whether the page is longer than the window. */
  const STILL = `(() => {
    const moved = [...document.querySelectorAll('*')].filter((e) => (e === document.documentElement || /hidden|clip/.test(getComputedStyle(e).overflowY)) && e.scrollTop !== 0);
    const bar = document.querySelector('.kz-chrome').getBoundingClientRect();
    return { moved: moved.map((e) => e.tagName + '.' + String(e.className).slice(0, 40) + ' ' + e.scrollTop), top: bar.top, bar: bar.height > 0, long: document.documentElement.scrollHeight - innerHeight };
  })()`;
  const GOOD = { moved: [], top: 0, bar: true, long: 0 };
  const NAV = `[data-testid="settings"] nav button`;
  const sections = () => app.evaluate(`document.querySelectorAll('${NAV}').length`);
  const open = (n) => app.evaluate(`(document.querySelectorAll('${NAV}')[${n}].click(), true)`);
  const size = (w, h) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'resize.ps1'), '-ProcessId', String(app.pids()[0]), '-Width', String(w), '-Height', String(h)], { stdio: 'pipe' });

  before(async () => {
    site = await startSite();
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'stands', port: 0 });
    await app.restart();
    await app.waitFor('#address-bar');
    await app.type('#address-bar', 'kuzgun://settings');
    await app.enter();
    await until('the settings', () => app.evaluate(`!!document.querySelector('${NAV}')`), { timeout: 15000 });
  });
  after(() => {
    app?.stop();
    site?.close();
  });

  it('in every section, with every control brought into focus, at every window size', async () => {
    const count = await sections();
    assert.ok(count >= 5, `${count} sections`);
    for (const [w, h] of [[1280, 800], [1920, 1040], [760, 560]]) {
      size(w, h);
      await sleep(250);
      for (let n = 0; n < count; n++) {
        await open(n);
        await sleep(60);
        // Focus is what moved the window: the engine brings the focused control into sight, wherever it takes it to be.
        const bad = await app.evaluate(`(() => {
          const bad = [];
          for (const el of document.querySelectorAll('[data-testid="settings"] :is(input, button, select, textarea, a[href], [tabindex])')) {
            el.focus();
            const now = ${STILL};
            if (now.moved.length || now.top || now.long > 0) { bad.push([el.tagName, el.type, el.getAttribute('aria-label') ?? el.closest('label')?.textContent?.slice(0, 30), now]); document.documentElement.scrollTop = 0; }
          }
          return bad.slice(0, 3);
        })()`);
        assert.deepEqual(bad, [], `section ${n} at ${w} × ${h}`);
      }
    }
    size(1280, 800);
  });

  it('and no section has an empty line between two rules', async () => {
    for (let n = 0; n < await sections(); n++) {
      await open(n);
      await sleep(60);
      assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('[data-testid="settings"] [data-row]')].filter((e) => e.offsetHeight > 0 && !e.innerText.trim()).map((e) => e.dataset.row)`), [], `section ${n}`);
    }
  });

  it('while a film plays in another tab, through the taskbar and back, and at full size', async () => {
    const tab = `document.querySelector('[role="tab"][data-tab][aria-selected="true"]').dataset.tab`;
    const settings = await app.evaluate(tab);
    const show = (how) => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Name W -Namespace K -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int n);'; [void][K.W]::ShowWindow((Get-Process -Id ${app.pids()[0]}).MainWindowHandle, ${how})`], { stdio: 'pipe' });
    await app.evaluate(`(document.querySelector('[aria-label="Yeni sekme"]').click(), true)`);
    await sleep(400);
    await app.type('#address-bar', `${site.url}film`);
    await app.enter();
    const film = await app.evaluate(tab);
    const playing = () => app.call('e2e_pane_read', { id: film, script: `(() => { const v = document.querySelector('video, audio'); return v ? { t: v.currentTime, paused: v.paused } : null; })()` }).catch(() => null);
    await until('the film page', playing, { timeout: 15000 });
    await until('the film plays', async () => {
      for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id: film, method: 'Input.dispatchMouseEvent', params: { type, x: 60, y: 60, button: 'left', clickCount: 1 } });
      return ((p) => p && !p.paused && p.t > 0)(await playing());
    }, { timeout: 10000, interval: 300 });
    await app.evaluate(`(document.querySelector('[data-tab="${settings}"]').click(), true)`);
    await until('the settings again', () => app.evaluate(`!!document.querySelector('${NAV}')`));
    // 6: into the taskbar, 9: back, 3: the whole screen, 9: its own size again.
    for (const how of [6, 9, 3, 9]) {
      show(how);
      await sleep(400);
      if (how === 6) continue;
      for (let n = 0; n < await sections(); n++) {
        await open(n);
        await app.evaluate(`([...document.querySelectorAll('[data-testid="settings"] :is(input, select, button)')].at(-1)?.focus(), true)`);
        assert.deepEqual(await app.evaluate(STILL), GOOD, `section ${n} after ${how}`);
      }
    }
    assert.equal((await playing()).paused, false, 'nothing in Settings stops the film');
  });

  it('while atmospheres, the calm look and the fogged glass are really pressed one after the other', async () => {
    await open(0);
    await until('the choices', () => app.evaluate(`document.querySelectorAll('[data-testid="settings"] [role="radiogroup"] label').length > 5`));
    const count = await app.evaluate(`document.querySelectorAll('[data-testid="settings"] [role="radiogroup"] label').length`);
    for (let n = 0; n < count; n++) {
      // Some choices bring rows of their own or take them away: what is there now counts.
      const at = await app.evaluate(`(() => {
        const label = document.querySelectorAll('[data-testid="settings"] [role="radiogroup"] label')[${n}];
        if (!label) return null;
        const box = label.closest('.overflow-y-auto');
        box.scrollTop += label.getBoundingClientRect().top - box.getBoundingClientRect().top - 120;
        const r = label.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, scroll: box.scrollTop };
      })()`);
      if (!at) break;
      for (const type of ['mousePressed', 'mouseReleased']) await app.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
      const { place, ...now } = await app.evaluate(`({ ...${STILL}, place: document.querySelector('[data-testid="settings"] .overflow-y-auto:has([role="radiogroup"])').scrollTop })`);
      assert.deepEqual(now, GOOD, `choice ${n}`);
      assert.ok(Math.abs(place - at.scroll) < 80, `choice ${n}: the list stays where it was (${at.scroll} → ${place})`);
    }
  });
});
