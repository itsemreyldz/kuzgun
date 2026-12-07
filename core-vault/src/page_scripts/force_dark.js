(function kuzgunDark(cfg) {
  'use strict';
  // The darkening itself is the engine's auto dark mode, switched on by the shell: it recolours
  // text and surfaces and leaves pictures and video alone. This only sets the page's own shade
  // to #09090B. Frames are left to the engine: a background would hide transparent ones.
  if (window.top !== window) return 'off';
  const ID = '__kuzgunDark';
  const existing = window[ID];
  const remove = () => {
    existing?.node?.remove();
    window[ID]?.node?.remove();
    window[ID] = null;
  };
  if (!cfg.on) {
    remove();
    return 'off';
  }
  if (window[ID]) return 'on';

  // A page that is dark already would turn light: leave it alone.
  const isDark = () => {
    for (const el of [document.body, document.documentElement]) {
      if (!el) continue;
      const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
      if (!m || (m.length === 4 && Number(m[3]) === 0)) continue;
      return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2] < 80;
    }
    return false;
  };
  if (document.readyState !== 'loading' && isDark()) return 'dark';

  const node = document.createElement('style');
  node.id = 'kuzgun-dark';
  // No `color-scheme` here: declaring the page dark would make the engine leave it alone.
  node.textContent = 'html, body { background-color: #09090B !important; }';
  const attach = () => (document.head || document.documentElement).appendChild(node);
  window[ID] = { node };
  if (document.documentElement) attach();
  if (document.readyState === 'loading') {
    // Applied before the page painted (a kept setting): attach and re-check once it exists.
    document.addEventListener('DOMContentLoaded', () => {
      node.remove();
      if (isDark()) window[ID] = null;
      else attach();
    }, { once: true });
  }
  return 'on';
})
