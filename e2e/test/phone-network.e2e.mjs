import assert from 'node:assert/strict';
import { startStandalone } from './standalone.mjs';

describe('Phone sharing on network changes', function () {
  this.timeout(90000);

  it('revokes the link and refuses new offers on open Wi-Fi', async () => {
    const app = await startStandalone('Synthetic-Phone-74!', { name: 'phone-network-045' });
    const offer = () => app.call('phone_text', { text: 'synthetic transfer' });
    try {
      const first = await offer();
      assert.equal(new URL(first.url).hostname, '127.0.0.1');
      await app.call('e2e_network', { open: true });
      assert.equal(await app.call('network_open'), true);
      await assert.rejects(offer(), /open Wi-Fi/);
      const result = await fetch(first.url, { signal: AbortSignal.timeout(3000) })
        .then(response => response.ok, error => {
          assert.ok(['ECONNREFUSED', 'ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code), String(error.cause));
          return false;
        });
      assert.equal(result, false);
      await app.call('e2e_network', { open: false });
      const next = await offer();
      assert.notEqual(next.url, first.url);
      assert.equal(await (await fetch(next.url, { signal: AbortSignal.timeout(5000) })).text(), 'synthetic transfer');
    } finally {
      app.stop();
    }
  });
});
