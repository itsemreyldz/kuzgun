// What a picture cannot prove: text contrast and names of the controls on the screen right now.
// Colours are resolved by the engine itself (a 1x1 canvas), so color-mix() and oklch() count too.
const AUDIT = `(() => {
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = (colour) => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const light = (c) => {
    const [r, g, b] = c.slice(0, 3).map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const faint = () => {
  const low = new Map();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const text = walk.currentNode.data.trim();
    const el = walk.currentNode.parentElement;
    if (!text || !el || el.closest('script,style,[aria-hidden=true],:disabled,[aria-disabled=true]')) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || box.bottom < 0 || box.top > innerHeight) continue;
    const middle = document.elementFromPoint(Math.min(innerWidth - 1, box.x + box.width / 2), Math.min(innerHeight - 1, box.y + box.height / 2));
    if (!middle || !(el.contains(middle) || middle.contains(el))) continue;
    const layers = [];
    let picture = false, faded = false;
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage !== 'none') picture = true;
      if (Number(s.opacity) < 1) faded = true;
      const bg = rgba(s.backgroundColor);
      if (bg[3] > 0) layers.push(bg);
      if (bg[3] === 1) break;
    }
    if (picture || faded) continue;
    let ground = [...rgba(getComputedStyle(document.documentElement).getPropertyValue('--kz-bg')).slice(0, 3), 1];
    for (const layer of layers.reverse()) ground = over(layer, ground);
    const style = getComputedStyle(el);
    const ink = over(rgba(style.color), ground);
    const [a, b] = [light(ink), light(ground)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const size = parseFloat(style.fontSize);
    const need = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio < need - 0.005) low.set(text.slice(0, 40), Number(ratio.toFixed(2)));
  }
  return low;
  };
  const low = faint();
  // The same words with the pointer over them: every :hover rule is made to hold for a moment (a class nobody has weighs the same), then put back.
  const turned = [];
  const turn = (rules) => { for (const rule of rules) {
    if (rule.selectorText?.includes(':hover')) { turned.push([rule, rule.selectorText]); rule.selectorText = rule.selectorText.replaceAll(':hover', ':not(.kz-nobody)'); }
    if (rule.cssRules) turn(rule.cssRules);
  } };
  const still = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '*,*::before,*::after{transition:none!important}' }));
  let under;
  try { for (const sheet of document.styleSheets) turn(sheet.cssRules); under = faint(); }
  finally { for (const [rule, text] of turned) rule.selectorText = text; document.body.offsetWidth; still.remove(); }
  if (!turned.length) throw new Error('no :hover rule was found');
  for (const text of low.keys()) under.delete(text);
  const nameless = [...document.querySelectorAll('button,a[href],input,select,textarea,[role=button],[role=switch],[role=tab],[role=option]')]
    .filter((e) => e.getClientRects().length && !e.closest('[aria-hidden=true]'))
    .filter((e) => !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.title || e.textContent.trim() || e.labels?.length || e.placeholder))
    .map((e) => e.outerHTML.slice(0, 90));
  // WCAG 2.2, 2.5.8: 24 by 24 pixels, or that much room around a smaller one. Links inside a sentence are exempt.
  const targets = [...document.querySelectorAll('button,a[href],input:not([type=hidden]),select,[role=button],[role=switch],[role=tab],[role=option],[role^=menuitem]')]
    .filter((e) => e.getClientRects().length && !e.closest('[aria-hidden=true]') && !e.closest('p') && getComputedStyle(e).visibility !== 'hidden')
    .map((e) => [e, (e.closest('label') ?? e).getBoundingClientRect()]);
  const near = (a, b) => { const [x, y] = [a.x + a.width / 2, a.y + a.height / 2]; return Math.hypot(Math.max(b.x - x, 0, x - b.right), Math.max(b.y - y, 0, y - b.bottom)) < 12; };
  const small = targets
    .filter(([, box]) => box.width > 1 && box.height > 1 && (box.width < 23.5 || box.height < 23.5))
    .filter(([e, box]) => targets.some(([o, other]) => o !== e && !o.contains(e) && !e.contains(o) && near(box, other)))
    .map(([e, box]) => (e.getAttribute('aria-label') || e.textContent.trim() || e.tagName).slice(0, 40) + ' ' + Math.round(box.width) + 'x' + Math.round(box.height));
  // One name for the page, and no jump that hides where one is.
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  const twice = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  const lost = [...document.querySelectorAll('[aria-labelledby],[aria-describedby],[aria-controls]')]
    .flatMap((e) => ['aria-labelledby', 'aria-describedby'].flatMap((a) => (e.getAttribute(a) ?? '').split(/\\s+/).filter((id) => id && !document.getElementById(id)).map((id) => a + '=' + id)));
  return { low: [...low], under: [...under], nameless, small, twice, lost };
})()`;

/** Collect the findings of one screen; `report()` prints what is left at the end and returns the count. */
export function lookAudit() {
  const found = new Map();
  return {
    async check(app, screen) {
      const { low, under, nameless, small, twice, lost } = await app.evaluate(AUDIT);
      for (const what of small) found.set(`small target ${what}`, screen);
      for (const id of twice) found.set(`id used twice ${id}`, screen);
      for (const what of lost) found.set(`points nowhere ${what}`, screen);
      for (const [text, ratio] of low) found.set(`contrast ${ratio} "${text}"`, screen);
      for (const [text, ratio] of under) found.set(`contrast under the pointer ${ratio} "${text}"`, screen);
      for (const html of nameless) found.set(`no name ${html}`, screen);
    },
    report() {
      for (const [what, screen] of found) console.log(`${screen}: ${what}`);
      console.log('look audit findings', found.size);
      return found.size;
    },
  };
}
