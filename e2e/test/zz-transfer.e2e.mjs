// Downloads and the lock: what a page began is finished, paused or cancelled as the user chose, whatever
// happens to the page itself, and a locked KUZGUN says nothing about it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { sleep, until } from './helpers.mjs';
import { RANGED_BODY, startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Synthetic-Transfer!3021';
const WHOLE = createHash('sha256').update(RANGED_BODY).digest('hex');
const rect = { x: 0, y: 81, w: 1200, h: 700 };

describe('KUZGUN desktop — downloads and the lock', function () {
  this.timeout(120000);
  let app, site;

  before(async () => {
    site = await startSite();
    app = await startStandalone(PASSWORD, { name: 'transfer' });
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  const list = () => app.call('downloads_list');
  const sync = (panes) => app.call('panes_sync', { panes });
  const lock = async () => {
    await app.call('vault_lock');
    await sync([]);
  };
  const unlock = () => app.call('vault_unlock', { password: PASSWORD });
  const pageViews = async () => (await app.call('e2e_views')).filter((v) => v.label.startsWith('pane-'));
  const cache = () => join(app.data, 'downloads-cache');
  const onDisk = () => readdirSync(cache()).map((f) => statSync(join(cache(), f)).size);

  /** Open a page in tab `id` and let it begin a download; returns the entry once bytes arrive. */
  const begin = async (id, path, extra = {}, profile = 'webview') => {
    const spec = { id, url: site.url + 'second', private: false, rect, ...extra };
    const known = (await list()).map((d) => d.id);
    const page = await app.open(spec.url, '127.0.0.1', spec, profile);
    await until('the page', () => page.evaluate(`document.readyState === 'complete' && location.pathname === '/second'`));
    // A page that asks before it is left must not stay open behind the lock.
    await page.send('Runtime.evaluate', { userGesture: true, expression: `addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = 'kal'; }); const a = document.createElement('a'); a.href = ${JSON.stringify(path)}; a.download = ''; document.body.append(a); a.click();` });
    return until('its first bytes', async () => (await list()).find((d) => !known.includes(d.id) && d.received > 0), { interval: 50 });
  };
  const state = async (id) => (await list()).find((d) => d.id === id)?.state;
  const clear = async () => {
    for (const d of await list()) await app.call('download_remove', { id: d.id });
    await sync([]);
    await until('no page left', async () => (await pageViews()).length === 0);
  };

  it('goes on behind the lock, to the last byte, and leaves no page open', async () => {
    const normal = await begin('day', '/ranged?1');
    await lock();
    assert.deepEqual(await list(), [], 'a locked window lists nothing');
    await assert.rejects(app.call('download_save', { id: normal.id }));
    await app.call('download_cancel', { id: normal.id });
    await until('the file', () => onDisk().includes(RANGED_BODY.length), { timeout: 15000 });
    await until('the held page to go', async () => (await pageViews()).length === 0);
    await unlock();
    assert.equal(await state(normal.id), 'ready');
    assert.equal(await app.call('download_hash', { id: normal.id }), WHOLE);
    await clear();
  });

  it('does the same for an account tab, and ends what a private tab began', async () => {
    const work = await begin('work', '/ranged?2', { container: 'work' }, 'containers/a/work');
    await sync([{ id: 'work', url: site.url + 'second', private: false, container: 'work', rect: null }, { id: 'hid', url: site.url + 'second', private: true, rect }]);
    const secret = await begin('hid', '/ranged?3', { private: true });
    assert.equal(await state(work.id), 'active', 'closing a tab does not end its download');
    await lock();
    await sleep(1500);
    await unlock();
    assert.equal(await state(secret.id), 'cancelled');
    await until('the account tab’s file', async () => (await state(work.id)) === 'ready', { timeout: 15000 });
    assert.equal(await app.call('download_hash', { id: work.id }), WHOLE);
    await clear();
  });

  it('ends a private download with the last private tab only', async () => {
    const two = { id: 'p2', url: site.url + 'second', private: true, rect: null };
    const secret = await begin('p1', '/ranged?4', { private: true });
    await sync([{ id: 'p1', url: site.url + 'second', private: true, rect }, two]);
    await sync([two]);
    await sleep(700);
    assert.equal(await state(secret.id), 'active');
    await sync([]);
    await until('the end', async () => (await state(secret.id)) === 'cancelled');
    await clear();
  });

  it('pauses only what the server can continue, and goes on after unlocking', async () => {
    await app.call('downloads_at_lock_set', { choice: 'pause' });
    const whole = await begin('b', '/big');
    const parts = await begin('a', '/ranged?5');
    await until('the server was asked', async () => (await list()).every((d) => d.resumable !== null));
    const known = Object.fromEntries((await list()).map((d) => [d.id, d.resumable]));
    assert.deepEqual([known[whole.id], known[parts.id]], [false, true]);
    await lock();
    await sleep(700);
    const before = onDisk();
    await sleep(1500);
    const after = onDisk();
    assert.ok(before.some((size) => size < RANGED_BODY.length && after.includes(size)), `one stands still: ${before} → ${after}`);
    await until('the one that cannot wait', () => onDisk().includes(24 * 1024 * 1024), { timeout: 15000 });
    await unlock();
    assert.equal(await state(whole.id), 'ready');
    await until('the rest', async () => (await state(parts.id)) === 'ready', { timeout: 15000 });
    assert.equal(await app.call('download_hash', { id: parts.id }), WHOLE);
    await clear();
  });

  it('cancels when asked to, and leaves no part of the file', async () => {
    await app.call('downloads_at_lock_set', { choice: 'cancel' });
    const one = await begin('c', '/ranged?6');
    await lock();
    await until('no file', () => onDisk().length === 0);
    await unlock();
    assert.equal(await state(one.id), 'cancelled');
    await app.call('downloads_at_lock_set', { choice: 'continue' });
    await clear();
  });

  it('is paused and continued by hand, and the network coming back does not wake it', async () => {
    const one = await begin('d', '/ranged?7');
    assert.equal(await app.call('download_resumable', { id: one.id }), true);
    await app.call('download_pause', { id: one.id });
    assert.equal(await state(one.id), 'paused');
    await app.call('e2e_network', { open: false }).catch(() => {});
    await sleep(500);
    const [size] = onDisk();
    await sleep(1000);
    assert.deepEqual(onDisk(), [size]);
    assert.equal(await state(one.id), 'paused');
    // The tab may even be closed meanwhile.
    await sync([]);
    await app.call('download_resume', { id: one.id });
    await until('the rest', async () => (await state(one.id)) === 'ready', { timeout: 15000 });
    assert.equal(await app.call('download_hash', { id: one.id }), WHOLE);
    assert.equal(readFileSync(join(cache(), 'parcali.bin')).length, RANGED_BODY.length);
    await clear();
  });

  it('ends everything in the panic wipe', async () => {
    await begin('e', '/ranged?8');
    await app.call('ghost_burn', { lockVault: false });
    await sync([]);
    assert.deepEqual(await list(), []);
    await until('no page and no file', async () => (await pageViews()).length === 0 && (() => { try { return onDisk().length === 0; } catch { return true; } })());
  });
});
