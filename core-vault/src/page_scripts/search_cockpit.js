(function kuzgunSearch(cfg) {
  'use strict';
  // Dresses Google's result pages (all of their tabs) as KUZGUN Search, on this device: ads and tracking
  // redirects are removed from the page the user already received. Nothing is sent anywhere.
  if (window.top !== window) return;
  const host = location.hostname;
  const isSearch = /(^|\.)google\.(com?\.)?[a-z]{2,3}$/.test(host) || (cfg.search_hosts || []).includes(host);
  const params = new URLSearchParams(location.search);
  // Result pages only: maps, consent and "unusual traffic" pages stay untouched.
  if (!isSearch || location.pathname !== '/search') return;
  if ((cfg.skip || []).some((s) => host === s || host.endsWith('.' + s))) return;

  const accent = /^#[0-9a-f]{6}$/i.test(cfg.accent || '') ? cfg.accent : '#10B981';
  const ADS = '#tads, #tadsb, #bottomads, #taw [data-text-ad], [data-text-ad], .uEierd, .commercial-unit-desktop-top, .cu-container, #tvcap, .pla-unit, .pla-unit-container';
  const css = `
    :root { --kz-bg:#09090B; --kz-surface:#0D0E12; --kz-line:rgba(255,255,255,.08); --kz-ink:#E4E4E7; --kz-dim:#A1A1AA; --kz-accent:${accent}; color-scheme: dark; }
    html, body { background: var(--kz-bg) !important; color: var(--kz-ink) !important; }
    body { padding-top: 108px !important; }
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
  // Google's own controls (image previews, filters, paging) keep their attributes.
  const offsite = (anchor) => {
    try {
      const url = new URL(anchor.getAttribute('href') || '', location.href);
      return /^https?:$/.test(url.protocol) && (url.host !== location.host || url.pathname === '/url');
    } catch (_) {
      return false;
    }
  };
  const clean = (anchor) => {
    if (!offsite(anchor)) return;
    for (const attr of ['ping', 'data-jsarwt', 'onmousedown', 'data-usg', 'data-ved']) anchor.removeAttribute(attr);
    const next = cleanUrl(anchor.getAttribute('href'));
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
  const sweep = () => {
    hideSearchBox();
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
      if (!a || !offsite(a)) return;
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
  // The KUZGUN Search emblem and name. Built node by node: Google forbids markup from strings.
  const logo = () => {
    const shape = (parent, name, attrs) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', name);
      for (const key of Object.keys(attrs)) node.setAttribute(key, attrs[key]);
      parent.appendChild(node);
      return node;
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 140 48');
    svg.setAttribute('width', '88');
    svg.setAttribute('height', '30');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'KUZGUN ARAMA');
    svg.setAttribute('style', 'flex:none');
    shape(svg, 'path', { d: 'M42 24A18 18 0 1 1 24 6A18 18 0 0 1 42 24ZM37 37L45 45', fill: 'none', stroke: accent, 'stroke-width': '3', 'stroke-linecap': 'square' });
    const bird = shape(svg, 'g', { transform: 'translate(10.5 10) scale(0.54)' });
    shape(bird, 'path', { d: 'M0.25 44C2.25 26 8.25 13 18.25 7C22.25 4.75 26.25 4.25 29.75 5.25C31.75 5.75 33 6.5 34 7.5C39.75 8.75 44.75 12.5 47.75 20.5C41.75 19.25 36.25 20 29.75 22.5L43.25 24.75C39.25 28.25 35.25 29.5 30.75 29L31.25 37L24.25 33.75C22.25 39.25 18.25 42.75 12.75 44Z', fill: '#E4E4E7', 'fill-rule': 'evenodd' });
    const letters = {
      K: 'M1 0V14M9.4 0L2 7.6M4.3 5.3L10 14',
      U: 'M1 0V8.5C1 11.5 2.6 13 5 13C7.4 13 9 11.5 9 8.5V0',
      Z: 'M0.5 1H9L1 13H9.5',
      G: 'M9.3 3.6C8.5 1.9 7 1 5.2 1C2.6 1 1 3.3 1 7C1 10.7 2.6 13 5.2 13C7.7 13 9.3 11.3 9.3 8.6V7.6H5.6',
      N: 'M1 14V1.2L9 12.8V0',
    };
    const word = shape(svg, 'g', { transform: 'translate(58 17)', fill: 'none', stroke: '#E4E4E7', 'stroke-width': '2' });
    [...'KUZGUN'].forEach((c, i) => shape(word, 'path', { d: letters[c], transform: 'translate(' + i * 13 + ' 0)' }));
    return svg;
  };
  let header = null;
  const buildHeader = () => {
    header = el('div', '', 'position:fixed;inset:0 0 auto 0;z-index:2147483647;');
    header.id = 'kuzgun-search';
    const root = header.attachShadow({ mode: 'open' });
    const bar = el('div', '', `display:flex;align-items:center;gap:14px;height:60px;padding:0 20px;background:#0D0E12;border-bottom:1px solid rgba(255,255,255,.08);font:13px 'Segoe UI',system-ui,sans-serif;color:#E4E4E7`);
    bar.appendChild(logo());
    const form = el('form', '', 'flex:1;max-width:560px;margin:0');
    form.action = '/search';
    form.method = 'get';
    const input = el('input', '', `width:100%;box-sizing:border-box;height:34px;border-radius:6px;border:1px solid rgba(255,255,255,.14);background:#09090B;color:#E4E4E7;padding:0 12px;font:inherit;outline-color:${accent}`);
    input.name = 'q';
    input.value = params.get('q') || '';
    input.setAttribute('aria-label', 'KUZGUN Arama');
    // A new search stays on the tab the user is on.
    const kind = el('input');
    kind.type = 'hidden';
    kind.name = params.has('tbm') ? 'tbm' : 'udm';
    kind.value = params.get('tbm') || params.get('udm') || '14';
    form.append(input, kind);
    const notes = el('div', '', 'margin-left:auto;text-align:right;line-height:1.35;font-size:11px;color:#A1A1AA');
    notes.appendChild(el('div', 'Sonuçlar cihazınızda yerel olarak işlenir'));
    notes.appendChild(el('div', 'Kaynak: Google • reklam ve izleyici bağlantıları kaldırılır'));
    bar.append(form, notes);
    const tabs = el('nav', '', `display:flex;gap:4px;height:32px;padding:0 16px;align-items:center;background:#0D0E12;border-bottom:1px solid rgba(255,255,255,.08);font:12px 'Segoe UI',system-ui,sans-serif`);
    tabs.setAttribute('aria-label', 'Sonuç türü');
    const current = params.get('tbm') ? `tbm=${params.get('tbm')}` : `udm=${params.get('udm') || '14'}`;
    for (const [label, query] of [['Tümü', 'udm=14'], ['Görseller', 'udm=2'], ['Videolar', 'udm=7'], ['Haberler', 'tbm=nws'], ['Shorts', 'udm=39'], ['Alışveriş', 'udm=28']]) {
      const on = query === current;
      const link = el('a', label, `padding:3px 10px;border-radius:6px;text-decoration:none;color:${on ? accent : '#A1A1AA'};background:${on ? 'rgba(255,255,255,.07)' : 'transparent'}`);
      link.href = `/search?q=${encodeURIComponent(params.get('q') || '')}&${query}`;
      if (on) link.setAttribute('aria-current', 'page');
      tabs.appendChild(link);
    }
    root.append(bar, tabs);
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
