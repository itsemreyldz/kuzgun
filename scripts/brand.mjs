// Makes every icon and installer picture from the approved Telek 09 files in brand/telek-09, which are never changed: node scripts/brand.mjs
// The results are committed; run again only when a source changes. Uses an installed Chromium browser, offline.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BRAND = join(ROOT, 'brand/telek-09');
const ICONS = join(ROOT, 'desktop-client/src-tauri/icons');
/** Sizes with an approved drawing of their own; above them, and as 1024, the main one. */
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256, 512];

// ── pixels ──────────────────────────────────────────────────────────────

const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc = (bytes) => (bytes.reduce((c, b) => crcTable[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

/** An 8-bit RGB or RGBA PNG as RGBA rows. */
export function decode(png) {
  const [w, h, kind] = [png.readUInt32BE(16), png.readUInt32BE(20), png[25]];
  const n = { 2: 3, 6: 4 }[kind];
  if (png[24] !== 8 || !n) throw new Error('unexpected PNG');
  const parts = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  const raw = inflateSync(Buffer.concat(parts));
  const line = w * n;
  const rows = Buffer.alloc(line * h);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (line + 1)];
    for (let x = 0; x < line; x++) {
      const at = y * line + x;
      const a = x >= n ? rows[at - n] : 0;
      const b = y ? rows[at - line] : 0;
      const c = x >= n && y ? rows[at - line - n] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const guess = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      rows[at] = raw[y * (line + 1) + 1 + x] + guess;
    }
  }
  if (n === 4) return { w, h, data: rows };
  const data = Buffer.alloc(w * h * 4, 255);
  for (let i = 0; i < w * h; i++) rows.copy(data, i * 4, i * 3, i * 3 + 3);
  return { w, h, data };
}

export function encode({ w, h, data }) {
  const chunk = (type, body) => {
    const named = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length, 0);
    named.copy(out, 4);
    out.writeUInt32BE(crc(named), body.length + 8);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) data.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const cut = (image, x, y, w, h) => {
  const data = Buffer.alloc(w * h * 4);
  for (let row = 0; row < h; row++) image.data.copy(data, row * w * 4, ((y + row) * image.w + x) * 4, ((y + row) * image.w + x + w) * 4);
  return { w, h, data };
};

/** 24-bit BMP: neither Windows installer reads transparency. */
function bmp({ w, h, data }) {
  const line = (w * 3 + 3) & ~3;
  const out = Buffer.alloc(54 + line * h);
  out.write('BM');
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(w, 18);
  out.writeInt32LE(h, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(line * h, 34);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) out[54 + (h - 1 - y) * line + x * 3 + c] = data[(y * w + x) * 4 + 2 - c];
  return out;
}

/** Layers below 256 px are plain bitmaps: older readers only take PNG for the largest. */
function ico(images) {
  const layers = images.map((image) => {
    if (image.w >= 256) return encode(image);
    const { w, h, data } = image;
    const mask = ((w + 31) >> 5) * 4 * h;
    const out = Buffer.alloc(40 + w * h * 4 + mask);
    out.writeUInt32LE(40, 0);
    out.writeInt32LE(w, 4);
    out.writeInt32LE(h * 2, 8);
    out.writeUInt16LE(1, 12);
    out.writeUInt16LE(32, 14);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) out[40 + ((h - 1 - y) * w + x) * 4 + c] = data[(y * w + x) * 4 + [2, 1, 0, 3][c]];
    return out;
  });
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let at = head.length;
  images.forEach(({ w, h }, i) => {
    head.set([w & 255, h & 255, 0, 0, 1, 0, 32, 0], 6 + i * 16);
    head.writeUInt32LE(layers[i].length, 14 + i * 16);
    head.writeUInt32LE(at, 18 + i * 16);
    at += layers[i].length;
  });
  return Buffer.concat([head, ...layers]);
}

/** The pictures of an icon file whose layers are all PNG. */
export function layers(file) {
  return Array.from({ length: file.readUInt16LE(4) }, (_, i) => {
    const [size, at] = [file.readUInt32LE(14 + i * 16), file.readUInt32LE(18 + i * 16)];
    return decode(file.subarray(at, at + size));
  });
}

