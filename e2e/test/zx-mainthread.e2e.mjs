// Writing the vault never stalls the thread that draws the windows and runs every page.
// Commands that run on that thread hold all tabs still while they work; a big vault makes a save
// long enough to see. Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
let app;

/** Round trips of `calls` (sequential) while the main thread is pinged as often as it answers. */
const measure = (calls) =>
  app.evaluate(`(async () => {
    const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
    const view = await invoke('vault_snapshot', {});
    let working = true;
    let worst = 0;
    const pings = (async () => {
      while (working) worst = Math.max(worst, await invoke('e2e_main_ping', {}));
    })();
    for (let i = 0; i < ${calls}; i++) {
      await invoke('vault_snapshot', {});
      await invoke('vault_update_settings', { settings: view.data.settings });
      await invoke('vault_update_theme', { theme: view.data.theme });
    }
    working = false;
    await pings;
    return worst;
  })()`);

describe('KUZGUN desktop — the main thread while the vault is written', function () {
  this.timeout(300000);

  before(async () => {
    app = await startStandalone(PASSWORD, { name: 'mainthread', port: 0 });
    await app.restart();
    // A big vault: 1500 bookmarks (the limit is 5000; each add saves the whole vault).
    await app.evaluate(`(async () => {
      const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
      for (let i = 0; i < 1500; i += 1) await invoke('vault_add_bookmark', { title: 'Yer imi ' + i, url: 'https://yer' + i + '.example/', folder: '' });
    })()`);
  });

  after(() => app?.stop());

  it('never keeps the main thread waiting more than a few milliseconds while the vault is read and written', async () => {
    await measure(3);
    const worst = (await measure(25)) / 1000;
    console.log(`      worst wait of the main thread: ${worst.toFixed(1)} ms`);
    assert.ok(worst < 5, `the main thread waited ${worst.toFixed(1)} ms`);
  });
});
