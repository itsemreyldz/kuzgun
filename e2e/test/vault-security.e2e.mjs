// Standalone disposable portable profiles. No system biometrics in the e2e build.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { until, RUN } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN vault security', function () {
  this.timeout(120000);
  const primary = 'Synthetic-A!74-test';
  const secondary = 'Synthetic-B!53-test';
  const changed = 'Synthetic-C!86-test';
  const name = 'vault-security-044';
  const seal = join(RUN, name, 'KuzgunData', 'vault', 'session.bin');
  let app;
  const call = (cmd, args) => app.call(cmd, args);
  const unlock = password => call('vault_unlock', { password });
  const locked = async () => {
    assert.ok(await call('vault_snapshot') === null);
    await assert.rejects(call('passwords_list', { query: '' }));
    await assert.rejects(call('session_enable', { password: primary }));
  };
  beforeEach(async () => { app = await startStandalone(primary, { name, port: 0, env: { KUZGUN_E2E_IDLE_LOCK_MS: '1200' } }); });
  afterEach(() => app?.stop());

  it('refuses locked access, wrong password, decoy sealing and vault replacement', async () => {
    await call('vault_add_bookmark', { title: 'Primary marker', url: 'https://synthetic.example/', folder: '' });
    await call('decoy_set', { password: secondary });
    await assert.rejects(unlock(secondary));
    await call('vault_lock');
    await locked();
    await assert.rejects(unlock('synthetic-invalid'));
    await locked();
    const other = await unlock(secondary);
    assert.ok(!other.data.bookmarks.some(b => b.title === 'Primary marker'));
    await assert.rejects(call('session_enable', { password: secondary }));
    await assert.rejects(call('hello_enable', { password: secondary }));
    await call('decoy_remove');
    assert.ok(!existsSync(seal));
    await call('vault_lock');
    const real = await unlock(primary);
    assert.ok(real.data.bookmarks.some(b => b.title === 'Primary marker'));
    assert.ok(await call('decoy_status'));
  });

  it('invalidates old credentials and refuses a damaged session on restart', async () => {
    await call('hello_enable', { password: primary });
    await call('vault_lock');
    await call('hello_unlock');
    await call('session_enable', { password: primary });
    const { data } = await call('vault_snapshot');
    await call('vault_update_settings', { settings: { ...data.settings, auto_lock: 'session' } });
    assert.ok(existsSync(seal));
    await call('vault_change_password', { newPassword: changed });
    assert.ok(!existsSync(seal));
    await call('vault_lock');
    await assert.rejects(call('hello_unlock'));
    await assert.rejects(unlock(primary));
    await unlock(changed);
    const bytes = readFileSync(seal);
    bytes[bytes.length - 1] ^= 1;
    writeFileSync(seal, bytes);
    await app.restart(undefined, { open: false });
    await locked();
    await unlock(changed);
    assert.ok(!!(await call('vault_snapshot')));
  });

  it('locks natively even when the onboarding view ignores the tray event', async () => {
    const { data } = await call('vault_snapshot');
    await call('vault_update_settings', { settings: { ...data.settings, auto_lock: '5m' } });
    await until('native lock', async () => (await call('vault_snapshot')) === null, { timeout: 30000 });
    await locked();
  });

  it('a lock cancels an in-flight rekey without losing the committed data', async () => {
    const rekey = call('vault_change_password', { newPassword: changed }).then(() => true, () => false);
    await until('rekey took ownership', async () => (await call('vault_snapshot')) === null, { interval: 5, timeout: 5000 });
    await call('vault_lock');
    assert.equal(await rekey, false);
    await locked();
    await unlock(changed);
  });
});
