// The scene behind a new tab: nothing of it is there until it is chosen, and it draws only while somebody can see it.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHOTS, sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

/** Counts the pictures asked for from now on, whoever asks. */
const COUNT = `if (!window.__asked) { window.__asked = 0; const real = window.requestAnimationFrame; window.requestAnimationFrame = (f) => (window.__asked++, real.call(window, f)); } 0`;

describe('KUZGUN desktop — the atmosphere of a new tab', function () {
  this.timeout(120000);
  let app, site;
  const canvases = () => app.evaluate(`document.querySelectorAll('[data-testid="atmosphere"]').length`);
  const frames = async (ms = 1000) => {
    const before = await app.evaluate('window.__asked');
    await sleep(ms);
    return (await app.evaluate('window.__asked')) - before;
  };
  const focused = (enabled) => app.send('Emulation.setFocusEmulationEnabled', { enabled });
  const choose = async (patch) => {
    const { theme } = (await app.call('vault_snapshot')).data;
    await app.call('vault_update_theme', { theme: { ...theme, atmosphere: { ...theme.atmosphere, ...patch } } });
    await app.restart();
    await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await focused(true);
    await app.evaluate(COUNT);
  };

  before(async () => {
    site = await startSite();
    app = await startStandalone('atmosphere-test-passphrase', { name: 'atmosphere' });
    await app.restart();
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  it('is off in a new profile, and its code is not even loaded', async () => {
    assert.equal((await app.call('vault_snapshot')).data.theme.atmosphere.id, '');
    assert.equal(await canvases(), 0);
    assert.equal(await app.evaluate(`performance.getEntriesByType('resource').filter((r) => /Atmosphere/.test(r.name)).length`), 0);
  });

  it('draws in the open new tab, below everything that can be used', async () => {
    await choose({ id: 'snow' });
    await until('the scene', async () => (await canvases()) === 1);
    assert.ok((await frames()) >= 15, 'it moves');
    const over = await app.evaluate(`(() => {
      const box = document.querySelector('.kz-search').getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const canvas = document.querySelector('canvas').getBoundingClientRect();
      return { search: !!top.closest('.kz-search'), below: canvas.top >= document.querySelector('#address-bar').getBoundingClientRect().bottom };
    })()`);
    assert.deepEqual(over, { search: true, below: true }, 'the search is on top and the address bar is left alone');
    mkdirSync(SHOTS, { recursive: true });
    const { result } = await app.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(SHOTS, 'ortam-kar.png'), Buffer.from(result.data, 'base64'));
  });

  it('stands still when the window loses the keyboard, and when it is told to', async () => {
    await focused(false);
    await app.evaluate(`window.dispatchEvent(new Event('blur'))`);
    // The engine's own word on whether this window is in front: another program may hold the keyboard already.
    if (!(await app.evaluate('document.hasFocus()'))) assert.ok((await frames()) <= 2, 'nothing is drawn unseen');
    await focused(true);
    await app.evaluate(`window.dispatchEvent(new Event('focus'))`);
    await until('it moves again', async () => (await frames(400)) > 5);
    await app.click('//button[normalize-space(.)="Ortamı durdur"]');
    await sleep(300);
    assert.ok((await frames()) <= 2, 'paused by hand');
    await app.click('//button[normalize-space(.)="Ortamı sürdür"]');
    await until('it goes on', async () => (await frames(400)) > 5);
  });

  it('is gone from a tab nobody looks at, and never lies over a page', async () => {
    await app.type('#address-bar', `${site.url}makale`);
    await app.enter();
    await until('the page', async () => (await app.call('e2e_views')).some((v) => v.visible && v.label.startsWith('pane-')), { timeout: 20000 });
    await until('no scene', async () => (await canvases()) === 0);
    await sleep(500);
    assert.ok((await frames()) <= 2, 'no picture is drawn behind a page');
  });

  it('is one still picture for who asked for less motion', async () => {
    await app.restart();
    await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await focused(true);
    await app.evaluate(COUNT);
    await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await until('the picture', async () => (await canvases()) === 1);
    await sleep(500);
    assert.ok((await frames()) <= 2);
  });
});
