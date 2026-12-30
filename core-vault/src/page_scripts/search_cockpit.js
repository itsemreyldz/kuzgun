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

  // An address without a kind is Google's mixed page, which is none of the tabs offered here.
  const current = params.get('tbm') ? `tbm=${params.get('tbm')}` : params.get('udm') ? `udm=${params.get('udm')}` : '';
  // Lists are read in one column in the middle; pictures and goods use the whole width as Google lays them out.
  const listed = ['udm=14', 'udm=7', 'tbm=nws'].includes(current);

  // Light and dark follow what sites are told (KUZGUN's look). The accent of the theme is made for the other surface at
  // times, so it is taken only where it can be read there.
  const LOOKS = {
    light: { bg: '#F6F7F9', raised: '#FFFFFF', wash: 'rgba(22,28,45,.06)', line: 'rgba(22,28,45,.12)', ink: '#1B2030', dim: '#555C6E', link: '#2B46A8', seen: '#6E3F96' },
    dark: { bg: '#0E0F13', raised: '#17191F', wash: 'rgba(255,255,255,.07)', line: 'rgba(255,255,255,.1)', ink: '#E8E9ED', dim: '#A6A9B4', link: '#A9BCFF', seen: '#CBA9E6' },
  };
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [x, y] = [light(a), light(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const own = /^#[0-9a-f]{6}$/i.test(cfg.accent || '') ? cfg.accent : '';
  const tokens = (look) => Object.entries({ ...look, accent: own && contrast(own, look.bg) >= 4.5 ? own : look.link }).map(([name, value]) => `--kz-${name}:${value};`).join('');

  const ADS = '#tads, #tadsb, #bottomads, #taw [data-text-ad], [data-text-ad], .uEierd, .commercial-unit-desktop-top, .cu-container, #tvcap, .pla-unit, .pla-unit-container';
  // Google's own row of result kinds is the one block beside the results that links to other kinds; what narrows the present
  // kind down links to that kind alone. The class names change, this does not. Beside it stand empty blocks that draw lines.
  const others = ['udm=2', 'udm=7', 'udm=28', 'udm=39', 'tbm=nws', 'tbm=vid', 'tbm=isch', 'tbm=shop'].filter((kind) => kind !== current).map((kind) => `a[href*="${kind}"]`);
  const KINDS = `#cnt > div:not(#rcnt, :has(#rcnt)):has([role="navigation"] :is(${others.join()}))`;
  const EMPTY = '#cnt > div:not(#rcnt, :has(#rcnt, a, button, h3, img, form, input))';
  const css = `
    :root { ${tokens(LOOKS.light)} color-scheme: light; }
    @media (prefers-color-scheme: dark) { :root { ${tokens(LOOKS.dark)} color-scheme: dark; } }
    html, body { background: var(--kz-bg) !important; color: var(--kz-ink) !important; }
    body { padding-top: 96px !important; }
    ${ADS} { display: none !important; }
    #searchform, .sfbg, #appbar, #hdtb, #top_nav, #before-appbar, header[role="banner"], #footcnt, #sfooter, #fbar, #botstuff .fbar { display: none !important; }
    ${KINDS}, ${EMPTY} { display: none !important; }
    #rcnt, #rcnt *, #foot, #foot * { background-color: transparent !important; color: var(--kz-ink) !important; border-color: var(--kz-line) !important; box-shadow: none !important; }
    #rcnt, #rcnt * { font-family: 'Segoe UI Variable Text', 'Segoe UI', sans-serif !important; }
    #rcnt cite, #rcnt cite *, #rcnt .VwiC3b, #rcnt .VwiC3b * { color: var(--kz-dim) !important; }
    #rcnt .VwiC3b { line-height: 1.5 !important; }
    #rcnt .VwiC3b em, #rcnt .VwiC3b b { color: var(--kz-ink) !important; font-weight: 600 !important; }
    #rcnt a h3, #rcnt a h3 *, #rso a [role="heading"], #foot a, #botstuff [role="navigation"] a { color: var(--kz-link) !important; }
    #rcnt a h3, #rso a [role="heading"] { font-size: 18px !important; font-weight: 600 !important; line-height: 1.35 !important; }
    #rcnt a:visited h3, #rcnt a:visited h3 *, #rso a:visited [role="heading"] { color: var(--kz-seen) !important; }
    #rcnt a:hover h3, #rso a:hover [role="heading"] { text-decoration: underline; text-underline-offset: 3px; }
    #rcnt a:focus-visible { outline: 2px solid var(--kz-accent) !important; outline-offset: 3px; border-radius: 4px; }
  ` + (listed ? `
    #rcnt { display: block !important; box-sizing: border-box; width: min(720px, 100% - 40px) !important; min-width: 0 !important; max-width: none !important; margin: 0 auto !important; padding: 0 !important; }
    #rcnt > div, #center_col { width: 100% !important; min-width: 0 !important; max-width: none !important; margin: 0 !important; padding: 0 !important; }
    #cnt, #main { min-width: 0 !important; }
    #rso > div:has(a h3), #rso > div:has(a h3) > div { margin-bottom: 0 !important; padding-bottom: 0 !important; }
    #rso div:has(> div a h3) { max-width: 100%; }
  ` : '');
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
    // A name before the address ("google.com@elsewhere") is there to mislead; no result needs one.
    url.username = url.password = '';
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
      // A result leads to a page. An address that runs or carries something itself is not opened from here.
      if (/^\s*(data|vbscript|file|blob):/i.test(raw)) a.removeAttribute('href');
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

  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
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
    svg.setAttribute('class', 'logo');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'KUZGUN ARAMA');
    // A narrow window shows the mark alone: the picture is cut there, never squeezed.
    svg.setAttribute('preserveAspectRatio', 'xMinYMid slice');
    // Mark and letters exactly as in brand/telek-09 (a test compares them).
    shape(svg, 'path', { d: 'M6 47Q7 36 12 29L29 18L15 20Q25 2 48 2C44 19 26 37 6 47ZM1 95Q7 81 9 61Q26 50 44 32C54 22 59 17 73 20C82 25 99 24 100 48C85 40 62 46 62 67Q62 82 83 95Q53 95 38 64Q17 87 1 95ZM56.5767 31.25a3.84 3.84 0 1 0 7.68 0a3.84 3.84 0 1 0 -7.68 0Z', fill: 'currentColor', 'fill-rule': 'evenodd' });
    const word = shape(svg, 'g', { transform: 'translate(110 27) scale(0.42)', fill: 'currentColor' });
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
  const HEADER = `
    :host { position: fixed; inset: 0 0 auto 0; z-index: 2147483647; background: var(--kz-bg); border-bottom: 1px solid var(--kz-line); color: var(--kz-ink); font: 13px/1.4 'Segoe UI Variable Text', 'Segoe UI', sans-serif; }
    .row, nav { display: grid; grid-template-columns: minmax(max-content, 1fr) minmax(0, 720px) minmax(max-content, 1fr); column-gap: 20px; align-items: center; padding-inline: 20px; }
    .row { height: 56px; }
    form { margin: 0; }
    input[name='q'] { box-sizing: border-box; width: 100%; height: 38px; padding: 0 14px; border: 1px solid var(--kz-line); border-radius: 12px; background: var(--kz-raised); color: inherit; font: inherit; font-size: 15px; }
    input[name='q']:focus { outline: 2px solid var(--kz-accent); outline-offset: -1px; }
    nav { height: 39px; }
    ul { display: flex; grid-column: 2; gap: 2px; min-width: 0; height: 100%; margin: 0 0 0 -10px; padding: 0; overflow-x: auto; scrollbar-width: none; list-style: none; }
    li { display: flex; flex: none; }
    a { display: flex; align-items: center; padding-inline: 10px; border-bottom: 2px solid transparent; color: var(--kz-dim); text-decoration: none; }
    a:hover { color: var(--kz-ink); }
    a[aria-current] { border-color: var(--kz-accent); color: var(--kz-ink); font-weight: 600; }
    a:focus-visible, summary:focus-visible { outline: 2px solid var(--kz-accent); outline-offset: -2px; border-radius: 6px; }
    details { position: relative; justify-self: end; }
    summary { display: flex; align-items: center; gap: 6px; height: 32px; padding-inline: 10px; border-radius: 8px; color: var(--kz-dim); font-size: 12px; white-space: nowrap; list-style: none; cursor: pointer; }
    summary::after { content: 'i'; box-sizing: border-box; width: 14px; height: 14px; border: 1px solid currentColor; border-radius: 50%; font: 600 9px/12px 'Segoe UI', sans-serif; text-align: center; }
    summary::-webkit-details-marker { display: none; }
    summary:hover, details[open] summary { background: var(--kz-wash); color: var(--kz-ink); }
    details p { position: absolute; top: 38px; right: 0; box-sizing: border-box; width: 300px; max-width: calc(100vw - 40px); margin: 0; padding: 12px 14px; border: 1px solid var(--kz-line); border-radius: 12px; background: var(--kz-raised); box-shadow: 0 8px 24px rgba(0,0,0,.18); }
    svg.logo { flex: none; width: 113px; height: 30px; }
    @media (max-width: 1060px) {
      .row { grid-template-columns: max-content minmax(0, 1fr) max-content; column-gap: 14px; }
      nav { grid-template-columns: 0 minmax(0, 1fr) 0; column-gap: 0; }
    }
    @media (max-width: 640px) { svg.logo { width: 30px; } }
    @media (forced-colors: active) { a[aria-current] { border-color: Highlight; } }
  `;
  let header = null;
  const buildHeader = () => {
    header = el('div');
    header.id = 'kuzgun-search';
    const root = header.attachShadow({ mode: 'open' });
    try {
      const own = new CSSStyleSheet();
      own.replaceSync(HEADER);
      root.adoptedStyleSheets = [own];
    } catch (_) {
      root.appendChild(el('style', HEADER));
    }
    const bar = el('div');
    bar.className = 'row';
    bar.appendChild(logo());
    const form = el('form');
    form.action = '/search';
    form.method = 'get';
    form.setAttribute('role', 'search');
    const input = el('input');
    input.name = 'q';
    input.value = params.get('q') || '';
    input.setAttribute('aria-label', 'KUZGUN Arama');
    // A new search stays on the tab the user is on.
    const kind = el('input');
    kind.type = 'hidden';
    [kind.name, kind.value] = (current || 'udm=14').split('=');
    form.append(input, kind);
    // Who answers is always in sight; what is done here and what is not is one press away.
    const about = el('details');
    about.append(el('summary', 'Kaynak: Google'), el('p', 'Aramanız doğrudan Google’a gider, sonuçları Google hazırlar. KUZGUN gelen sayfadaki reklamları ve izleyici bağlantılarını cihazınızda kaldırır.'));
    const close = (e) => about.open && (e.key ? e.key === 'Escape' : !e.composedPath().includes(about)) && (about.open = false);
    addEventListener('keydown', close, true);
    addEventListener('pointerdown', close, true);
    bar.append(form, about);
    const tabs = el('nav');
    tabs.setAttribute('aria-label', 'Sonuç türü');
    const list = el('ul');
    for (const [label, query] of [['Web', 'udm=14'], ['Görseller', 'udm=2'], ['Videolar', 'udm=7'], ['Haberler', 'tbm=nws'], ['Shorts', 'udm=39'], ['Alışveriş', 'udm=28']]) {
      const link = el('a', label);
      link.href = `/search?q=${encodeURIComponent(params.get('q') || '')}&${query}`;
      if (query === current) link.setAttribute('aria-current', 'page');
      const item = el('li');
      item.appendChild(link);
      list.appendChild(item);
    }
    tabs.appendChild(list);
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