function icns(of) {
  const parts = [['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]].map(([type, size]) => {
    const png = encode(of(size));
    const head = Buffer.alloc(8);
    head.write(type);
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const head = Buffer.alloc(8);
  head.write('icns');
  head.writeUInt32BE(parts.reduce((n, p) => n + p.length, 8), 4);
  return Buffer.concat([head, ...parts]);
}

// ── drawing ─────────────────────────────────────────────────────────────

const BROWSERS = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'];

/** One local page, drawn once; the browser gets a throwaway profile and is closed again. With `clips` every one of these places
 * comes back as a small WebP file instead of the whole page as pixels. */
export async function draw(html, w, h, clips) {
  const browser = process.env.KUZGUN_BROWSER ?? BROWSERS.find(existsSync);
  if (!browser) throw new Error('no Chromium browser found; name one in KUZGUN_BROWSER');
  const dir = mkdtempSync(join(tmpdir(), 'kz-brand-'));
  writeFileSync(join(dir, 'page.html'), html);
  const child = spawn(browser, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--disable-background-networking', '--disable-component-update', '--force-color-profile=srgb', `--user-data-dir=${join(dir, 'profile')}`, 'about:blank'], { stdio: 'ignore' });
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  try {
    const port = join(dir, 'profile', 'DevToolsActivePort');
    for (let i = 0; !existsSync(port); i++) {
      if (i > 200) throw new Error('the browser did not start');
      await pause(100);
    }
    await pause(200);
    const [number, path] = readFileSync(port, 'utf8').split('\n');
    const socket = new WebSocket(`ws://127.0.0.1:${number}${path}`);
    await new Promise((done, failed) => ((socket.onopen = done), (socket.onerror = failed)));
    const waiting = new Map();
    let id = 0;
    socket.onmessage = ({ data }) => {
      const answer = JSON.parse(data);
      waiting.get(answer.id)?.(answer.result);
    };
    const send = (method, params = {}, sessionId) => new Promise((done) => (waiting.set(++id, done), socket.send(JSON.stringify({ id, method, params, sessionId }))));
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }, sessionId);
    await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }, sessionId);
    await send('Page.navigate', { url: pathToFileURL(join(dir, 'page.html')).href }, sessionId);
    await pause(1500);
    if (clips) {
      const files = [];
      for (const clip of clips) files.push(Buffer.from((await send('Page.captureScreenshot', { format: 'webp', quality: 84, clip: { ...clip, scale: 1 } }, sessionId)).data, 'base64'));
      await Promise.race([send('Browser.close'), pause(1000)]);
      return files;
    }
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    await Promise.race([send('Browser.close'), pause(1000)]);
    return decode(Buffer.from(data, 'base64'));
  } finally {
    await pause(500);
    child.kill();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const source = (name) => readFileSync(join(BRAND, name), 'utf8');
const inline = (svg, w, h = w) => svg.replace(/width="[\d.]+" height="[\d.]+"/, `width="${w}" height="${h}"`);
/** The approved icon for a size: its own drawing, or the next one up. */
export const iconFor = (size) => source(SIZES.includes(size) || size < 512 ? `Obsidyen-${SIZES.find((s) => s >= size)}.svg` : 'Obsidyen.svg');

async function main() {
  const written = [];
  const put = (path, bytes) => (mkdirSync(dirname(path), { recursive: true }), writeFileSync(path, bytes), written.push(path));

  // Every size anything asks for, drawn straight from the vector: nothing is scaled down from a larger picture.
  const named = [
    ...readdirSync(ICONS).filter((f) => f.endsWith('.png')).map((f) => join(ICONS, f)),
    // Made by `tauri ios init`, and only there once it ran.
    ...(existsSync(join(ICONS, 'ios')) ? readdirSync(join(ICONS, 'ios')).map((f) => join(ICONS, 'ios', f)) : []),
  ].map((path) => ({ path, size: decode(readFileSync(path)).w }));
  const sizes = [...new Set([...SIZES, 1024, ...named.map((n) => n.size)])].sort((a, b) => b - a);
  let y = 0;
  const places = sizes.map((size) => ({ size, y: (y += size + 2) - size - 2 }));
  const tiles = (x, pick) => places.map(({ size, y: top }) => `<div style="position:absolute;left:${x}px;top:${top}px;line-height:0">${inline(pick(size), size)}</div>`).join('');
  const flat = (svg) => svg.replace(/ rx="[\d.]+"/, '');
  const sheet = await draw(`<body style="margin:0">${tiles(0, iconFor)}${tiles(1030, (s) => flat(iconFor(s)))}`, 2060, y);
  const at = (size, x = 0) => cut(sheet, x, places.find((p) => p.size === size).y, size, size);

  // iOS rounds the corners itself and refuses transparency.
  for (const { path, size } of named) put(path, encode(at(size, path.includes('ios') ? 1030 : 0)));
  put(join(ICONS, 'icon.ico'), ico(layers(readFileSync(join(BRAND, 'Obsidyen.ico')))));
  put(join(ICONS, 'icon.icns'), icns((s) => at(s)));
  for (const path of ['shared-ui/public/kuzgun-icon.svg', 'website/assets/kuzgun-icon.svg', 'assets/kuzgun-icon.svg']) put(join(ROOT, path), source('Obsidyen.svg'));

  // Installer pictures: the Lykia coast with the mark; Windows draws its own text beside them.
  const coast = pathToFileURL(join(ROOT, 'shared-ui/src/assets/wallpapers/lykia-day.svg')).href;
  const mark = (size) => inline(source('Gece.svg'), size);
  const word = (height) => inline(source('Gece-Yazi.svg'), (height * 632) / 112, height);
  const box = (top, w, h, inner, style = '') => `<div style="position:absolute;left:0;top:${top}px;width:${w}px;height:${h}px;overflow:hidden;${style}">${inner}</div>`;
  const side = (h) =>
    `<div style="position:absolute;inset:0;background:url('${coast}') 78% 100%/auto 128%"></div>
     <div style="position:absolute;left:0;right:0;top:34px;text-align:center;line-height:0">${mark(58)}</div>
     <div style="position:absolute;left:0;right:0;top:105px;text-align:center;line-height:0">${word(17)}</div>
     <div style="position:absolute;left:0;right:0;top:127px;text-align:center;font:400 13px 'Segoe UI';color:#121625">Lykia</div>`;
  const strip = `<div style="position:absolute;inset:0;background:url('${coast}') 60% 62%/auto 420%"></div>`;
  // The NSIS pages are 191x361 and 175x66 at 100 % with the font the setup uses; twice that stays sharp up to 200 %.
  const twice = (w, from, inner) => `<div style="position:absolute;inset:0;zoom:${w / from}">${inner}</div>`;
  const art = [
    ['header.bmp', 350, 132, twice(350, 150, `${strip}<div style="position:absolute;left:12px;top:10px;line-height:0">${mark(36)}</div><div style="position:absolute;left:57px;top:21px;line-height:0">${word(14)}</div>`)],
    ['sidebar.bmp', 382, 722, twice(382, 164, side(310))],
    ['banner.bmp', 493, 58, `<div style="position:absolute;right:0;top:0;width:82px;height:58px;overflow:hidden">${strip}<div style="position:absolute;left:21px;top:9px;line-height:0">${mark(40)}</div></div>`],
    ['dialog.bmp', 493, 312, `<div style="position:absolute;left:0;top:0;width:164px;height:312px;overflow:hidden">${side(312)}</div>`],
  ];
  let top = 0;
  const pages = art.map(([file, w, h, inner]) => ({ file, w, h, top: (top += h + 4) - h - 4, inner }));
  const drawn = await draw(`<body style="margin:0;background:#fff">${pages.map((p) => box(p.top, p.w, p.h, p.inner, 'background:#fff')).join('')}`, 500, top);
  for (const p of pages) put(join(ROOT, 'desktop-client/src-tauri/installer', p.file), bmp(cut(drawn, 0, p.top, p.w, p.h)));
  console.log(`${written.length} files`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
