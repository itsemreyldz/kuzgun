import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { startStandalone } from './standalone.mjs';
import { sleep, until } from './helpers.mjs';

const password = 'P4!Local-Isolation-77';
const hits = [];
const filename = 'isolation-' + process.pid + '.txt';
const server = createServer((req, res) => {
  hits.push(req.url);
  if (req.url === '/download') {
    res.writeHead(200, { 'Content-Disposition': `attachment; filename="${filename}"`, 'Content-Type': 'application/octet-stream' });
    res.end('isolated');
    return;
  }
  if (req.url === '/redirect') {
    res.writeHead(302, { Location: '/login' }).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end('<title>Local</title><form action="/signed"><input name="account"><button>Sign in</button></form>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
// Local STUN binding responder. Return the observed IPv4 address and port only.
const stun = createSocket('udp4');
await new Promise(resolve => stun.bind(0, '127.0.0.1', resolve));
let bindings = 0;
stun.on('message', (packet, peer) => {
  if (packet.length < 20 || packet.readUInt16BE() !== 1 || packet.readUInt32BE(4) !== 0x2112a442) return;
  const reply = Buffer.alloc(32);
  packet.copy(reply, 4, 4, 20);
  reply.writeUInt16BE(0x0101, 0);
  reply.writeUInt16BE(12, 2);
  reply.writeUInt16BE(0x0020, 20);
  reply.writeUInt16BE(8, 22);
  reply[25] = 1;
  reply.writeUInt16BE(peer.port ^ 0x2112, 26);
  peer.address.split('.').forEach((n, i) => { reply[28+i] = Number(n) ^ reply[4+i]; });
  bindings++;
  stun.send(reply, peer.port, peer.address);
});
let app;
try {
  app = await startStandalone(password, { name: 'phase043', port: 0, env: { KUZGUN_E2E_CHECK_PERMISSIONS: '1' } });
  const home = await app.evaluate('location.href');
  console.log('shell', home);
  assert.equal(new URL(home).origin, 'http://tauri.localhost');
  for (const path of ['/shell', '/redirect']) {
    await app.evaluate('location.assign(' + JSON.stringify(base + path) + ')');
    await sleep(400);
    assert.equal(await app.evaluate('location.href'), home);
  }
  await app.evaluate(`window.open('${base}/popup');const f=document.createElement('iframe');f.src='${base}/frame';document.body.append(f);void 0`);
  await sleep(500);
  const shellHits = hits.slice();
  assert.ok(!hits.includes('/popup') && !hits.includes('/frame'));
  console.log('shell navigation, popup and frame blocked');
  const page = await app.open(base + '/redirect', '127.0.0.1');
  await until('login', () => page.evaluate('location.pathname === "/login" && !!document.forms.length'));
  assert.equal(await page.evaluate(`(async()=>{try{await window.__TAURI_INTERNALS__.invoke('vault_exists');return false}catch{return true}})()`), true);
  await page.evaluate(`document.cookie='session=test; Max-Age=600; Path=/';document.cookie='ephemeral=one; Path=/';document.querySelector('input').value='local';document.forms[0].requestSubmit()`);
  await until('form navigation', () => page.evaluate('location.search === "?account=local"'));
  assert.deepEqual(await page.evaluate('document.cookie.split("; ").sort()'), ['ephemeral=one', 'session=test']);
  console.log('redirect, login form, cookie and IPC boundary passed');
  await until('signed document ready', () => page.evaluate('document.readyState === "complete" && !!document.forms.length'));
  assert.equal(await page.evaluate('Notification.requestPermission().catch(e=>String(e).includes("notification.request_permission not allowed")?"denied":"unexpected")'), 'denied');
  assert.equal(await page.evaluate('new Promise(r=>navigator.geolocation.getCurrentPosition(()=>r(0),e=>r(e.code),{timeout:4000}))'), 1);
  console.log('notification and location denied');
  const media = async (target, kind, userGesture) => {
    const reply = await target.send('Runtime.evaluate', {
      expression: 'navigator.mediaDevices.getUserMedia({' + kind + ':true}).then(s=>{s.getTracks().forEach(t=>t.stop());return "granted"}, e=>e.name)',
      awaitPromise: true, returnByValue: true, userGesture,
    });
    return reply.result?.result?.value;
  };
  await until('no active shell gesture', () => app.evaluate('!navigator.userActivation.isActive'));
  for (const kind of ['audio', 'video']) {
    assert.equal(await media(page, kind, true), 'NotAllowedError', 'web ' + kind);
    assert.equal(await media(app, kind, false), 'NotAllowedError', 'passive ' + kind);
  }
  for (const kind of ['audio', 'video']) {
    assert.equal(await media(app, kind, true), 'NotAllowedError', 'unrelated gesture ' + kind);
    await app.call('shell_media_intent', { camera: kind === 'video' });
    assert.equal(await media(app, kind, true), 'granted', 'user ' + kind);
  }
  assert.equal(await media(app, 'video', true), 'NotAllowedError', 'single-use camera intent');
  console.log('synthetic camera and microphone permission checks passed');
  await page.send('Runtime.evaluate', { expression: "location.href='/download'", userGesture: true });
  await until('download ready', async () => (await app.call('downloads_list')).some(d =>
    d.file_name === filename && d.received === 8 && d.state.toLowerCase() === 'ready')).catch(async error => { console.log(hits, await app.call('downloads_list')); throw error; });
  console.log('download passed');
  const frame = await page.evaluate(`new Promise(resolve => {
    const child = document.createElement('iframe');
    child.onload = () => resolve(child.contentDocument?.title);
    child.src = '/embedded';
    document.body.append(child);
  })`);
  assert.equal(frame, 'Local');
  await app.evaluate(`(() => {
    window.openedUrls = [];
    const api = window.__TAURI_INTERNALS__;
    return api.invoke('plugin:event|listen', {
      event: 'kuzgun://pane', target: { kind: 'Any' },
      handler: api.transformCallback(({payload}) => {
        if (payload.kind === 'open_tab') window.openedUrls.push(payload.url);
      })
    });
  })()`);
  await until('no active web gesture', () => page.evaluate('!navigator.userActivation.isActive'));
  await page.evaluate("window.open('/no-gesture');void 0");
  await sleep(500);
  assert.ok(!hits.includes('/no-gesture'));
  assert.deepEqual(await app.evaluate('window.openedUrls'), []);
  await page.send('Runtime.evaluate', { expression: "window.open('/approved');void 0", userGesture: true });
  await until('popup routed to a tab', () => app.evaluate('window.openedUrls.length === 1'));
  assert.deepEqual(await app.evaluate('window.openedUrls'), [base + '/approved']);
  console.log('user popup routed to tab');
  const rtc = await page.evaluate(`(async () => {
    const sender = new RTCPeerConnection({iceServers: [{urls: 'stun:127.0.0.1:${stun.address().port}'}]});
    const receiver = new RTCPeerConnection({iceServers: [{urls: 'stun:127.0.0.1:${stun.address().port}'}]});
    const canvas = document.createElement('canvas');
    const track = canvas.captureStream(10).getVideoTracks()[0];
    const timer = setInterval(() => canvas.getContext('2d').fillRect(0,0,30,30), 100);
    try {
      sender.addTrack(track);
      const video = document.createElement('video');
      video.muted = true;
      const received = new Promise(resolve => {
        receiver.ontrack = event => {
          video.srcObject = new MediaStream([event.track]);
          video.onloadeddata = () => resolve(video.videoWidth);
          video.play().catch(() => resolve(0));
        };
        setTimeout(() => resolve(0), 10000);
      });
      const exchange = async (a,b,description) => {
        await a.setLocalDescription(description);
        if (a.iceGatheringState !== 'complete') await new Promise(resolve => {
          a.onicegatheringstatechange = () => { if (a.iceGatheringState === 'complete') resolve(); };
          setTimeout(resolve, 3000);
        });
        await b.setRemoteDescription(a.localDescription);
      };
      await exchange(sender, receiver, await sender.createOffer());
      await exchange(receiver, sender, await receiver.createAnswer());
      const width = await received;
      return { width, ice: sender.iceConnectionState, candidates: (sender.localDescription.sdp.match(/a=candidate:/g) || []).length };
    } finally { clearInterval(timer); track.stop(); sender.close(); receiver.close(); }
  })()`);
  console.log('embedded page and unsolicited popup passed. Local WebRTC result', rtc, bindings);
  await app.call('panes_sync', { panes: [] });
  const reopened = await app.open(base + '/reopened', '127.0.0.1');
  await until('same vault reopened', () => reopened.evaluate('location.pathname === "/reopened"'));
  const beforeSwitch = await reopened.evaluate('document.cookie.split("; ")');
  assert.ok(beforeSwitch.includes('session=test'), 'persistent cookie after closing normal panes');
  assert.ok(beforeSwitch.includes('ephemeral=one'), 'last normal pane must not end the session');
  await app.call('panes_sync', { panes: [] });
  const hidden = await app.open(base + '/private', '127.0.0.1', { private: true });
  await until('private', () => hidden.evaluate('location.pathname === "/private"'));
  assert.equal(await hidden.evaluate('document.cookie'), '');
  console.log('private session isolated');
  await app.call('panes_sync', { panes: [] });
  const secondary = 'B4!Local-Secondary-77';
  await app.call('decoy_set', { password: secondary });
  await app.call('vault_lock');
  await app.call('vault_unlock', { password: secondary });
  const decoy = await app.open(base + '/decoy', '127.0.0.1', {}, 'containers/b/day');
  await until('decoy', () => decoy.evaluate('location.pathname === "/decoy"'));
  assert.equal(await decoy.evaluate('document.cookie'), '');
  await decoy.evaluate("document.cookie='session=secondary; Max-Age=600; Path=/'");
  await app.call('vault_lock');
  await app.call('vault_unlock', { password });
  const normal = await app.open(base + '/back', '127.0.0.1');
  await until('normal session', () => normal.evaluate('location.pathname === "/back"'));
  const cookies = await normal.evaluate('document.cookie.split("; ")');
  assert.ok(cookies.includes('session=test') && !cookies.includes('session=secondary'));
  assert.ok(!cookies.includes('ephemeral=one'), 'lock ends the previous session');
  await normal.evaluate("document.cookie='restartOnly=one; Path=/'");
  await app.call('panes_sync', { panes: [] });
  await app.restart();
  const afterRestart = await app.open(base + '/after-restart', '127.0.0.1');
  await until('restarted normal page', () => afterRestart.evaluate('location.pathname === "/after-restart"'));
  const restored = await afterRestart.evaluate('document.cookie.split("; ")');
  assert.ok(restored.includes('session=test') && !restored.includes('restartOnly=one') && !restored.includes('session=secondary'));
  console.log('session lifetime, persistent cookie and restart passed');
  console.log('decoy and return to normal isolated');
  assert.deepEqual(shellHits, []);
  // One engine, two profiles on disk: the interface never writes into the websites' one.
  const engine = join(app.data, 'webview', 'EBWebView');
  const own = Buffer.from('kuzgun-interface').toString('hex');
  assert.ok(existsSync(join(engine, 'WV2Profile_' + own)) && existsSync(join(engine, 'Default')));
  assert.ok(!existsSync(join(app.data, 'webview-ui')));
  await app.evaluate("localStorage.setItem('kz-probe', '1')");
  assert.equal(await afterRestart.evaluate("localStorage.getItem('kz-probe')"), null);
  console.log('interface and website profiles are separate');
  const locked = () => app.evaluate('!!document.querySelector("input[type=password]")');
  void app.send('Page.crash');
  await sleep(1500);
  await app.reattach();
  await until('lock screen after the interface crashed', locked);
  assert.equal(await app.call('vault_snapshot'), null, 'the vault is closed');
  const [before] = app.pids();
  const root = execFileSync('powershell', ['-NoProfile', '-Command',
    `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${before} AND Name='msedgewebview2.exe'").ProcessId`], { encoding: 'utf8' }).trim().split(/\s+/);
  assert.equal(root.length, 1, 'one engine process serves the interface and the everyday pages');
  process.kill(Number(root[0]));
  await until('KUZGUN started anew', () => app.pids().some((pid) => pid !== before), { timeout: 20000 });
  await app.reattach();
  await until('lock screen after the engine was lost', locked);
  console.log('interface crash and engine loss recovered to the lock screen');
  assert.equal(rtc.width, 300, 'WebRTC remote video width');
} finally {
  app?.stop();
  server.close();
  stun.close();
}
