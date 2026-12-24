import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

describe('Session recovery after process exit', function () {
  this.timeout(120000);
  it('restores only normal tabs and asks when automatic recovery is disabled', async () => {
    const site = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<title>Session ' + (req.url === '/normal' ? 'normal' : 'private') + '</title>');
    });
    const port = await new Promise(resolve => site.listen(0, '127.0.0.1', () => resolve(site.address().port)));
    const base = 'http://127.0.0.1:' + port;
    let app;
    try {
      app = await startStandalone('Synthetic-Recovery-75!', { name: 'restore-test', twoRows: true });
      const settings = (await app.call('vault_snapshot')).data.settings;
      const configure = restore_session => app.call('vault_update_settings', { settings: { ...settings, restore_session } });
      const saved = async () => (await app.call('vault_snapshot')).data.session.map(tab => tab.url);
      const visit = async path => {
        await app.type('#address-bar', base + path);
        await app.enter();
        await until('local page loaded', async () => (await app.call('e2e_views')).some(v => v.url === base + path));
      };
      await configure(false);
      await app.restart();
      await visit('/normal');
      await until('normal session saved', async () => (await saved()).includes(base + '/normal'));
      await app.click('[aria-label="Yeni gizli sekme"]');
      await visit('/private');
      await app.restart();
      await app.waitFor('[aria-label="Neredeydim"]');
      assert.deepEqual(await saved(), [base + '/normal']);
      await app.click('//button[normalize-space()="Devam et"]');
      const normal = async () => (await app.call('e2e_views')).some(v => v.url === base + '/normal');
      await until('manual restore', normal);
      await configure(true);
      await app.restart();
      await until('automatic restore', normal);
      assert.deepEqual(await saved(), [base + '/normal']);
      assert.ok(!(await app.call('e2e_views')).some(v => v.url === base + '/private'));
    } finally {
      app?.stop();
      site.closeAllConnections();
      site.close();
    }
  });
});
