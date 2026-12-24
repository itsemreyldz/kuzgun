// Capture only the synthetic portable shell. No desktop or user profile access.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

const output = join(ROOT, 'shots', 'surfaces');
mkdirSync(output, { recursive: true });
async function beforeCreate(shell) {
  await shell.waitFor('#ob-h0');
  for (const [index, name] of ['welcome', 'privacy', 'appearance', 'setup'].entries()) {
    await sleep(600);
    const current = await shell.evaluate('document.querySelector("main li[aria-current=step]")?.title');
    assert.ok(current, 'onboarding step ' + index);
    const image = (await shell.send('Page.captureScreenshot', {format: 'png'})).result.data;
    writeFileSync(join(output, 'onboarding-' + name + '.png'), Buffer.from(image, 'base64'));
    if (index < 3) await shell.click('main footer button:last-child');
  }
}
const app = await startStandalone('Synthetic-Layout!740', { name: 'surface-review', beforeCreate });
const key = (key, ctrlKey = true, shiftKey = false) =>
  app.evaluate('window.dispatchEvent(new KeyboardEvent("keydown",' +
    JSON.stringify({ key, ctrlKey, shiftKey, bubbles: true, cancelable: true }) + '))');
const capture = async (mode, name, selector) => {
  await app.waitFor(selector, 12000);
  await sleep(400);
  const layout = await app.evaluate('(() => {const el=document.querySelector(' + JSON.stringify(selector) +
    ');return [getComputedStyle(document.documentElement).colorScheme,el.clientWidth,el.scrollWidth,el.getBoundingClientRect().height]})()');
  assert.equal(layout[0], mode);
  assert.ok(layout[1] > 0 && layout[3] > 0 && layout[2] <= layout[1] + 1, name + JSON.stringify(layout));
  const shot = (await app.send('Page.captureScreenshot', {format: 'png'})).result.data;
  writeFileSync(join(output, mode + '-' + name + '.png'), Buffer.from(shot, 'base64'));
  console.log(mode, name, layout.slice(1));
  try {
    const viewport = { width: 760, height: 520, deviceScaleFactor: 1.5, mobile: false };
    const reply = await app.send('Emulation.setDeviceMetricsOverride', viewport);
    assert.ok(reply.result);
    await sleep(350);
    const narrow = await app.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      const close = document.querySelector('[aria-label="Pencereyi kapat"]').getBoundingClientRect();
      return {width:innerWidth, scale:devicePixelRatio, overflow:el.scrollWidth-el.clientWidth,
        closeVisible:close.width > 0 && close.left >= 0 && close.right <= innerWidth+1 && close.top >= 0};
    })()`);
    console.log(mode, name, 'compact', JSON.stringify(narrow));
    assert.equal(narrow.width, viewport.width);
    assert.equal(narrow.scale, viewport.deviceScaleFactor);
    assert.ok(narrow.closeVisible && narrow.overflow <= 1);
    const compact = await app.send('Page.captureScreenshot', {format:'png'});
    writeFileSync(join(output, mode + '-' + name + '-compact.png'), Buffer.from(compact.result.data, 'base64'));
  } finally {
    await app.send('Emulation.clearDeviceMetricsOverride');
    await sleep(250);
  }
};
async function checkTabMotion(mode) {
  const result = await app.evaluate(`(async () => {
    const tab = document.querySelector('.kz-selected-tab');
    const marker = getComputedStyle(tab, '::before');
    const rect = tab.getBoundingClientRect();
    const position = getComputedStyle(tab).position;
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const start = await frame();
    for (let i = 0; i < 100; i++) {
      tab.dispatchEvent(new PointerEvent('pointermove', {bubbles:true, clientX:Math.round(rect.left)+i}));
    }
    const painted = await frame();
    const x = parseFloat(tab.style.getPropertyValue('--mx'));
    return {position, height:parseFloat(marker.height), image:marker.backgroundImage, frameMs:painted-start,
      tracking:Math.abs(x-99)<1, reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
      disabled:document.documentElement.dataset.effects === 'off'};
  })()`);
  console.log(mode, 'tab motion', JSON.stringify(result));
  assert.equal(result.position, 'relative');
  assert.ok(result.height > 24, 'the open tab stands on its plate');
  assert.match(result.image, /gradient/);
  assert.equal(result.tracking, !result.reduced && !result.disabled);
}
try {
  for (const mode of ['dark', 'light']) {
    const snap = await app.call('vault_snapshot');
    await app.call('vault_update_theme', { theme: { ...snap.data.theme, mode: mode === 'dark' ? 'obsidian' : mode } });
    await app.call('shell_theme', {mode: mode === 'dark' ? 'obsidian' : mode, light: mode === 'light'});
    await app.restart(undefined, {open:false});
    await capture(mode, 'lock', 'input[type=password]');
    await app.type('input[type=password]', 'Synthetic-Layout!740');
    await app.click('//button[normalize-space()="Kasayı aç"]');
    await app.waitFor('#address-bar');
    await key('t');
    await capture(mode, 'start', '[data-testid="start-page"]');
    await app.click('button[aria-label="Kalkan denetimi"]');
    await capture(mode, 'shield', '.kz-shield[role=dialog]');
    await app.click('.kz-shield button[aria-label="Kapat"]');
    await until('shield closes', () => app.evaluate("!document.querySelector('.kz-shield')"));
    try {
      for (const value of ['reduce', 'no-preference']) {
        const reply = await app.send('Emulation.setEmulatedMedia', {
          features: [{name:'prefers-reduced-motion', value}],
        });
        assert.ok(reply.result);
        assert.equal(await app.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"), value === 'reduce');
        await checkTabMotion(mode);
      }
    } finally {
      await app.send('Emulation.setEmulatedMedia', {features:[]});
    }
    await app.click('//div[@data-testid="start-page"]//button[normalize-space()="Ayarlar"]');
    await capture(mode, 'settings', '[data-testid="settings"]');
    await key('h');
    await capture(mode, 'history', '[data-testid="history-page"]');
    await key('j');
    await capture(mode, 'downloads', '[data-testid="downloads-page"]');
    await key('b');
    await capture(mode, 'bookmarks', 'aside[role=dialog]');
    await key('Escape', false);
    await until('drawer closed', () => app.evaluate('!document.querySelector("aside[role=dialog]")'));
    await key('n', true, true);
    await capture(mode, 'private', '[data-testid="start-page"] h1');
    await app.click('[aria-label="Oturumu Temizle"]');
    await capture(mode, 'confirmation', '[role=dialog]');
    await key('Escape', false);
  }
} finally {
  app.stop();
}
