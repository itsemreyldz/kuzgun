// The type and colours a page actually uses, most frequent first. Reads only.
(() => {
  const fonts = new Map();
  const colors = new Map();
  const count = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
  const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([key, uses]) => ({ key, uses }));
  const elements = document.body ? [document.body, ...document.body.querySelectorAll('*')].slice(0, 3000) : [];
  for (const el of elements) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const background = style.backgroundColor;
    if (background && background !== 'transparent' && !/,\s*0\)$/.test(background)) count(colors, background);
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const family = style.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    count(fonts, `${family} · ${style.fontSize} · ${style.fontWeight}`);
    count(colors, style.color);
  }
  return { width: innerWidth, fonts: top(fonts), colors: top(colors) };
})()
