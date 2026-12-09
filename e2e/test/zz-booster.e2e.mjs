// The volume booster in the real engine: a tab turned up to 300 % is really three times as loud
// at the output of its page, and turned back it is the page's own level again.
// Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const ID = 'sound';
let app;
let site;

const read = (script) => app.call('e2e_pane_read', { id: ID, script });
const volume = (percent) => app.call('pane_set_audio', { id: ID, muted: false, volume: percent });
/** The loudest sample the page sends out right now, measured after the booster's gain. */
const peak = async () => {
  await sleep(400);
  return read(`(() => { const d = new Float32Array(window.__an.fftSize); window.__an.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); })()`);
};

describe('KUZGUN desktop — volume booster', function () {
  this.timeout(120000);

  before(async () => {
    site = await startSite();
    app = await startStandalone(PASSWORD, { name: 'booster', port: 0 });
    await app.restart();
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  it('plays a page’s tone three times as loud at 300 % and as before at 100 %', async () => {
    await app.call('panes_sync', { panes: [{ id: ID, url: `${site.url}ses`, private: false, tunnel: '', rect: { x: 0, y: 81, w: 900, h: 600 } }] });
    await until('page loaded', async () => (await read('document.title').catch(() => '')) === 'Ses Sayfası', { timeout: 30000, interval: 300 });
    // A stand-in that keeps hold of what the page script plugs in, so that its output can be measured.
    await read(`(() => {
      const Base = window.AudioContext;
      window.AudioContext = class extends Base {
        constructor(...a) { super(...a); window.__ctx = this; }
        createGain() { const g = super.createGain(); window.__gain = g; return g; }
      };
      return true;
    })()`);
    // The window may not have the keyboard yet: press until the page has heard it.
    await until(
      'playing',
      async () => {
        await app.call('e2e_pane_key', { id: ID, key: 'a', vk: 65, ctrl: false, shift: false });
        await sleep(400);
        return read(`!document.getElementById('tone').paused`);
      },
      { timeout: 20000, interval: 200 },
    );

    await volume(300);
    await until('taken over', () => read('!!window.__gain'), { timeout: 10000 });
    assert.equal(await read('window.__ctx.state'), 'running', 'a sound card that runs, or the page would turn silent');
    assert.equal(await read('window.__gain.gain.value'), 3);
    assert.equal(await read(`document.getElementById('tone').volume`), 1, 'the page keeps seeing its own volume');
    await read(`(() => { window.__an = window.__ctx.createAnalyser(); window.__gain.connect(window.__an); return true; })()`);
    const loud = await peak();
    assert.ok(loud > 0.03, `the tone is audible after the booster (${loud})`);

    await volume(100);
    assert.equal(await read('window.__gain.gain.value'), 1);
    const own = await peak();
    assert.ok(own > 0.01, `still audible at the page's own level (${own})`);
    const ratio = loud / own;
    assert.ok(ratio > 2.6 && ratio < 3.4, `three times as loud (measured ${ratio.toFixed(2)})`);

    await volume(50);
    assert.equal(await read('window.__gain.gain.value'), 0.5);
  });
});
