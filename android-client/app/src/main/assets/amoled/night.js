// KUZGUN AMOLED night. The engine is asked for each page's dark style (prefers-color-scheme); this only
// finishes what it did: a page whose background is already dark (near-black grey) gets pure black, which
// lets an AMOLED screen switch those pixels off. A light page is left exactly as it is: colours are never
// inverted or filtered, so nothing becomes unreadable.

function parse(color) {
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(color || '');
  return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
}

/** Whether a computed `background-color` is a dark, visible colour. */
function isDark(color) {
  const c = parse(color);
  if (!c || c.a < 0.5) return false;
  return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255 < 0.2;
}

function apply() {
  const body = document.body && getComputedStyle(document.body).backgroundColor;
  const page = isDark(body) ? body : getComputedStyle(document.documentElement).backgroundColor;
  const shown = parse(body)?.a >= 0.5 ? body : page;
  if (!isDark(shown) || shown === 'rgb(0, 0, 0)') return;
  const style = document.createElement('style');
  style.textContent = 'html, body { background-color: #000 !important; }';
  (document.head || document.documentElement).appendChild(style);
}

if (typeof module !== 'undefined') module.exports = { isDark };
else apply();
