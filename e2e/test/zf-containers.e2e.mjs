// Account containers on the real engine. WebDriver forces every webview into one
// profile folder, so this runs in a second copy of the app without it.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN desktop — account containers', function () {
  let app;
  let site;
  const open = new Map();

  const sync = () =>
    app.call('panes_sync', {
      panes: [...open].map(([id, container]) => ({ id, url: `${site.url}second`, private: container === 'temp', container, rect: { x: 0, y: 81, w: 900, h: 600 } })),
    });
  const read = (id, script) => app.call('e2e_pane_read', { id, script });
  const add = async (id, container) => {
    open.set(id, container);
    await sync();
    await until(`${id} loaded`, async () => (await read(id, 'document.body && document.body.innerText.trim()').catch(() => '')) === 'ikinci', { timeout: 30000, interval: 300 });
  };
  const drop = async (id) => {
    open.delete(id);
    await sync();
  };
  const cookie = (id) => read(id, 'document.cookie');
  const temporary = (id) => join(ROOT, 'run', 'containers', 'KuzgunData', 'containers', 'temp', id);

  before(async () => {
    site = await startSite();
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'containers', port: 0 });
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  it('keeps the cookies of each account to its own tabs', async () => {
    await add('everyday', '');
    await add('work1', 'work');
    await add('shop1', 'shopping');
    await read('work1', "document.cookie = 'hesap=is; max-age=600'");
    await read('everyday', "document.cookie = 'hesap=gunluk; max-age=600'");
    await add('work2', 'work');
    assert.equal(await cookie('work2'), 'hesap=is', 'the same container is one account');
    assert.equal(await cookie('everyday'), 'hesap=gunluk');
    assert.equal(await cookie('shop1'), '', 'another container starts signed out');
  });

  it('keeps the sign-ins of a work space that asked for it apart from the account containers and the rest', async () => {
    await add('space1', 'ws-work');
    await read('space1', "document.cookie = 'alan=is; max-age=600'");
    await add('space2', 'ws-work');
    assert.equal(await cookie('space2'), 'alan=is', 'the same space is one profile');
    await add('space3', 'ws-school');
    assert.equal(await cookie('space3'), '', 'another space starts signed out');
    assert.equal(await cookie('work2'), 'hesap=is', 'the account container of the same name is another profile');
    assert.equal(await cookie('everyday'), 'hesap=gunluk', 'and the everyday one is untouched');
    await add('space4', 'ws-work');
    assert.equal(await cookie('space4'), 'alan=is');
    assert.ok(existsSync(join(ROOT, 'run', 'containers', 'KuzgunData', 'containers', 'a', 'ws-work')));
    await drop('space1');
    await drop('space2');
    await drop('space3');
    await drop('space4');
  });

  it('forgets a temporary tab the moment it is closed', async () => {
    await add('temp1', 'temp');
    assert.equal(await cookie('temp1'), '');
    await read('temp1', "document.cookie = 'iz=var; max-age=600'");
    await add('temp2', 'temp');
    assert.equal(await cookie('temp2'), '', 'temporary tabs do not share either');
    assert.ok(existsSync(temporary('temp1')), 'it has a folder of its own');
    await drop('temp1');
    await add('temp1', 'temp');
    assert.equal(await cookie('temp1'), '', 'nothing is left');
    await drop('temp1');
    await until('folder removed', () => !existsSync(temporary('temp1')), { timeout: 20000, interval: 500 });
    await sleep(200);
  });
});
