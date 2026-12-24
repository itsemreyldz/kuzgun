// How well text reads on what is really behind it: glass, a wallpaper, a scene. The words are made invisible, the engine's own
// finished picture of the window is taken, and each word's colour is held against the pixels it was standing on.
import { sleep } from '../test/helpers.mjs';

const READ = `(() => {
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const seen = [];
  const add = (el, box, text, style) => {
    if (box.width < 4 || box.height < 4 || box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) return;
    const middle = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    if (!middle || !(el.contains(middle) || middle.contains(el))) return;
    const colour = rgba(style.color);
    for (let e = el; e; e = e.parentElement) colour[3] *= Number(getComputedStyle(e).opacity);
    // Left out on purpose, as the hint in an address bar that shows the site instead.
    if (colour[3] < 0.05) return;
    seen.push({ text: text.slice(0, 40), box: [box.x, box.y, box.width, box.height], colour, large: parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700) });
  };
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    const text = walk.currentNode.data.trim();
    if (!text || !el || el.closest('script,style,[aria-hidden=true],:disabled,[aria-disabled=true],.sr-only')) continue;
    const range = document.createRange();
    range.selectNodeContents(walk.currentNode);
    add(el, range.getBoundingClientRect(), text, getComputedStyle(el));
  }
  for (const el of document.querySelectorAll('input[placeholder]')) if (!el.value) add(el, el.getBoundingClientRect(), el.placeholder, getComputedStyle(el, '::placeholder'));
  return seen;
})()`;

const HOLD = (png, seen) => `(async () => {
  const bytes = Uint8Array.from(atob(${JSON.stringify(png)}), (c) => c.charCodeAt(0));
  const picture = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const g = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height }).getContext('2d', { willReadFrequently: true });
  g.drawImage(picture, 0, 0);
  const k = picture.width / innerWidth;
  const light = (c) => { const [r, g, b] = c.map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  return ${JSON.stringify(seen)}.map((t) => {
    const [x, y, w, h] = t.box.map((v) => Math.round(v * k));
    const d = g.getImageData(x, y, Math.max(1, w), Math.max(1, h)).data;
    const all = [];
    for (let i = 0; i < d.length; i += 4 * 3) {
      const under = [d[i], d[i + 1], d[i + 2]];
      const a = light(under), b = light(t.colour.slice(0, 3).map((c, n) => c * t.colour[3] + under[n] * (1 - t.colour[3])));
      all.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
    }
    all.sort((a, b) => a - b);
    // The worst of what the word stands on; the last hundredth is the edge of something else.
    return { text: t.text, need: t.large ? 3 : 4.5, ratio: Math.round(all[Math.floor(all.length * 0.01)] * 100) / 100 };
  });
})()`;

/** Every word on the screen with the lowest contrast it has there, the weakest first. */
export async function compositeContrast(app) {
  const seen = await app.evaluate(READ);
  await app.evaluate(`document.head.appendChild(Object.assign(document.createElement('style'), { id: 'no-words', textContent: '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;caret-color:transparent!important;text-shadow:none!important;transition:none!important}::placeholder{color:transparent!important}' })) && 0`);
  await sleep(250);
  try {
    const { result: { data } } = await app.send('Page.captureScreenshot', { format: 'png' });
    return (await app.evaluate(HOLD(data, seen))).sort((a, b) => a.ratio / a.need - b.ratio / b.need);
  } finally {
    await app.evaluate(`document.getElementById('no-words').remove()`);
  }
}
