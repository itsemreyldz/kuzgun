// A link from another program in the small window, and its page moved to the main one. Runs without WebDriver.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN desktop — the small window', function () {
  this.timeout(240000);
  let app;
  let site;

  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `small-${name}.png`)], { stdio: 'pipe' });
  };
  const views = () => app.call('e2e_views');
  /** The page in the small window; one that became a tab keeps its name but not its place. */
  const small = async () => (await views()).find((v) => v.label.startsWith('pane-small-') && v.visible && v.x === 1);
  const idOf = (v) => v.label.slice('pane-'.length);
  const read = (v, script) => app.call('e2e_pane_read', { id: idOf(v), script });
  const bar = (script) => app.call('e2e_small_read', { script });
  const press = (name) => bar(`(() => { const b = [...document.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') ?? x.textContent).trim() === ${JSON.stringify(name)}); b?.click(); return !!b; })()`);
  const tabs = () => app.evaluate(`[...document.querySelectorAll('[role="tab"][data-tab]')].map((t) => t.dataset.tab)`);
  const loaded = (part) => until(`a small page at ${part}`, async () => {
    const v = await small();
    return v?.url.includes(part) && (await read(v, `document.readyState === 'complete'`).catch(() => false)) ? v : null;
  }, { timeout: 25000, interval: 250 });

  before(async () => {
    site = await startSite();
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'small', port: 0, twoRows: true });
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, mini_links: true } });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  it('shows the link beside the main window, which stays where it is', async () => {
    const before = await tabs();
    assert.equal(await app.call('e2e_handed', { arguments: [`${site.url}makale?mini=1`] }), false, 'the main window is not brought forward');
    const page = await loaded('/makale?mini=1');
    assert.deepEqual(await tabs(), before);
    await until('the address in the bar', async () => (await bar(`document.querySelector('[data-testid="small-address"]')?.textContent`)) === `${new URL(site.url).host}/makale?mini=1`, { timeout: 8000 });
    assert.deepEqual([page.x, page.y], [1, 44]);
    assert.ok(page.w > 500 && page.h > 500, JSON.stringify(page));
    assert.equal(await app.call('e2e_capture_affinity', { label: 'small' }), 0x11, 'kept out of screen captures by default');
  });

  it('cannot call anything but its own two commands', async () => {
    for (const command of ['vault_snapshot', 'panes_sync', 'small_window_home', 'site_grant']) {
      await bar(`(window.cevap = null, window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, {}).then(() => { window.cevap = 'yes'; }, (e) => { window.cevap = String(e); }), true)`);
      assert.equal(await until('an answer', () => bar('window.cevap'), { timeout: 5000 }), 'forbidden', command);
    }
  });

  it('keeps the first link as a tab when a second one comes', async () => {
    const first = idOf(await small());
    const before = await tabs();
    await app.call('e2e_handed', { arguments: [`${site.url}second?mini=2`] });
    await loaded('/second?mini=2');
    await until('a tab for the first', async () => (await tabs()).includes(first), { timeout: 5000 });
    assert.equal((await tabs()).length, before.length + 1);
  });

  it('moves the living page to the main window without loading it again', async () => {
    const page = await loaded('/second?mini=2');
    await read(page, `(window.canli = 'evet', true)`);
    const hits = site.hits?.length;
    assert.ok(await press('Ana pencereye taşı'));
    await until('no small window', async () => !(await views()).some((v) => v.label === 'small'), { timeout: 8000 });
    const moved = await until('the page in its place', async () => {
      const v = (await views()).find((x) => x.label === page.label);
      return v?.visible && v.w > 600 ? v : null;
    }, { timeout: 8000 });
    assert.equal(await read(moved, 'window.canli'), 'evet');
    assert.equal(site.hits?.length, hits, 'nothing was asked for again');
    assert.equal(await app.evaluate(`document.querySelector('[role="tab"][aria-selected="true"]')?.dataset.tab`), idOf(page));
    await sleep(400);
    shot('home');
  });

  it('is gone with its page when closed, and with the lock', async () => {
    // Only for the picture: a window made after this may be captured.
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, capture_guard: false } });
    await app.call('e2e_handed', { arguments: [`${site.url}makale?mini=3`] });
    const page = await loaded('/makale?mini=3');
    assert.equal(await app.call('e2e_capture_affinity', { label: 'small' }), 0);
    await sleep(500);
    shot('open');
    assert.ok(await press('Kapat'));
    await until('neither window nor page', async () => !(await views()).some((v) => v.label === 'small' || v.label === page.label), { timeout: 8000 });
    await app.call('e2e_handed', { arguments: [`${site.url}makale?mini=4`] });
    await loaded('/makale?mini=4');
    await app.click('//button[starts-with(@aria-label, "Kasayı kilitle")]');
    await until('nothing of it after the lock', async () => !(await views()).some((v) => v.label === 'small' || v.label.startsWith('pane-')), { timeout: 8000 });
  });
});
