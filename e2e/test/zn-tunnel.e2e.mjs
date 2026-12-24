// A tab tunnel on the real engine, against a small SOCKS5 proxy of our own: what the
// page asks for reaches the proxy, and when the proxy is gone nothing goes around it.
// Runs without WebDriver, which would force every page into one profile.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createSocket } from 'node:dgram';
import { connect, createServer as createTcp } from 'node:net';
import { sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const hits = [];
// A STUN stand-in: a packet arriving here left the engine over UDP, past any proxy.
const stun = createSocket('udp4');
let packets = 0;
stun.on('message', () => packets++);
const asked = [];
const open = new Set();
let site;
let proxy;
let app;

const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));

/** SOCKS5 without a password. `tunneled.test` exists only here. */
function socks() {
  return createTcp((client) => {
    open.add(client);
    client.on('error', () => {});
    client.once('data', () => {
      client.write(Buffer.from([5, 0]));
      client.once('data', (request) => {
        const named = request[3] === 3;
        const host = named ? request.subarray(5, 5 + request[4]).toString() : [...request.subarray(4, 8)].join('.');
        const port = request.readUInt16BE(request.length - 2);
        asked.push({ host, port, named });
        const out = connect(port, '127.0.0.1', () => {
          client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
          client.pipe(out).pipe(client);
        });
        open.add(out);
        out.on('error', () => client.destroy());
      });
    });
  });
}

const page = () => `<!doctype html><meta charset="utf-8"><title>tünel</title><p>ok</p><script>
  window.ice = [];
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${stun.address().port}' }] });
  pc.createDataChannel('x');
  pc.onicecandidate = (e) => e.candidate && window.ice.push(e.candidate.candidate);
  pc.createOffer().then((o) => pc.setLocalDescription(o));
</script>`;

const read = (script) => app.call('e2e_pane_read', { id: 'standalone', script });
const show = (url, extra = {}) =>
  app.call('panes_sync', { panes: [{ id: 'standalone', url, private: false, rect: { x: 0, y: 81, w: 900, h: 600 }, ...extra }] });
const arrived = (path) => until(`${path} reached the site`, () => hits.includes(path), { timeout: 30000 });
/** What the page of `path` was offered after it had time to ask. */
const candidates = async (path) => {
  await until(`${path} asks`, () => read(`location.pathname === '${path}' && Array.isArray(window.ice)`).catch(() => false), { timeout: 30000, interval: 300 });
  await sleep(5000);
  return read('window.ice');
};
const PRIVATE = / (10|192.168|172.(1[6-9]|2d|3[01]))./;

describe('KUZGUN desktop — tab tunnel', function () {
  this.timeout(180000);
  let sitePort;
  let socksPort;

  before(async () => {
    site = createServer((req, res) => {
      hits.push(req.url);
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(page());
    });
    sitePort = await listen(site);
    await new Promise((done) => stun.bind(0, '127.0.0.1', done));
    proxy = socks();
    socksPort = await listen(proxy);
    app = await startStandalone(PASSWORD, { name: 'tunnel', port: 0, twoRows: true });
    await app.call('addons_set', { id: 'tunnel', on: true });
    await app.call('addon_tunnels_set', { tunnels: [{ id: 't1', name: 'Test', address: `socks5://127.0.0.1:${socksPort}` }] });
  });

  after(() => {
    app?.stop();
    for (const socket of open) socket.destroy();
    proxy?.close();
    site?.closeAllConnections();
    site?.close();
    stun.close();
  });

  // The test build grants media permission, which is when an engine would hand out local addresses.
  it('leaves an ordinary page its calls, without the local network’s addresses', async () => {
    await show(`http://127.0.0.1:${sitePort}/plain`);
    const offered = await candidates('/plain');
    assert.equal(asked.length, 0);
    assert.ok(packets > 0, 'UDP works for an ordinary page');
    assert.deepEqual(offered.filter((c) => PRIVATE.test(c)), []);
  });

  it('sends names and loopback addresses to the proxy, and lets no UDP out', async () => {
    packets = 0;
    await show(`http://tunneled.test:${sitePort}/by-name`, { tunnel: 't1' });
    await arrived('/by-name');
    assert.ok(asked.some((a) => a.named && a.host === 'tunneled.test'), JSON.stringify(asked));
    assert.deepEqual(await candidates('/by-name'), []);

    asked.length = 0;
    await show(`http://127.0.0.1:${sitePort}/loopback`, { tunnel: 't1' });
    await arrived('/loopback');
    assert.ok(asked.some((a) => a.host === '127.0.0.1' && a.port === sitePort), JSON.stringify(asked));
    // A trusted address with media permission: still nothing.
    assert.deepEqual(await candidates('/loopback'), []);
    assert.equal(packets, 0);
  });

  it('refuses to fetch for a tunnelled tab itself', async () => {
    const preview = app.call('link_preview', { id: 'standalone', url: `http://127.0.0.1:${sitePort}/peek`, x: 1, y: 1 });
    await assert.rejects(preview, /tunnelled/);
    await assert.rejects(app.call('watch_target', { pane: 'standalone' }), /tunnelled/);
    assert.ok(!hits.includes('/peek'));
  });

  it('does not go around a proxy that stopped answering', async () => {
    for (const socket of open) socket.destroy();
    await new Promise((done) => proxy.close(done));
    await show(`http://127.0.0.1:${sitePort}/proxy-dead`, { tunnel: 't1' });
    await sleep(6000);
    assert.ok(!hits.includes('/proxy-dead'), 'reached the site without the proxy');
  });

  it('does not open a page whose tunnel was deleted', async () => {
    await app.call('addon_tunnels_set', { tunnels: [] });
    await show(`http://127.0.0.1:${sitePort}/deleted`, { tunnel: 't1' });
    await sleep(4000);
    assert.ok(!hits.includes('/deleted'));
    await assert.rejects(read('1'));
  });
});
