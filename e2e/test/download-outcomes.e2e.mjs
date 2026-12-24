import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { until, RUN } from './helpers.mjs';
import { FILE_BODY, startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

describe('Portable WebView2 download outcomes', function () {
  this.timeout(120000);
  it('saves complete bytes only and distinguishes interruption from cancellation', async () => {
    const name = 'download-outcomes';
    const dir = join(RUN, name, 'KuzgunData', 'Downloads');
    const site = await startSite();
    let app;
    try {
      app = await startStandalone('Synthetic-Download!740', { name });
      const page = await app.open(site.url + 'second', '127.0.0.1');
      await until('download source ready', () => page.evaluate('document.readyState === "complete" && location.pathname === "/second"'));
      const download = async path => {
        // Each transfer follows a fresh user navigation, as in the desktop suite.
        const source = '/second?transfer=' + encodeURIComponent(path);
        await page.send('Page.navigate', { url: new URL(source, site.url).href });
        await until('new download source ready', () => page.evaluate(
          'document.readyState === "complete" && location.pathname + location.search === ' + JSON.stringify(source)));
        await page.send('Runtime.evaluate', { expression: 'location.href=' + JSON.stringify(path), userGesture: true });
      };
      const wait = (filename, predicate) => until(filename, async () =>
        (await app.call('downloads_list')).find(item => item.file_name === filename && predicate(item)),
        { interval: 50, timeout: 30000 }).catch(async error => {
          console.error(site.hits.map(h => h.path), await app.call('downloads_list'));
          throw error;
        });
      await download('/file');
      const ready = await wait('kuzgun-rapor.txt', item => item.state === 'ready');
      const file = await app.call('download_save', { id: ready.id });
      assert.equal(file, join(dir, ready.file_name));
      assert.deepEqual(readFileSync(file), Buffer.from(FILE_BODY));
      await download('/ranged');
      const active = await wait('parcali.bin', item => item.state === 'active' && item.received > 0);
      await app.call('download_cancel', { id: active.id });
      const stopped = await wait(active.file_name, item => item.id === active.id && item.state === 'cancelled');
      assert.ok(stopped.received < stopped.total);
      assert.equal(existsSync(join(dir, active.file_name)), false);
      await download('/broken-file');
      const broken = await wait('interrupted.txt', item => ['interrupted', 'failed'].includes(item.state));
      assert.ok(broken.received < broken.total);
      assert.equal(existsSync(join(dir, broken.file_name)), false);
    } finally {
      app?.stop();
      await site.close();
    }
  });
});
