// A picture of a whole page: what stays put on the screen is in it once, a page that grows does not run away, a very long
// one is cut and said so, and the reader stays where they were. Runs without WebDriver.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const page = (title, rows, grows) => `<!doctype html><meta charset="utf-8"><title>${title}</title><style>
*{box-sizing:border-box}body{margin:0;font:14px sans-serif;background:#fff}
#fixed{position:fixed;inset:0 0 auto 0;height:40px;background:#f00}#sticky{position:sticky;top:40px;height:30px;background:#00f}
main>div{height:100px;border-bottom:1px solid #ccc}</style><div id="fixed"></div><div style="height:40px"></div><div id="sticky"></div><main></main><script>
const add = (n) => { for (let i = 0; i < n; i++) document.querySelector('main').append(Object.assign(document.createElement('div'), { textContent: 'satır' })); };
add(${rows}); window.added = 0;
${grows ? "addEventListener('scroll', () => { if (scrollY + innerHeight > document.body.scrollHeight - 300) { added++; add(10); } });" : ''}</script>`;

describe('KUZGUN desktop — a picture of the whole page', function () {
  this.timeout(120000);
  let app, server, base;
  const active = () => app.evaluate(`document.querySelector('[role="tab"][data-tab][aria-selected="true"]').dataset.tab`);
  const read = async (script) => app.call('e2e_pane_read', { id: await active(), script });
  const open = async (path, title) => {
    await app.type('#address-bar', base + path);
    await app.enter();
    await until(title, () => read(`document.title === '${title}' && document.readyState === 'complete'`).catch(() => false));
    await sleep(500);
  };
  /** How many separate bands of a colour the picture has in one column, and its size. */
  const bands = (image) =>
    app.evaluate(`(async () => {
      const picture = new Image(); picture.src = 'data:image/png;base64,${image}'; await picture.decode();
      const canvas = new OffscreenCanvas(1, picture.height); const pen = canvas.getContext('2d'); pen.drawImage(picture, -400, 0);
      const data = pen.getImageData(0, 0, 1, picture.height).data; const count = { red: 0, blue: 0 }; let last = '';
      for (let y = 0; y < picture.height; y++) { const [r, g, b] = data.slice(y * 4, y * 4 + 3); const now = r > 200 && g < 60 && b < 60 ? 'red' : b > 200 && r < 60 && g < 60 ? 'blue' : ''; if (now && now !== last) count[now]++; last = now; }
      return { ...count, height: picture.height, ratio: devicePixelRatio }; })()`);

  before(async () => {
    server = createServer((req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(req.url === '/uzun' ? page('uzun', 300) : req.url === '/buyuyen' ? page('buyuyen', 40, true) : page('kisa', 60));
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${server.address().port}`;
    app = await startStandalone('Synthetic-Shot!320', { name: 'shot', port: 9397 });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(async () => {
    app?.stop();
    server?.closeAllConnections();
    await new Promise((done) => server?.close(done));
  });

  it('has what stays put once, and leaves the reader and the size of the page alone', async () => {
    await open('/kisa', 'kisa');
    const id = await active();
    for (const step of [null, 'in']) {
      if (step) await app.call('pane_zoom', { id, step });
      await read('(scrollTo(0, 2000), true)');
      await sleep(400);
      const before = await read('[scrollY, innerWidth, devicePixelRatio]');
      const { image, cut } = await app.call('pane_shot_page', { id });
      const seen = await bands(image);
      assert.equal(cut, false);
      assert.deepEqual([seen.red, seen.blue], [1, 1], JSON.stringify(seen));
      assert.ok(seen.height >= 6000, `the whole page: ${seen.height}`);
      await sleep(300);
      assert.deepEqual(await read('[scrollY, innerWidth, devicePixelRatio]'), before);
    }
    await app.call('pane_zoom', { id, step: 'reset' });
  });

  it('does not run after a page that grows while it is scrolled', async () => {
    await open('/buyuyen', 'buyuyen');
    const { image } = await app.call('pane_shot_page', { id: await active() });
    assert.ok((await bands(image)).height < 12000);
    assert.ok((await read('added')) <= 2, 'the page was not scrolled to its end again and again');
  });

  it('cuts a very long page, and says so', async () => {
    await open('/uzun', 'uzun');
    const { image, cut } = await app.call('pane_shot_page', { id: await active() });
    const seen = await bands(image);
    assert.equal(cut, true);
    assert.ok(seen.height <= 16000 * seen.ratio + 1, String(seen.height));
  });
});
