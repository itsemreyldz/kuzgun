// The drawing editor with a real canvas and real files. Runs without WebDriver.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { PICK_DIR } from './hooks.mjs';
import { pdfOf } from './server.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN desktop — drawing', function () {
  this.timeout(240000);
  let app;
  const press = (name) => app.click(`[aria-label="${name}"]`);
  const button = (name) => app.click(`//button[normalize-space()="${name}"]`);
  /** Where a point of the page lies in the window. */
  const at = (x, y) =>
    app.evaluate(`(() => { const s = document.querySelector('.kz-paper').getBoundingClientRect(); const w = Number(document.querySelector('[data-testid="shot-canvas"]').dataset.page.split('x')[0]); return [s.left + ${x} * s.width / w, s.top + ${y} * s.width / w]; })()`);
  const mouse = (type, [x, y], more = {}) => app.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
  const drag = async (from, to, more) => {
    const [a, b] = [await at(...from), await at(...to)];
    await mouse('mousePressed', a, more);
    for (let i = 1; i <= 5; i++) await mouse('mouseMoved', [a[0] + ((b[0] - a[0]) * i) / 5, a[1] + ((b[1] - a[1]) * i) / 5], more);
    await mouse('mouseReleased', b, more);
    await sleep(80);
  };
  /** Give the hidden file field a file made in the page. */
  const choose = (name, type, body, label = 'Görsel veya çizim projesi') =>
    app.evaluate(`(async () => { const blob = await (${body})(); const box = new DataTransfer(); box.items.add(new File([blob], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} })); const field = document.querySelector('input[type=file][aria-label="${label}"]'); field.files = box.files; field.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  /** Four colours of a saved picture, read back by the engine. */
  const colours = (file, type, points) =>
    app.evaluate(`(async () => { const i = new Image(); i.src = 'data:${type};base64,${readFileSync(join(PICK_DIR, file)).toString('base64')}'; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return [[c.width, c.height], ...${JSON.stringify(points)}.map(([a, b]) => [...x.getImageData(a, b, 1, 1).data])]; })()`);
  const written = (file) => until(file, () => existsSync(join(PICK_DIR, file)), { timeout: 15000 });
  const shot = (name) => {
    mkdirSync(join(ROOT, 'shots'), { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'shot-windows.ps1'), '-ProcessId', String(app.pids()[0]), '-Out', join(ROOT, 'shots', `${name}.png`)], { stdio: 'pipe' });
  };
  const exportAs = async (format) => {
    await button('Dışa aktar…');
    await app.click(`//button[@role="radio" and contains(., "${format}")]`);
    await until('the preview', () => app.evaluate(`!!document.querySelector('[role=dialog] img')?.naturalWidth`), { timeout: 10000 });
    if (format === 'PNG') shot('draw-export');
    await app.click('//div[@role="dialog"]//button[normalize-space()="Kaydet"]');
  };

  before(async () => {
    mkdirSync(PICK_DIR, { recursive: true });
    for (const f of ['foto.png', 'foto.svg', 'foto.kzdraw', 'foto.pdf', 'fatura işaretli.pdf']) rmSync(join(PICK_DIR, f), { force: true });
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'draw', port: 0, env: { KUZGUN_E2E_PICK_DIR: PICK_DIR } });
    await app.restart();
    await app.waitFor('#address-bar');
    await app.type('#address-bar', 'kuzgun://studio');
    await app.enter();
    await app.click('//button[@role="tab" and normalize-space()="Çizim"]');
    await app.waitFor('input[type=file][aria-label="Görsel veya çizim projesi"]');
  });
  after(() => app?.stop());

  it('opens a picture of the user’s and draws on it', async () => {
    // Left half red, right half blue, with small stripes to be hidden.
    await choose('foto.png', 'image/png', `async () => { const c = document.createElement('canvas'); c.width = 800; c.height = 500; const x = c.getContext('2d'); x.fillStyle = '#f00'; x.fillRect(0, 0, 400, 500); x.fillStyle = '#00f'; x.fillRect(400, 0, 400, 500); x.fillStyle = '#0f0'; x.fillRect(100, 100, 100, 40); return new Promise((d) => c.toBlob(d)); }`);
    await app.waitFor('[data-testid="shot-canvas"][data-page="800x500"]');
    await until('the picture is loaded', () => app.evaluate(`!([...document.querySelectorAll('[data-testid=draw] button')].find((b) => b.textContent === 'Kaydet').disabled)`), { timeout: 5000 });
    await press('Dikdörtgen');
    await drag([450, 50], [650, 150]);
    await press('Karart');
    await drag([90, 90], [210, 150]);
    await press('Bulanıklaştır');
    await drag([360, 300], [440, 380]);
    await press('Numaralı adım');
    await drag([700, 100], [700, 100]);
    await press('Metin');
    await drag([450, 200], [700, 240]);
    await app.send('Input.insertText', { text: 'Şırıltı 漢字' });
    await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await press('Seç');
    await sleep(300);
    shot('draw-editor');
  });

  it('saves a picture in which the hidden part does not exist', async () => {
    await exportAs('PNG');
    await written('foto.png');
    const [size, hidden, edge, left, right] = await colours('foto.png', 'image/png', [[150, 120], [90, 90], [20, 20], [780, 480]]);
    assert.deepEqual(size, [800, 500]);
    assert.deepEqual([hidden, edge], [[0, 0, 0, 255], [0, 0, 0, 255]]);
    assert.deepEqual([left, right], [[255, 0, 0, 255], [0, 0, 255, 255]]);
  });

  it('gives the svg as one flat picture and the pdf as another', async () => {
    await exportAs('SVG');
    await written('foto.svg');
    const svg = readFileSync(join(PICK_DIR, 'foto.svg'), 'utf8');
    assert.ok(!svg.includes('Şırıltı') && !svg.includes('<rect') && svg.includes('<image'));
    await exportAs('PDF');
    await written('foto.pdf');
    assert.ok(readFileSync(join(PICK_DIR, 'foto.pdf')).subarray(0, 5).equals(Buffer.from('%PDF-')));
  });

  it('opens a saved project again, with everything still to be changed', async () => {
    await exportAs('Proje');
    await written('foto.kzdraw');
    await until('closed', () => app.evaluate(`!document.querySelector('[role=dialog]')`), { timeout: 5000 });
    await button('Kapat');
    await app.waitFor('input[type=file][aria-label="Görsel veya çizim projesi"]');
    const text = readFileSync(join(PICK_DIR, 'foto.kzdraw'), 'utf8');
    await choose('foto.kzdraw', '', `async () => new Blob([${JSON.stringify(text)}])`);
    await app.waitFor('[data-testid="shot-canvas"][data-page="800x500"]');
    const layers = await app.evaluate(`[...document.querySelectorAll('section[aria-label="Katmanlar"] li button:first-child')].map((b) => b.textContent)`);
    assert.deepEqual(layers, ['Şırıltı 漢字', 'Numaralı adım 1', 'Bulanıklaştır', 'Karart', 'Dikdörtgen']);
  });

  it('finds words in a pdf by reading it, comments on it and hides them for good', async () => {
    await app.click('//button[@role="tab" and normalize-space()="PDF"]');
    await app.waitFor('input[type=file][aria-label="PDF seçin veya sürükleyin"]');
    const pdf = pdfOf(['Odeme bilgileri', 'Gizli tutar 48250', 'Tesekkurler']);
    await choose('fatura.pdf', 'application/pdf', `async () => new Blob([Uint8Array.from(atob('${Buffer.from(pdf).toString('base64')}'), (c) => c.charCodeAt(0))])`, 'PDF seçin veya sürükleyin');
    await app.waitFor('input[aria-label="Belgede ara"]');
    await app.type('input[aria-label="Belgede ara"]', 'gizli tutar');
    await button('Bul');
    await until('the words', () => app.evaluate(`document.body.innerText.includes('1 yerde bulundu')`), { timeout: 20000 });
    await app.evaluate(`document.querySelector('img[alt="1. sayfa"]').scrollIntoView({ block: 'center' })`);
    shot('pdf-find');
    await button('Not');
    const [x, y] = await app.evaluate(`(() => { const b = document.querySelector('[data-testid=pdf-layer]').getBoundingClientRect(); return [b.left + b.width * 0.6, b.top + Math.min(b.height * 0.5, 160)]; })()`);
    await mouse('mousePressed', [x, y]);
    await mouse('mouseReleased', [x, y]);
    await app.waitFor('textarea[aria-label="Not"]');
    await app.send('Input.insertText', { text: 'Bakılacak ş' });
    await button('Kopyayı kaydet');
    await written('fatura işaretli.pdf');
    const read = () => readFileSync(join(PICK_DIR, 'fatura işaretli.pdf')).toString('latin1');
    assert.ok(read().includes('/Annot') && /feff0042/i.test(read()), 'the comment is an object of the file');
    rmSync(join(PICK_DIR, 'fatura işaretli.pdf'));
    await button('Hepsini karart');
    await button('Kopyayı kaydet');
    await written('fatura işaretli.pdf');
    await sleep(300);
    assert.ok(!read().includes('48250') && !read().includes('Gizli') && !read().includes('/Font'));
    await app.click('//button[@role="tab" and normalize-space()="Çizim"]');
  });

  it('refuses an svg that would act or fetch', async () => {
    await button('Kapat');
    await app.waitFor('input[type=file][aria-label="Görsel veya çizim projesi"]');
    await choose('kotu.svg', 'image/svg+xml', `async () => new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'])`);
    await until('the reason', () => app.evaluate(`document.body.innerText.includes('komut ya da dış kaynak')`), { timeout: 5000 });
    await choose('iyi.svg', 'image/svg+xml', `async () => new Blob(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200"><circle cx="50" cy="50" r="40"/></svg>'])`);
    await app.waitFor('[data-testid="shot-canvas"][data-page="300x200"]');
  });
});
