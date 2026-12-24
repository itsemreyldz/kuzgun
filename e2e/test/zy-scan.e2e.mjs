// Pairing by QR code with the computer's camera, end to end: one copy opens a pairing window, a second
// copy reads its QR code from a camera and syncs. The camera is the engine's own test camera playing
// a video of the real QR code (no webcam is needed), so it goes through the real
// getUserMedia and the real decoder. Runs without WebDriver (see standalone.mjs). Only the camera input is synthetic.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { until, RUN } from './helpers.mjs';
import { connect, startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const HOST_PORT = 9381;
const SCAN_PORT = 9382;
const W = 640;
const H = 480;

/** A Y4M video (one frame, the engine repeats it) of `rows` drawn black on white with a quiet zone. */
function y4m(rows) {
  const size = rows.length;
  const scale = Math.floor(H / (size + 8));
  const left = Math.floor((W - size * scale) / 2);
  const top = Math.floor((H - size * scale) / 2);
  const y = Buffer.alloc(W * H, 235);
  rows.forEach((row, my) => {
    for (let mx = 0; mx < size; mx++) {
      if (row[mx] !== '1') continue;
      for (let dy = 0; dy < scale; dy++) y.fill(16, (top + my * scale + dy) * W + left + mx * scale, (top + my * scale + dy) * W + left + (mx + 1) * scale);
    }
  });
  const chroma = Buffer.alloc((W / 2) * (H / 2), 128);
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\nFRAME\n`), y, chroma, chroma]);
}

let host;
let scanner;

/** A page of the scanner copy's own window or its popup menu, found by something it has. */
async function pageWhere(port, probe) {
  return until(
    'the page',
    async () => {
      const all = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      for (const t of all.filter((t) => t.type === 'page' && t.url.includes('tauri.localhost'))) {
        const page = await connect(t.webSocketDebuggerUrl);
        if (await page.evaluate(probe).catch(() => false)) return page;
        page.close();
      }
      return null;
    },
    { timeout: 30000, interval: 500 },
  );
}

describe('KUZGUN desktop — pairing with the camera', function () {
  this.timeout(240000);

  before(async () => {
    host = await startStandalone(PASSWORD, { name: 'scan-host', port: HOST_PORT });
    await host.call('vault_add_bookmark', { title: 'Evdeki yer imi', url: 'https://ev.example/', folder: '' });
  });

  after(() => {
    scanner?.stop();
    host?.stop();
  });

  it('reads the QR code of the other copy and syncs, without typing anything', async () => {
    const offer = await host.call('sync_host_start');
    const dir = join(RUN, 'scan-camera');
    mkdirSync(dir, { recursive: true });
    const video = join(dir, 'qr.y4m');
    writeFileSync(video, y4m(offer.qr.rows));

    // The scanner copy has a test camera that plays the video.
    scanner = await startStandalone(PASSWORD, {
      name: 'scan-reader',
      port: SCAN_PORT,
      env: {
        KUZGUN_E2E_CHECK_PERMISSIONS: '1',
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${SCAN_PORT} --use-fake-device-for-media-stream --use-file-for-fake-video-capture=${video}`,
      },
    });
    await scanner.restart();

    await scanner.click('[aria-label="Diğer araçlar"]');
    const menu = await pageWhere(SCAN_PORT, "'__KZ_POPUP__' in window");
    try {
      await until('the menu line', () => menu.evaluate("!!([...document.querySelectorAll('[role^=\"menuitem\"]')].find((x) => x.textContent.trim().startsWith('Cihaz Eşitleme')))"), { timeout: 15000 });
      await menu.evaluate("[...document.querySelectorAll('[role^=\"menuitem\"]')].find((x) => x.textContent.trim().startsWith('Cihaz Eşitleme')).click()");
    } finally {
      menu.close();
    }

    await scanner.waitFor('//button[normalize-space()="QR kodu okut"]');
    const click = await scanner.send('Runtime.evaluate', {
      expression: "[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='QR kodu okut').click()",
      userGesture: true,
    });
    assert.ok(!click.error && !click.result.exceptionDetails);
    const said = () => scanner.evaluate(`[...document.querySelectorAll('[role="status"],[role="alert"]')].map((e) => e.textContent).join(' | ')`);
    await until('the pairing finished', async () => /Eşitlendi\./.test(await said()), { timeout: 60000, interval: 500 }).catch(async (e) => {
      throw new Error(`${e.message}; the screen said: ${await said()}`);
    });

    const mine = await scanner.call('vault_snapshot');
    assert.ok(mine.data.bookmarks.some((b) => b.url === 'https://ev.example/'), 'the bookmark of the other copy arrived');
    assert.equal(await scanner.evaluate("document.querySelector('video')"), null, 'the camera view closed once the code was read');
  });
});
