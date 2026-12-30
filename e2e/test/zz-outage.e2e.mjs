// Every outside service is out of reach: KUZGUN starts as fast, keeps what it had, says so, and tries again when asked.
// The copy is told of a proxy that does not exist, so nothing it asks for itself leaves this computer.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const NOWHERE = 'http://127.0.0.1:9';

describe('KUZGUN desktop — no outside service answers', function () {
  this.timeout(180000);
  let app;
  let site;
  let base;

  before(async () => {
    site = createServer((req, res) => (res.writeHead(200, { 'content-type': 'text/html' }), res.end('<title>Yerel sayfa</title>')));
    const number = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));
    base = `http://127.0.0.1:${number}/`;
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'outage', port: 0, twoRows: true, env: { HTTPS_PROXY: NOWHERE, HTTP_PROXY: NOWHERE, ALL_PROXY: NOWHERE } });
  });
  after(() => {
    app?.stop();
    site?.closeAllConnections();
    site?.close();
  });

  it('opens, and shows a page, all the same', async () => {
    const from = Date.now();
    await app.restart();
    await app.waitFor('#address-bar');
    assert.ok(Date.now() - from < 30000);
    await app.type('#address-bar', base);
    await app.enter();
    await until('the page', async () => (await app.call('e2e_views')).some((v) => v.url === base), { timeout: 15000 });
  });

  it('keeps the filter list it has', async () => {
    const ask = () => app.call('shield_check', { url: 'https://www.google-analytics.com/analytics.js', sourceUrl: 'https://a.example/', resourceType: 'script' });
    const before = await ask();
    assert.equal(before.action, 'block');
    const { rules } = await app.call('shield_stats');
    assert.ok(rules > 0);
    await assert.rejects(app.call('updater_refresh_filters'));
    assert.deepEqual(await ask(), before);
    assert.equal((await app.call('shield_stats')).rules, rules);
  });

  it('answers soon, says what failed, and asks again only when told to', async () => {
    for (const command of ['exchange_rates', 'sdk_store']) {
      for (const time of ['first', 'second']) {
        const from = Date.now();
        const error = await app.call(command).then(() => null, (e) => e);
        assert.ok(error, `${command} did not fail (${time})`);
        assert.ok(Date.now() - from < 12000, `${command} took ${Date.now() - from} ms`);
      }
    }
    await app.call('update_check', { manual: true }).catch(() => {});
    const status = await until('the update centre to give up', async () => {
      const s = await app.call('update_status');
      return s.stage !== 'checking' && s;
    }, { timeout: 40000 });
    assert.notEqual(status.stage, 'ready');
    assert.ok(status.reason || status.stage === 'error' || status.stage === 'offline', JSON.stringify(status));
  });
});
