// Faz 5 on the real engine: noise, wiping on close, the request wall, aliases, passkeys.
import assert from 'node:assert/strict';
import { restart } from './hooks.mjs';
import { paneRead, session, shot, typeAddress, until, visiblePanes } from './helpers.mjs';
import { startSite } from './server.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const $ = (selector) => session.browser.$(selector);

const onPage = (url) =>
  until(`${url} loaded`, async () => (await visiblePanes()).find((v) => v.url === url && v.title), { timeout: 30000, interval: 300 });
const openTab = async (url) => {
  const button = await $('[aria-label="Yeni sekme"]');
  await button.waitForClickable({ timeout: 10000 });
  await button.click();
  await typeAddress(url);
  return onPage(url);
};

describe('KUZGUN desktop — privacy armour', function () {
  let site;
  /** The same server under two names: two sites as far as the page is concerned. */
  const first = () => `${site.url}second`;
  const other = () => first().replace('127.0.0.1', 'localhost');

  before(async () => (site = await startSite()));
  after(() => site.close());

  const DRAW = `(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 60; const g = c.getContext('2d');
    const fade = g.createLinearGradient(0, 0, 200, 0); fade.addColorStop(0, '#123456'); fade.addColorStop(1, '#abcdef');
    g.fillStyle = fade; g.fillRect(0, 0, 200, 60); return c.toDataURL(); })()`;
  /** Distinct red values of a flat grey read back from WebGL: one when nothing is added. */
  const GL = `(() => { const c = document.createElement('canvas'); c.width = c.height = 64; const gl = c.getContext('webgl');
    if (!gl) return 0; gl.clearColor(0.5, 0.5, 0.5, 1); gl.clear(gl.COLOR_BUFFER_BIT); const px = new Uint8Array(64 * 64 * 4);
    gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px); const reds = new Set();
    for (let i = 0; i < px.length; i += 4) reds.add(px[i]); return reds.size; })()`;
  const OFF = `(window.__off = null, (async () => { const c = new OffscreenCanvas(200, 60); const g = c.getContext('2d');
    g.fillStyle = '#808080'; g.fillRect(0, 0, 200, 60); const d = g.getImageData(0, 0, 200, 60).data; const reds = new Set();
    for (let i = 0; i < d.length; i += 4) reds.add(d[i]);
    const bytes = new Uint8Array(await (await c.convertToBlob()).arrayBuffer());
    window.__off = { reds: reds.size, picture: btoa(String.fromCharCode(...bytes)) }; })(), true)`;

  const read = async (url) => {
    const page = await openTab(url);
    const canvas = await paneRead(page.label, DRAW);
    assert.equal(await paneRead(page.label, DRAW), canvas, 'reading twice gives the same answer');
    await paneRead(page.label, OFF);
    const off = await until('off-screen read', () => paneRead(page.label, 'window.__off'), { timeout: 10000 });
    return { canvas, off, gl: await paneRead(page.label, GL) };
  };

  it('adds noise that holds for one run and one site, and no longer', async () => {
    const today = await read(first());
    assert.deepEqual([today.off.reds, today.gl], [2, 2], 'off-screen and WebGL readbacks carry noise');
    assert.deepEqual(await read(first()), today, 'the same after loading again');
    const elsewhere = await read(other());
    assert.notEqual(elsewhere.canvas, today.canvas, 'another site reads something else');
    assert.notEqual(elsewhere.off.picture, today.off.picture);

    await restart(PASSWORD);
    const tomorrow = await read(first());
    assert.notEqual(tomorrow.canvas, today.canvas, 'another run reads something else');
    assert.notEqual(tomorrow.off.picture, today.off.picture);
    await shot('gurultu');
  });
});
