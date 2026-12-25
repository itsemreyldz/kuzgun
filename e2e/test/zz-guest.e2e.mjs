// A guest session: beside the owner's window, without the owner's vault, and gone when it ends.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { connect, startStandalone } from './standalone.mjs';

const PASSWORD = 'Synthetic-Guest!3022';
const rect = { x: 0, y: 81, w: 1100, h: 600 };

describe('KUZGUN desktop — a guest', function () {
  this.timeout(120000);
  let app, site;
  before(async () => {
    site = await startSite();
    app = await startStandalone(PASSWORD, { name: 'guest' });
    await app.call('vault_add_bookmark', { title: 'Sahibin', url: 'https://sahibin.example/' });
    await app.call('panes_sync', { panes: [{ id: 'own', url: site.url + 'second', private: false, rect }] });
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  const root = () => join(app.data, 'guest');
  const sessions = () => (existsSync(root()) ? readdirSync(root()) : []);
  const pages = async (dir) => {
    const port = readFileSync(join(dir, 'webview', 'EBWebView', 'DevToolsActivePort'), 'utf8').split('\n')[0].trim();
    return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page');
  };
  /** Begin a session the way the button does, and take hold of its own screen. */
  const begin = async (start = () => app.call('guest_start')) => {
    const known = sessions();
    const before = app.pids();
    await start();
    const name = await until('a session folder', () => sessions().find((n) => !known.includes(n)), { timeout: 20000 });
    const dir = join(root(), name);
    const target = await until('its window', async () => (await pages(dir).catch(() => [])).find((t) => t.url.includes('tauri.localhost')), { timeout: 30000, interval: 300 });
    const shell = await connect(target.webSocketDebuggerUrl);
    await until('its browser', () => shell.evaluate(`!!document.querySelector('#address-bar')`), { timeout: 30000 });
    const call = (cmd, args = {}) => shell.evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).catch((e) => { throw new Error(e?.message ?? JSON.stringify(e)); })`);
    return { dir, shell, call, pid: app.pids().find((p) => !before.includes(p)) };
  };
  const gone = (g) => until('nothing left of it', () => !existsSync(g.dir), { timeout: 40000 });

  it('has a vault of its own, says what it is, and cannot reach the owner’s', async () => {
    const g = await begin();
    assert.equal((await g.call('usage_status')).mode, 'guest');
    const { data } = await g.call('vault_snapshot');
    assert.deepEqual([data.bookmarks.length, data.history.length], [0, 0]);
    const words = await g.shell.evaluate('document.body.innerText');
    assert.match(words, /Misafir oturumu/);
    assert.match(words, /Bilgisayar sahibinin kasası bu pencerede açık değildir/);
    for (const [cmd, args] of [['vault_unlock', { password: PASSWORD }], ['usage_open', {}], ['hello_unlock', {}], ['recovery_save', { password: PASSWORD }], ['import_sources', {}], ['usage_to_standard', { password: PASSWORD }]])
      await assert.rejects(g.call(cmd, args), cmd);
    // The owner's window goes on beside it.
    assert.equal((await app.call('vault_snapshot')).data.bookmarks.length, 1);

    // A page asked for as an ordinary one is private all the same.
    await g.call('panes_sync', { panes: [{ id: 'g1', url: site.url + 'second', private: false, rect }] });
    const page = await until('its page', async () => (await pages(g.dir)).find((t) => t.url.startsWith(site.url)), { timeout: 20000 });
    const inside = await connect(page.webSocketDebuggerUrl);
    await inside.evaluate(`document.cookie = 'misafir=1; max-age=9999'; localStorage.setItem('misafir', '1')`);
    const view = (await g.call('e2e_views')).find((v) => v.label.startsWith('pane-g1'));
    assert.ok(view, 'the page is there');
    inside.close();
    await g.call('vault_lock').catch(() => {});
    g.shell.close();
    await gone(g);
    assert.equal((await app.call('vault_snapshot')).data.bookmarks.length, 1);
    assert.deepEqual(sessions(), []);
  });

  it('keeps what the guest saved, and nothing else', async () => {
    const g = await begin();
    const id = await g.call('download_url', { url: site.url + 'ranged?guest' });
    await until('the file', async () => (await g.call('downloads_list')).find((d) => d.id === id)?.state === 'ready', { timeout: 30000 });
    const path = await g.call('download_save', { id });
    assert.ok(!path.startsWith(g.dir), 'outside the session');
    await g.call('e2e_exit').catch(() => {});
    g.shell.close();
    await gone(g);
    const saved = readdirSync(join(app.data, 'Downloads'));
    assert.equal(saved.length, 1);
  });

  it('that was cut off leaves nothing a later start would keep', async () => {
    const g = await begin();
    process.kill(g.pid);
    g.shell.close();
    await sleep(2500);
    const left = existsSync(g.dir) ? readdirSync(g.dir) : [];
    if (left.includes('vault')) assert.ok(!readdirSync(join(g.dir, 'vault')).includes('device.bin'), 'its key was never written');
    await app.restart();
    await gone(g);
  });

  it('is offered on the lock screen too, and does not open the vault', async () => {
    await app.evaluate(`document.querySelector('[aria-label="Kasayı kilitle"]').click()`);
    await app.waitFor('#master-password');
    const g = await begin(() => app.click('//button[normalize-space()="Misafir penceresi aç"]'));
    assert.equal(await app.call('vault_snapshot'), null);
    await g.shell.evaluate(`document.querySelector('[data-testid=guest-chip]').click()`);
    await until('the question', () => g.shell.evaluate(`/Misafir oturumu bitsin mi/.test(document.body.innerText)`));
    await g.shell.evaluate(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Evet, bitir').click()`);
    g.shell.close();
    await gone(g);
  });
});
