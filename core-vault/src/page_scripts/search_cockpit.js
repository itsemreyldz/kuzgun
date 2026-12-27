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
  // The KUZGUN mark and name. Built node by node: Google forbids markup from strings.
  const logo = () => {
    const shape = (parent, name, attrs) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', name);
      for (const key of Object.keys(attrs)) node.setAttribute(key, attrs[key]);
      parent.appendChild(node);
      return node;
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 378 100');
    svg.setAttribute('width', '113');
    svg.setAttribute('height', '30');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'KUZGUN ARAMA');
    svg.setAttribute('style', 'flex:none');
    // Mark and letters exactly as in brand/telek-09 (a test compares them).
    shape(svg, 'path', { d: 'M6 47Q7 36 12 29L29 18L15 20Q25 2 48 2C44 19 26 37 6 47ZM1 95Q7 81 9 61Q26 50 44 32C54 22 59 17 73 20C82 25 99 24 100 48C85 40 62 46 62 67Q62 82 83 95Q53 95 38 64Q17 87 1 95ZM56.5767 31.25a3.84 3.84 0 1 0 7.68 0a3.84 3.84 0 1 0 -7.68 0Z', fill: '#FFF', 'fill-rule': 'evenodd' });
    const word = shape(svg, 'g', { transform: 'translate(110 27) scale(0.42)', fill: '#FFF' });
    const letters = [
      [0, 'M0 43V25L10 16L0 20Q0 0 18 0V17Q18 30 0 43ZM0 100V57Q10 50 18 42L59 0H82L43 43Q58 69 87 100H62Q44 80 31 57L18 70V100Z'],
      [101, 'M0 0H18V59C18 76 27 85 42 85C57 85 66 76 66 59V0H84V60C84 87 68 101.5 42 101.5C16 101.5 0 87 0 60Z'],
      [206, 'M0 0H80V13L24 84H81V100H0V87L56 16H0Z'],
      [305, 'M96 24L81 33C75 22 65 15 51 15C32 15 18 30 18 50C18 71 32 85 52 85C68 85 79 76 82 62H51V46H100V52C100 82 81 101.5 51 101.5C21 101.5 0 80 0 50C0 20 22 -1.5 51 -1.5C73 -1.5 88 7 96 24Z'],
      [425, 'M0 0H18V59C18 76 27 85 42 85C57 85 66 76 66 59V0H84V60C84 87 68 101.5 42 101.5C16 101.5 0 87 0 60Z'],
      [535, 'M0 100V0H17L71 70V0H89V100H72L18 30V100Z'],
    ];
    letters.forEach(([x, d]) => shape(word, 'path', { d, transform: 'translate(' + x + ' 0)', 'fill-rule': 'evenodd' }));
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
