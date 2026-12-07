(function kuzgunSearch(cfg) {
  'use strict';
  // Dresses a Google web-results page as KUZGUN Search, on this device: ads and tracking
  // redirects are removed from the page the user already received. Nothing is sent anywhere.
  if (window.top !== window) return;
  const host = location.hostname;
  const isSearch = /(^|\.)google\.(com?\.)?[a-z]{2,3}$/.test(host) || (cfg.search_hosts || []).includes(host);
  const params = new URLSearchParams(location.search);
  // Only the web results: images, maps, consent and "unusual traffic" pages stay untouched.
  if (!isSearch || location.pathname !== '/search' || params.has('tbm') || !['14', null].includes(params.get('udm'))) return;
  if ((cfg.skip || []).some((s) => host === s || host.endsWith('.' + s))) return;

  const accent = /^#[0-9a-f]{6}$/i.test(cfg.accent || '') ? cfg.accent : '#10B981';
  const ADS = '#tads, #tadsb, #bottomads, #taw [data-text-ad], [data-text-ad], .uEierd, .commercial-unit-desktop-top, .cu-container, #tvcap';
  const css = `
    :root { --kz-bg:#09090B; --kz-surface:#0D0E12; --kz-line:rgba(255,255,255,.08); --kz-ink:#E4E4E7; --kz-dim:#A1A1AA; --kz-accent:${accent}; color-scheme: dark; }
    html, body { background: var(--kz-bg) !important; color: var(--kz-ink) !important; }
    body { padding-top: 76px !important; }
    ${ADS} { display: none !important; }
    #searchform, .sfbg, #appbar, #hdtb, #top_nav, #before-appbar, header[role="banner"], #footcnt, #sfooter, #fbar, #botstuff .fbar { display: none !important; }
    #rcnt, #rcnt *, #foot, #foot * { background-color: transparent !important; color: var(--kz-ink) !important; border-color: var(--kz-line) !important; box-shadow: none !important; }
    #rso > div:has(a h3) { background: var(--kz-surface) !important; border: 1px solid var(--kz-line) !important; border-radius: 8px; padding: 12px 16px; margin-bottom: 10px !important; }
    #rcnt cite, #rcnt cite *, #rcnt .VwiC3b, #rcnt .VwiC3b * { color: var(--kz-dim) !important; }
    #rcnt a h3, #rcnt a h3 *, #foot a { color: var(--kz-accent) !important; }
  `;
  let sheet = null;
  let style = null;
  try {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  } catch (_) {
    sheet = null;
    style = document.createElement('style');
    style.textContent = css;
    (document.head || document.documentElement)?.appendChild(style);
  }

  const TRACKING = /^(utm_[a-z]+|gclid|gclsrc|dclid|fbclid|msclkid|yclid|srsltid|mc_cid|mc_eid|igshid)$/i;
  /** The real destination of a result link, without redirectors and tracking parameters. */
  const cleanUrl = (raw) => {
    let url;
    try {
      url = new URL(raw, location.href);
    } catch (_) {
      return null;
    }
    if (url.pathname === '/url' && url.host === location.host) {
      const target = url.searchParams.get('q') || url.searchParams.get('url');
      if (!target || !/^https?:/i.test(target)) return null;
      url = new URL(target);
    }
    if (!/^https?:$/.test(url.protocol)) return null;
    for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
    return url.toString();
  };

  const AD_LINK = /\/aclk\?|googleadservices\.com|\/pagead\//;
  const clean = (anchor) => {
    for (const attr of ['ping', 'data-jsarwt', 'onmousedown', 'data-usg', 'data-ved']) anchor.removeAttribute(attr);
    const raw = anchor.getAttribute('href') || '';
    if (!raw || raw.startsWith('#')) return;
    const next = cleanUrl(raw);
    if (next && next !== anchor.href) anchor.setAttribute('href', next);
  };
  // Google's own search box sits in its own block above the results and would leave a gap.
  const hidden = new Set();
  const hideSearchBox = () => {
    for (const block of document.body.children) {
      if (hidden.has(block) || block.id === 'rcnt' || block.querySelector('#rso')) continue;
      if (!block.querySelector('form[action="/search"]')) continue;
      hidden.add(block);
      block.style.display = 'none';
    }
  };
  let original = false;
  const sweep = () => {
    if (!original) hideSearchBox();
    for (const a of document.querySelectorAll('a[href]')) {
      const raw = a.getAttribute('href') || '';
      if (AD_LINK.test(raw)) {
        (a.closest('#rso > div, [data-text-ad], .uEierd') || a).remove();
        continue;
      }
      clean(a);
    }
    for (const ad of document.querySelectorAll(ADS)) ad.remove();
  };
  // Click-time tracking rewrites the address; run first and keep it from running.
  for (const type of ['mousedown', 'auxclick', 'click', 'contextmenu']) {
    window.addEventListener(type, (e) => {
      const a = e.target instanceof Element && e.target.closest('a[href]');
      if (!a) return;
      clean(a);
      if (type === 'mousedown') e.stopImmediatePropagation();
    }, true);
  }

  const el = (tag, text, css) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (css) node.setAttribute('style', css);
    return node;
  };
  let header = null;
  const buildHeader = () => {
    header = el('div', '', 'position:fixed;inset:0 0 auto 0;z-index:2147483647;');
    header.id = 'kuzgun-search';
    const root = header.attachShadow({ mode: 'open' });
    const bar = el('div', '', `display:flex;align-items:center;gap:14px;height:60px;padding:0 20px;background:#0D0E12;border-bottom:1px solid rgba(255,255,255,.08);font:13px 'Segoe UI',system-ui,sans-serif;color:#E4E4E7`);
    bar.appendChild(el('strong', 'KUZGUN ARAMA', 'letter-spacing:.18em;font-size:11px;white-space:nowrap'));
    const form = el('form', '', 'flex:1;max-width:560px;margin:0');
    form.action = '/search';
    form.method = 'get';
    const input = el('input', '', `width:100%;box-sizing:border-box;height:34px;border-radius:6px;border:1px solid rgba(255,255,255,.14);background:#09090B;color:#E4E4E7;padding:0 12px;font:inherit;outline-color:${accent}`);
    input.name = 'q';
    input.value = params.get('q') || '';
    input.setAttribute('aria-label', 'KUZGUN Arama');
    const web = el('input');
    web.type = 'hidden';
    web.name = 'udm';
    web.value = '14';
    form.append(input, web);
    const notes = el('div', '', 'margin-left:auto;text-align:right;line-height:1.35;font-size:11px;color:#A1A1AA');
    notes.appendChild(el('div', 'Sonuçlar cihazınızda yerel olarak işlenir'));
    notes.appendChild(el('div', 'Kaynak: Google • reklam ve izleyici bağlantıları kaldırılır'));
    const restore = el('button', 'Özgün görünüm', 'height:28px;border-radius:6px;border:1px solid rgba(255,255,255,.14);background:transparent;color:#E4E4E7;padding:0 10px;cursor:pointer;font:inherit;white-space:nowrap');
    restore.type = 'button';
    restore.addEventListener('click', () => {
      original = true;
      for (const block of hidden) block.style.display = '';
      if (sheet) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
      style?.remove();
      header.remove();
    });
    bar.append(form, notes, restore);
    root.appendChild(bar);
    document.body.appendChild(header);
  };

  const start = () => {
    buildHeader();
    sweep();
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => {
        queued = false;
        sweep();
      }, 100);
    }).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})
