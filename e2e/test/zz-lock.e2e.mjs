// Auto vault lock in the real window: the idle lock, and the vault that opens without the password.
// Runs without WebDriver (see standalone.mjs).
import assert from 'node:assert/strict';
import { until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const LOCK_SCREEN = '//button[normalize-space()="Kasayı aç"]';
const BROWSER = '[data-testid="browser"]';
let app;

const setAutoLock = async (mode) => {
  const { data } = await app.call('vault_snapshot');
  await app.call('vault_update_settings', { settings: { ...data.settings, auto_lock: mode } });
};
const unlockByHand = async () => {
  await app.type('//label[normalize-space()="Ana parola"]/..//input', PASSWORD);
  await app.click(LOCK_SCREEN);
  await app.waitFor(BROWSER, 90000);
};
const onLockScreen = () => app.evaluate(`!document.querySelector('[data-testid="browser"]') && !!document.evaluate('//button[normalize-space()="Kasayı aç"]', document, null, 9, null).singleNodeValue`);

describe('KUZGUN desktop — auto lock', function () {
  this.timeout(300000);

  before(async () => {
    // Test builds shorten every timed choice to a few seconds.
    app = await startStandalone(PASSWORD, { name: 'autolock', port: 0, twoRows: true, env: { KUZGUN_E2E_IDLE_LOCK_MS: '2500' } });
    await app.restart();
  });
  after(() => app?.stop());

  it('locks by itself after the idle time, and the password opens it again', async () => {
    await setAutoLock('5m');
    await until('the lock screen', onLockScreen, { timeout: 60000, interval: 500 });
    await unlockByHand();
    await setAutoLock('on_close');
    await new Promise((done) => setTimeout(done, 4500));
    assert.equal(await onLockScreen(), false, 'choosing "on close" cancels the idle wait');
  });

  it('a vault left as a session opens by itself at the next start, a manual lock asks the password once', async () => {
    await assert.rejects(app.call('session_enable', { password: 'yanlış parola' }), 'the wrong password turns nothing on');
    await app.call('session_enable', { password: PASSWORD });
    await setAutoLock('session');

    await app.restart(undefined, { open: false });
    await app.waitFor(BROWSER, 90000);

    // Locked by hand: the sealed password is gone until the real one is typed.
    await app.click('[aria-label="Kasayı kilitle"]');
    await until('the lock screen', onLockScreen, { timeout: 15000, interval: 300 });
    await app.restart(undefined, { open: false });
    await until('the lock screen', onLockScreen, { timeout: 30000, interval: 500 });
    assert.equal(await onLockScreen(), true, 'no way in without the password');

    // Typing it brings the session back.
    await unlockByHand();
    await app.restart(undefined, { open: false });
    await app.waitFor(BROWSER, 90000);
  });

  it('leaving the session choice asks for the password again at the next start', async () => {
    await setAutoLock('on_close');
    await app.restart(undefined, { open: false });
    await until('the lock screen', onLockScreen, { timeout: 30000, interval: 500 });
    assert.equal(await onLockScreen(), true);
    await unlockByHand();
  });
});
