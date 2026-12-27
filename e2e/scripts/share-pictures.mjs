// The pictures that stand for the site and the repository where a link is shared, drawn by the engine from the pictures of
// site-shots.mjs and the approved mark:   node scripts/share-pictures.mjs <folder with tr-dark and en-dark> [exe]
import { readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join, resolve } from 'node:path';
import { mark, word } from '../../website/tools/frame.mjs';
import { ROOT, sleep, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

const [from, program] = process.argv.slice(2);
const OUT = [
  ['tr', 1200, 630, 'website/assets/share-tr.png'],
  ['en', 1200, 630, 'website/assets/share-en.png'],
  ['en', 1280, 640, 'docs/media/github-social-preview.png'],
];
const page = (lang) => `<!doctype html><meta charset="utf-8"><title>share</title><style>
body{margin:0;height:100vh;overflow:hidden;position:relative;background:#121625;color:#FAF9F4;font-family:"Segoe UI Variable Display","Segoe UI",sans-serif}
.mark{position:absolute;left:72px;top:72px;display:flex;align-items:center;gap:16px}h1{position:absolute;left:70px;top:222px;margin:0;max-width:440px;font-size:80px;line-height:1.02;letter-spacing:-.03em;font-weight:680}
p{position:absolute;left:73px;bottom:64px;margin:0;font-size:25px;color:#BFCBFF}img{position:absolute;left:560px;top:96px;width:900px;border-radius:14px;box-shadow:0 30px 80px rgb(0 0 0/.5)}</style>
<div class="mark">${mark(54)}${word(20)}</div><h1>${lang === 'tr' ? 'Alan<br>senin.' : 'The space<br>is yours.'}</h1><p>${lang === 'tr' ? 'Windows için açık kaynaklı tarayıcı' : 'An open-source browser for Windows'}</p><img src="/${lang}.png">`;
const server = http.createServer((req, res) => {
  const lang = req.url.slice(1, 3);
  if (!['tr', 'en'].includes(lang)) return void res.writeHead(404).end();
  if (req.url.endsWith('.png')) return void res.writeHead(200, { 'content-type': 'image/png' }).end(readFileSync(join(resolve(from), `${lang}-dark`, 'hero.png')));
  res.writeHead(200, { 'content-type': 'text/html' }).end(page(lang));
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const app = await startStandalone('Synthetic-Share!3110', { name: 'share', program: program && resolve(program) });
try {
  await app.restart();
  await app.waitFor('#address-bar');
  const id = await app.evaluate(`document.querySelector('[role="tab"][data-tab][aria-selected="true"]').dataset.tab`);
  const cdp = (method, params) => app.call('e2e_pane_cdp', { id, method, params });
  for (const [lang, width, height, file] of OUT) {
    await app.type('#address-bar', `http://127.0.0.1:${server.address().port}/${lang}?${width}`);
    await app.enter();
    await until(file, () => app.call('e2e_pane_read', { id, script: `document.title==='share' && location.search==='?${width}' && document.images[0]?.complete && document.images[0].naturalWidth>0` }).catch(() => false), { timeout: 15000 });
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    // Loaded is not yet drawn: the picture is decoded and two frames pass before it is taken.
    await cdp('Runtime.evaluate', { expression: 'document.images[0].decode().then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))', awaitPromise: true });
    await sleep(400);
    const { data } = await cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 }, captureBeyondViewport: true });
    writeFileSync(join(ROOT, '..', file), Buffer.from(data, 'base64'));
    console.log(file);
  }
} finally {
  app.stop();
  server.close();
}
