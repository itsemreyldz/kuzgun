// In-page tools. Installed once per document inside the pane script, which hands
// over `send` (the private page-to-shell channel). Everything stays idle until the
// user does something or the shell calls a function on `window.__kz`, which the
// page cannot replace. Password, card and code fields are never read.
(send, cfg) => {
  if (window.top !== window || window.__kz) return;
  const doc = document;
  const own = new WeakSet();
  const make = (tag, css, text) => {
    const el = doc.createElement(tag);
    el.style.cssText = css;
    if (text !== undefined) el.textContent = text;
    own.add(el);
    return el;
  };
  const root = () => doc.body || doc.documentElement;
  // At document creation there may be no root element yet, and nothing of ours may become it.
  const mount = (el) => {
    if (doc.documentElement) doc.documentElement.appendChild(el);
    else addEventListener('DOMContentLoaded', () => doc.documentElement.appendChild(el));
  };
  const host = location.hostname.replace(/^www\./, '').toLowerCase();
  const post = (name, params) => send(name, Object.entries(params).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&'));
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  };
  const editing = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const styles = new Map();
  const style = (key, css) => {
    let el = styles.get(key);
    if (!css) {
      if (el) el.remove();
      styles.delete(key);
      return;
    }
    if (!el || !el.isConnected) {
      el = make('style', '');
      styles.set(key, el);
      mount(el);
    }
    el.textContent = css;
  };

  // ───────────── site preferences: hidden elements, reading comfort ─────────────
  let prefs = (cfg.sites && cfg.sites[host]) || {};
  let turning = false;
  let said = null;
  const turn = (e) => {
    if (!e.isTrusted || !e.deltaY || e.ctrlKey || e.shiftKey || e.altKey) return;
    const film = [...doc.querySelectorAll('video')].find((v) => {
      const r = v.getBoundingClientRect();
      return !v.paused && r.width >= 160 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    });
    // What lies over the video and scrolls by itself, a list of comments or qualities, keeps the wheel.
    for (let el = e.target; film && el && el !== doc.body && !el.contains(film); el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return;
    }
    if (!film) return;
    e.preventDefault();
    e.stopPropagation();
    const loud = Math.min(1, Math.max(0, Math.round(((film.muted ? 0 : film.volume) - Math.sign(e.deltaY) * 0.05) * 100) / 100));
    film.volume = loud;
    film.muted = loud === 0;
    const r = film.getBoundingClientRect();
    if (said) said.el.remove(), clearTimeout(said.end);
    const el = make('div', 'position: fixed; z-index: 2147483647; pointer-events: none; padding: 4px 10px; border-radius: 8px; background: rgba(0,0,0,.72); color: #fff; font: 600 14px Segoe UI, sans-serif; left: ' + (r.left + r.width / 2 - 24) + 'px; top: ' + (Math.max(0, r.top) + 16) + 'px;', '%' + Math.round(loud * 100));
    mount(el);
    said = { el, end: setTimeout(() => el.remove(), 700) };
  };
  const applyPrefs = (next) => {
    const slowed = prefs.video_speed;
    prefs = next || {};
    for (const video of doc.querySelectorAll('video')) {
      // Clearing the preference puts the normal speed back.
      if (slowed && !prefs.video_speed) video.playbackRate = 1;
      applyVideo(video);
    }
    const hidden = (prefs.hidden || []).filter((s) => !/[{}<;@]/.test(s));
    // One rule per selector: a selector the engine rejects must not drop the rest.
    style('hidden', hidden.map((s) => s + ' { display: none !important; }').join('\n'));
    const fonts = { serif: 'Georgia, "Times New Roman", serif', sans: 'Segoe UI, Arial, sans-serif', mono: 'Consolas, monospace' };
    let css = '';
    if (prefs.font_scale) css += 'body { zoom: ' + Number(prefs.font_scale) / 100 + '; }';
    if (fonts[prefs.font]) css += 'body, body p, body li, body td, body h1, body h2, body h3, body a, body span { font-family: ' + fonts[prefs.font] + ' !important; }';
    style('fonts', css);
    // The user's own sheet for this site, as written.
    style('own', prefs.css || '');
    // A listener that may stop scrolling slows every wheel turn down, so there is none unless it was asked for.
    if (!!prefs.volume_wheel !== turning) {
      turning = !turning;
      (turning ? addEventListener : removeEventListener)('wheel', turn, { capture: true, passive: false });
    }
  };

  const selectorFor = (el) => {
    const stable = (v) => v && v.length < 40 && !/\d{4,}|^[a-z]{1,2}$|[A-Za-z0-9_-]{24,}/.test(v);
    const esc = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : v.replace(/[^\w-]/g, '\\$&'));
    const parts = [];
    for (let node = el; node && node.nodeType === 1 && node !== doc.body && parts.length < 5; node = node.parentElement) {
      const tag = node.tagName.toLowerCase();
      if (stable(node.id)) {
        parts.unshift('#' + esc(node.id));
        break;
      }
      const classes = [...node.classList].filter(stable).slice(0, 2).map((c) => '.' + esc(c)).join('');
      const peers = node.parentElement ? [...node.parentElement.children].filter((c) => c.tagName === node.tagName) : [node];
      parts.unshift(tag + classes + (peers.length > 1 ? ':nth-of-type(' + (peers.indexOf(node) + 1) + ')' : ''));
      const sel = parts.join(' > ');
      if (classes && doc.querySelectorAll(sel).length === 1) break;
    }
    return parts.join(' > ');
  };
  let pointed = null;
  addEventListener('contextmenu', (e) => { pointed = e.target; }, true);
  const hideLast = () => {
    let el = pointed;
    if (!el || el === doc.body || el === doc.documentElement) return '';
    // A box that floats over the page is one thing to the user: take all of it.
    for (let n = el; n && n !== doc.body; n = n.parentElement) {
      const position = getComputedStyle(n).position;
      if (position === 'fixed' || position === 'sticky') el = n;
    }
    const selector = selectorFor(el);
    if (!selector) return '';
    applyPrefs({ ...prefs, hidden: [...(prefs.hidden || []), selector] });
    // Overlay walls usually lock scrolling too.
    for (const n of [doc.documentElement, doc.body]) if (n && getComputedStyle(n).overflow === 'hidden') n.style.setProperty('overflow', 'auto', 'important');
    return selector;
  };

  // ───────────── reading text ─────────────
  const SKIP = 'nav, header, footer, aside, script, style, noscript, form, button, [role="navigation"], [aria-hidden="true"]';
  const BLOCKS = 'h1, h2, h3, h4, p, li, blockquote, pre';
  const article = () => {
    let best = null;
    let score = 0;
    for (const el of doc.querySelectorAll('article, main, [role="main"], section, div')) {
      let n = 0;
      for (const p of el.querySelectorAll(':scope > p, :scope > * > p')) n += clean(p.textContent).length;
      if (el.matches('article, main, [role="main"]')) n *= 1.3;
      if (n > score) {
        score = n;
        best = el;
      }
    }
    return best || root();
  };
  const blocks = () => [...article().querySelectorAll(BLOCKS)].filter((el) => !el.closest(SKIP) && !own.has(el) && clean(el.textContent).length > 1);
  // The element holding the selected (or right-clicked) value, to watch it.
  const watchTarget = () => {
    const chosen = getSelection();
    let el = chosen && chosen.rangeCount && String(chosen).trim() ? chosen.getRangeAt(0).commonAncestorContainer : pointed;
    if (el && el.nodeType !== 1) el = el.parentElement;
    if (!el || el === doc.body || el === doc.documentElement) return null;
    const selector = selectorFor(el);
    return selector ? { selector, text: clean(el.textContent).slice(0, 200) } : null;
  };

  const reader = () => {
    const out = [];
    let size = 0;
    for (const el of blocks()) {
      if (el.parentElement && el.parentElement.closest('li, blockquote')) continue;
      const text = clean(el.textContent);
      size += text.length;
      if (size > 200000) break;
      out.push({ tag: el.tagName.toLowerCase(), text });
    }
    if (!out.length) out.push({ tag: 'p', text: clean(root().innerText || root().textContent).slice(0, 20000) });
    return { url: location.href, title: doc.title, blocks: out };
  };

  // Bilingual reading: translations are placed under their paragraphs as plain text.
  let translated = [];
  const paragraphs = () => {
    translated = blocks().filter((el) => clean(el.textContent).length > 20).slice(0, 200);
    return translated.map((el) => clean(el.textContent).slice(0, 2000));
  };
  const insertTranslations = (from, texts) => {
    texts.forEach((text, i) => {
      const el = translated[from + i];
      if (!el || !text) return;
      const line = make('div', 'margin: 4px 0 12px; padding-left: 10px; border-left: 2px solid ' + (cfg.accent || '#10B981') + '; opacity: .8;', text);
      line.setAttribute('data-kz-translation', '');
      el.appendChild(line);
    });
  };
  const clearTranslations = () => doc.querySelectorAll('[data-kz-translation]').forEach((el) => el.remove());

  // New since the last visit: the shell keeps the fingerprints, the page shows them.
  const hash = (s) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    return h >>> 0;
  };
  const fingerprints = () => blocks().slice(0, 300).map((el) => hash(clean(el.textContent)));
  const highlightNew = (seen) => {
    const known = new Set(seen);
    let n = 0;
    for (const el of blocks().slice(0, 300)) {
      if (known.has(hash(clean(el.textContent)))) continue;
      el.style.setProperty('background-color', 'rgba(245, 158, 11, 0.18)', 'important');
      el.setAttribute('data-kz-new', '');
      n += 1;
    }
    return n;
  };

  // ───────────── contents, scroll radar ─────────────
  const reveal = (el) => {
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.style.setProperty('outline', '2px solid ' + (cfg.accent || '#10B981'));
    setTimeout(() => el.style.removeProperty('outline'), 1600);
  };

  // A clickable list of the page's headings along the left edge.
  let tocEl = null;
  const toc = (on) => {
    if (tocEl) tocEl.remove();
    tocEl = null;
    if (!on) return 0;
    const headings = [...doc.querySelectorAll('h1, h2, h3, h4')].filter((h) => !h.closest(SKIP) && clean(h.textContent)).slice(0, 200);
    if (!headings.length) return 0;
    tocEl = make('nav', 'position: fixed; left: 8px; top: 8px; max-height: calc(100vh - 16px); width: 240px; overflow: auto; z-index: 2147483646; padding: 8px; border-radius: 10px; background: rgba(13,14,18,.96); border: 1px solid rgba(255,255,255,.12); box-shadow: 0 16px 40px rgba(0,0,0,.45); font: 13px/1.4 Segoe UI, sans-serif; text-align: left;');
    tocEl.setAttribute('data-kz-toc', '');
    tocEl.setAttribute('aria-label', 'İçindekiler');
    tocEl.appendChild(make('div', 'color: #A1A1AA; font-size: 11px; font-weight: 600; padding: 2px 6px 6px;', 'İçindekiler'));
    for (const h of headings) {
      const indent = 6 + (Number(h.tagName[1]) - 1) * 10;
      const item = make('button', 'all: unset; display: block; box-sizing: border-box; width: 100%; cursor: pointer; padding: 4px 6px 4px ' + indent + 'px; border-radius: 6px; color: #E4E4E7;', clean(h.textContent).slice(0, 120));
      item.type = 'button';
      item.addEventListener('click', () => reveal(h));
      tocEl.appendChild(item);
    }
    mount(tocEl);
    return headings.length;
  };

  let radarEl = null;
  const marks = [];
  const radar = (on, term) => {
    if (radarEl) radarEl.remove();
    radarEl = null;
    if (!on) return 0;
    radarEl = make('div', 'position: fixed; top: 0; right: 0; width: 12px; height: 100vh; z-index: 2147483646; background: rgba(9,9,11,.35);');
    const total = Math.max(doc.documentElement.scrollHeight, 1);
    const found = [];
    for (const h of doc.querySelectorAll('h1, h2, h3')) found.push([h, cfg.accent || '#10B981']);
    const needle = clean(term).toLocaleLowerCase();
    if (needle) {
      const walker = doc.createTreeWalker(root(), 4);
      for (let node = walker.nextNode(); node && found.length < 600; node = walker.nextNode()) {
        if (node.nodeValue.toLocaleLowerCase().includes(needle)) found.push([node.parentElement, '#F59E0B']);
      }
    }
    for (const el of marks) found.push([el, '#E11D48']);
    for (const [el, color] of found) {
      const y = el.getBoundingClientRect().top + scrollY;
      const tick = make('div', 'position: absolute; right: 1px; width: 10px; height: 3px; cursor: pointer; background: ' + color + '; top: ' + (y / total) * 100 + '%;');
      tick.addEventListener('click', () => reveal(el));
      radarEl.appendChild(tick);
    }
    mount(radarEl);
    return found.length;
  };
  const markSelection = () => {
    const sel = getSelection();
    const el = sel && sel.rangeCount && !sel.isCollapsed ? sel.anchorNode.parentElement : null;
    if (!el) return false;
    el.style.setProperty('background-color', 'rgba(225, 29, 72, 0.2)', 'important');
    marks.push(el);
    if (radarEl) radar(true);
    return true;
  };

  // ───────────── reading curtain, cinema, warm light ─────────────
  const shade = (z) => make('div', 'position: fixed; left: 0; right: 0; background: rgba(0,0,0,.72); pointer-events: none; z-index: ' + z + ';');
  let curtain = null;
  const moveCurtain = (e) => {
    const el = e.target.closest && e.target.closest(BLOCKS);
    if (!el || !curtain) return;
    const r = el.getBoundingClientRect();
    curtain[0].style.cssText += 'top: 0; height: ' + Math.max(0, r.top - 6) + 'px;';
    curtain[1].style.cssText += 'bottom: 0; height: ' + Math.max(0, innerHeight - r.bottom - 6) + 'px;';
  };
  const ruler = (on) => {
    if (!on) {
      removeEventListener('mousemove', moveCurtain, true);
      if (curtain) curtain.forEach((el) => el.remove());
      curtain = null;
    } else if (!curtain) {
      curtain = [shade(2147483640), shade(2147483640)];
      curtain.forEach(mount);
      addEventListener('mousemove', moveCurtain, true);
    }
    return !!curtain;
  };

  let screen = null;
  const largestVideo = () =>
    [...doc.querySelectorAll('video, iframe')]
      .filter(visible)
      .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  const layoutCinema = () => {
    if (!screen) return;
    const r = screen.video.getBoundingClientRect();
    const [top, bottom, left, right] = screen.shades;
    top.style.cssText += 'top: 0; height: ' + Math.max(0, r.top) + 'px;';
    bottom.style.cssText += 'bottom: 0; height: ' + Math.max(0, innerHeight - r.bottom) + 'px;';
    left.style.cssText += 'top: ' + r.top + 'px; height: ' + r.height + 'px; right: auto; width: ' + Math.max(0, r.left) + 'px;';
    right.style.cssText += 'top: ' + r.top + 'px; height: ' + r.height + 'px; left: ' + r.right + 'px;';
  };
  const cinema = (on) => {
    if (screen) {
      screen.shades.forEach((el) => el.remove());
      removeEventListener('scroll', layoutCinema, true);
      removeEventListener('resize', layoutCinema);
      screen = null;
    }
    const video = on && largestVideo();
    if (!video) return false;
    screen = { video, shades: [shade(2147483645), shade(2147483645), shade(2147483645), shade(2147483645)] };
    screen.shades.forEach((el) => {
      el.style.background = 'rgba(0,0,0,.92)';
      mount(el);
    });
    addEventListener('scroll', layoutCinema, true);
    addEventListener('resize', layoutCinema);
    layoutCinema();
    return true;
  };

  let warmEl = null;
  const warm = (percent) => {
    if (!percent) {
      if (warmEl) warmEl.remove();
      warmEl = null;
      return;
    }
    if (!warmEl) {
      warmEl = make('div', 'position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; background: rgb(255,147,41); mix-blend-mode: multiply;');
      warmEl.setAttribute('data-kz-warm', '');
      mount(warmEl);
    }
    warmEl.style.opacity = String(Math.min(60, percent) / 100);
  };

  const cleanPrint = (on) => {
    style(
      'print',
      on
        ? 'nav, header, footer, aside, iframe, [role="navigation"], [role="banner"], [role="complementary"], [class*="advert"], [class*="banner"], [id*="advert"], .ad, .ads, [data-kz-hide-print] { display: none !important; }' +
            'body { background: #fff !important; color: #111 !important; font: 12pt/1.6 Georgia, serif !important; max-width: 46em; margin: 0 auto !important; }' +
            'article, main { width: auto !important; max-width: none !important; margin: 0 !important; }' +
            'h1, h2, h3 { break-after: avoid; } img, figure, pre { max-width: 100% !important; break-inside: avoid; }'
        : '',
    );
    if (on) {
      for (const el of doc.querySelectorAll('body *')) {
        const position = getComputedStyle(el).position;
        if (position === 'fixed' || position === 'sticky') el.setAttribute('data-kz-hide-print', '');
      }
    } else {
      doc.querySelectorAll('[data-kz-hide-print]').forEach((el) => el.removeAttribute('data-kz-hide-print'));
    }
  };

  // ───────────── bubble (link preview, dictionary, lens translation) ─────────────
  let bubbleEl = null;
  const closeBubble = () => {
    if (bubbleEl) bubbleEl.remove();
    bubbleEl = null;
  };
  const bubble = (x, y, title, lines) => {
    closeBubble();
    bubbleEl = make(
      'div',
      'position: fixed; z-index: 2147483647; width: 320px; max-height: 260px; overflow: auto; padding: 10px 12px; border-radius: 10px; background: rgba(13,14,18,.96); color: #E4E4E7; border: 1px solid rgba(255,255,255,.12); box-shadow: 0 16px 40px rgba(0,0,0,.45); font: 13px/1.5 Segoe UI, sans-serif; text-align: left;' +
        'left: ' + Math.max(8, Math.min(x, innerWidth - 340)) + 'px; top: ' + Math.max(8, Math.min(y + 14, innerHeight - 280)) + 'px;',
    );
    bubbleEl.setAttribute('data-kz-bubble', '');
    bubbleEl.appendChild(make('div', 'font-weight: 600; margin-bottom: 4px;', title));
    for (const line of lines) bubbleEl.appendChild(make('p', 'margin: 4px 0; color: #A1A1AA;', line));
    mount(bubbleEl);
  };
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBubble(); }, true);
  addEventListener('mousedown', (e) => { if (bubbleEl && !bubbleEl.contains(e.target)) closeBubble(); }, true);
  addEventListener('scroll', closeBubble, true);

  // ───────────── link preview ─────────────
  if (cfg.preview) {
    let over = null;
    let wait = null;
    let asked = '';
    let at = [0, 0];
    const ask = () => {
      if (!over || over.href === asked || !/^https?:/.test(over.href)) return;
      asked = over.href;
      post('peek', { u: over.href.slice(0, 2000), x: at[0], y: at[1] });
    };
    addEventListener('mouseover', (e) => {
      over = e.target.closest ? e.target.closest('a[href]') : null;
      at = [e.clientX, e.clientY];
      clearTimeout(wait);
      if (!over) return;
      if (e.altKey && e.isTrusted) ask();
      else if (cfg.preview === 'hover') wait = setTimeout(ask, 700);
    }, true);
    addEventListener('mouseout', () => { clearTimeout(wait); asked = ''; }, true);
    addEventListener('keydown', (e) => { if (e.key === 'Alt' && e.isTrusted && over) ask(); }, true);
  }

  // ───────────── a link opened above the page: Alt and a click ─────────────
  if (cfg.glance) {
    // Last in line: a page that uses Alt+click itself has already said so.
    addEventListener('click', (e) => {
      if (!e.isTrusted || e.defaultPrevented || e.button !== 0 || !e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return;
      const link = e.composedPath().find((n) => n.tagName === 'A' && n.href);
      if (!link || !/^https?:/.test(link.href)) return;
      e.preventDefault();
      closeBubble();
      post('glance', { u: link.href });
    });
  }

  // ───────────── mouse gestures: drag with the right button ─────────────
  if (cfg.gestures) {
    let from = null;
    let swallow = false;
    addEventListener('mousedown', (e) => { if (e.button === 2 && e.isTrusted) from = [e.clientX, e.clientY]; }, true);
    addEventListener('mouseup', (e) => {
      if (e.button !== 2 || !from || !e.isTrusted) return;
      const dx = e.clientX - from[0];
      const dy = e.clientY - from[1];
      from = null;
      const gesture = dx > 50 && dy > 50 ? 'close' : Math.abs(dy) < 50 && dx < -60 ? 'back' : Math.abs(dy) < 50 && dx > 60 ? 'forward' : '';
      if (!gesture) return;
      swallow = true;
      post('gesture', { g: gesture });
    }, true);
    addEventListener('contextmenu', (e) => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  }

  // ───────────── keyboard link hints (f) and keyboard mode ─────────────
  if (cfg.hints) {
    // Keyboard mode gives single keys to the browser; `f` unless the user chose another.
    const keys = cfg.keys || {};
    const moded = Object.keys(keys).length > 0;
    const hintKey = moded ? Object.keys(keys).find((k) => keys[k] === 'hints') : 'f';
    // A field inside a web component reports its host as the active element.
    const typing = (e) => editing((e.composedPath && e.composedPath()[0]) || doc.activeElement) || editing(doc.activeElement);
    const here = {
      back: () => history.back(),
      forward: () => history.forward(),
      reload: () => location.reload(),
      scroll_down: () => scrollBy(0, Math.round(innerHeight * 0.4)),
      scroll_up: () => scrollBy(0, -Math.round(innerHeight * 0.4)),
    };
    let tags = null;
    let typed = '';
    const close = () => {
      if (tags) tags.forEach((t) => t.tag.remove());
      tags = null;
      typed = '';
    };
    const letters = 'asdfghjklqweruiopzxcvnm';
    const open = () => {
      const targets = [...doc.querySelectorAll('a[href], button, [role="button"], input:not([type="hidden"]), select, textarea, summary')].filter(visible).slice(0, 500);
      if (!targets.length) return;
      const width = targets.length > letters.length ? 2 : 1;
      tags = targets.slice(0, width === 1 ? letters.length : letters.length * letters.length).map((el, i) => {
        const code = width === 1 ? letters[i] : letters[Math.floor(i / letters.length)] + letters[i % letters.length];
        const r = el.getBoundingClientRect();
        const tag = make('span', 'position: fixed; z-index: 2147483647; padding: 0 4px; border-radius: 4px; background: #FDE047; color: #111; font: bold 12px Consolas, monospace; left: ' + Math.max(0, r.left) + 'px; top: ' + Math.max(0, r.top) + 'px;', code.toUpperCase());
        tag.setAttribute('data-kz-hint', code);
        mount(tag);
        return { el, tag, code };
      });
    };
    addEventListener('keydown', (e) => {
      if (!e.isTrusted || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!tags) {
        if (typing(e)) return;
        const key = e.shiftKey ? '' : String(e.key).toLowerCase();
        // A playing video owns "f" (full screen).
        const playing = key === 'f' && [...doc.querySelectorAll('video')].some((v) => !v.paused);
        const action = key === hintKey && !playing ? 'hints' : moded ? keys[key] : undefined;
        if (!action || (action === 'hints' && playing)) return;
        e.preventDefault();
        e.stopPropagation();
        if (action === 'hints') open();
        else if (here[action]) here[action]();
        else if (!e.repeat) send('key', 'k=' + action);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' || e.key.length !== 1) return close();
      typed += e.key.toLowerCase();
      const match = tags.find((t) => t.code === typed);
      if (match) {
        close();
        if (editing(match.el)) match.el.focus();
        else match.el.click();
        return;
      }
      if (!tags.some((t) => t.code.startsWith(typed))) return close();
      tags.forEach((t) => { t.tag.style.display = t.code.startsWith(typed) ? '' : 'none'; });
    }, true);
    addEventListener('scroll', close, true);
    addEventListener('mousedown', close, true);
  }

  // ───────────── half-written form text ─────────────
  const SENSITIVE = /pass|pwd|parola|sifre|şifre|card|cc-|cvv|cvc|iban|otp|one-time|token|secret|pin\b|tckn|ssn/i;
  const keepable = (el) => {
    if (el.tagName === 'INPUT' && !/^(text|search|email|url|tel|)$/.test(el.getAttribute('type') || '')) return false;
    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false;
    const hints = [el.name, el.id, el.getAttribute('autocomplete'), el.getAttribute('placeholder')].join(' ');
    return !SENSITIVE.test(hints) && !el.readOnly && !el.disabled;
  };
  if (cfg.forms) {
    let pending = null;
    const collect = () => {
      const fields = [];
      let size = 0;
      for (const el of doc.querySelectorAll('input, textarea')) {
        if (!keepable(el) || !el.value || el.value === el.defaultValue) continue;
        size += el.value.length;
        if (size > 12000 || fields.length >= 40) break;
        fields.push([selectorFor(el), el.value]);
      }
      post('form', { d: JSON.stringify({ u: location.href, f: fields }) });
    };
    addEventListener('input', (e) => {
      if (!e.isTrusted || !e.target || !keepable(e.target)) return;
      clearTimeout(pending);
      pending = setTimeout(collect, 600);
    }, true);
    addEventListener('submit', () => {
      clearTimeout(pending);
      post('form', { d: JSON.stringify({ u: location.href, f: [] }) });
    }, true);
  }
  const restoreForm = (fields) => {
    let n = 0;
    for (const [selector, value] of fields) {
      let el = null;
      try { el = doc.querySelector(selector); } catch (_) { /* the page changed */ }
      if (!el || !keepable(el) || el.value) continue;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      n += 1;
    }
    return n;
  };

  // ───────────── forms the user asks to have filled ─────────────
  const setValue = (el, value) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const fillIdentity = (who) => {
    const rules = [
      [/mail/i, who.email],
      [/given|first.?name|\bad\b|^ad[_-]|isim/i, who.first],
      [/family|last.?name|surname|soyad/i, who.last],
      [/full.?name|^name$|ad.?soyad|\bname\b/i, who.first + ' ' + who.last],
      [/user.?name|kullanici|nick/i, who.username],
      [/tel|phone|gsm/i, who.phone],
    ];
    let n = 0;
    for (const el of doc.querySelectorAll('input')) {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (!/^(text|email|tel|search)$/.test(type) || el.value || !visible(el)) continue;
      const label = (el.labels && el.labels[0] && el.labels[0].textContent) || '';
      const hints = [el.getAttribute('autocomplete'), el.name, el.id, el.getAttribute('placeholder'), label].join(' ');
      if (/pass|card|cvv|iban|otp/i.test(hints)) continue;
      const rule = type === 'email' ? rules[0] : type === 'tel' ? rules[5] : rules.find(([re]) => re.test(hints));
      if (!rule) continue;
      setValue(el, rule[1]);
      n += 1;
    }
    return n;
  };

  // ───────────── video preferences ─────────────
  const applyVideo = (video) => {
    if (prefs.video_speed) video.playbackRate = prefs.video_speed / 100;
    const player = doc.getElementById('movie_player');
    if (prefs.video_quality && player && player.setPlaybackQualityRange) player.setPlaybackQualityRange(prefs.video_quality);
  };
  if (cfg.video) {
    addEventListener('loadedmetadata', (e) => { if (e.target.tagName === 'VIDEO') applyVideo(e.target); }, true);
    let chosen = null;
    // Only a speed picked just after the user touched the page is a preference.
    addEventListener('pointerdown', (e) => { if (e.isTrusted) chosen = Date.now(); }, true);
    addEventListener('keydown', (e) => { if (e.isTrusted) chosen = Date.now(); }, true);
    addEventListener('ratechange', (e) => {
      if (e.target.tagName !== 'VIDEO' || !chosen || Date.now() - chosen > 3000) return;
      const speed = Math.round(e.target.playbackRate * 100);
      prefs = { ...prefs, video_speed: speed === 100 ? 0 : speed };
      post('video', { s: speed });
    }, true);
  }

  // ───────────── copied payment addresses ─────────────
  const ADDRESS = /^(bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[0-9a-fA-F]{40}|T[1-9A-HJ-NP-Za-km-z]{33}|[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30})$/;
  // Not part of the public functions: a page must not be able to announce a copy itself.
  const noteCopy = (text) => {
    const value = String(text || '').trim();
    if (ADDRESS.test(value)) post('copied', { v: value });
  };
  if (cfg.clipboard) {
    addEventListener('copy', (e) => {
      if (!e.isTrusted) return;
      const el = doc.activeElement;
      const field = el && typeof el.selectionStart === 'number' ? el.value.slice(el.selectionStart, el.selectionEnd) : '';
      noteCopy(field || String(getSelection()));
    }, true);
  }

  // ───────────── dictionary on double click ─────────────
  if (cfg.dictionary) {
    addEventListener('dblclick', (e) => {
      if (!e.isTrusted || editing(e.target)) return;
      const word = clean(String(getSelection()));
      if (!word || word.length > 60 || !/\p{L}/u.test(word)) return;
      const context = clean(e.target.textContent).slice(0, 200);
      post('word', { w: word, c: context, x: e.clientX, y: e.clientY });
    }, true);
  }

  // ───────────── media ─────────────
  const players = () => [...doc.querySelectorAll('video, audio')];
  /** A number for each video, so that a choice made elsewhere cannot land on another one. */
  const numbers = new WeakMap();
  let numbered = 0;
  const numberOf = (m) => numbers.get(m) ?? (numbers.set(m, ++numbered), numbered);
  const media = () =>
    players()
      .filter((m) => m.currentSrc || m.src || m.srcObject)
      .map((m, i) => ({
        i,
        video: m.tagName === 'VIDEO',
        film: numberOf(m),
        paused: m.paused,
        time: Math.round(m.currentTime || 0),
        duration: Number.isFinite(m.duration) ? Math.round(m.duration) : 0,
        out: doc.pictureInPictureElement === m,
        locked: !!m.mediaKeys,
        src: /^https?:/.test(m.currentSrc) ? m.currentSrc : '',
      }));
  /** Videos a person would call one: not a strip of sound, not a moving background. */
  const films = () =>
    players().filter((m) => {
      if (m.tagName !== 'VIDEO' || !(m.currentSrc || m.src || m.srcObject) || (m.readyState > 0 && !m.videoWidth)) return false;
      if (doc.pictureInPictureElement === m) return true;
      const r = m.getBoundingClientRect();
      return r.width >= 160 && r.height >= 90 && !(m.loop && m.muted && !m.controls);
    });
  /** A video into the small player and back: `look`, `press`, or the number of one. */
  const player = async (what) => {
    const list = films();
    if (what === 'look') return { state: list.length ? 'ready' : 'none', url: location.href };
    let film;
    if (typeof what === 'number') {
      film = players().find((m) => m.tagName === 'VIDEO' && numbers.get(m) === what);
      if (!film) return { state: 'gone' };
    }
    if (doc.pictureInPictureElement && (!film || doc.pictureInPictureElement === film)) {
      await doc.exitPictureInPicture().catch(() => {});
      return { state: 'off' };
    }
    if (!film) {
      const playing = list.filter((m) => !m.paused && !m.ended);
      const heard = playing.filter((m) => !m.muted && m.volume > 0);
      film = [heard, playing, list].find((some) => some.length === 1)?.[0];
      if (!film && list.length) {
        return { state: 'many', films: list.slice(0, 12).map((m) => ({ film: numberOf(m), paused: m.paused, time: Math.round(m.currentTime || 0), duration: Number.isFinite(m.duration) ? Math.round(m.duration) : 0 })) };
      }
      if (!film) return { state: [...doc.querySelectorAll('iframe')].some((f) => f.offsetWidth >= 160 && f.offsetHeight >= 90) ? 'embedded' : 'none' };
    }
    if (!film.readyState) return { state: 'waiting' };
    if (!doc.pictureInPictureEnabled || film.disablePictureInPicture) return { state: 'refused' };
    try {
      await film.requestPictureInPicture();
      return { state: 'on' };
    } catch {
      return { state: 'refused' };
    }
  };
  // A silent video says nothing the engine reports, so the page does, once per address. A message to the shell
  // uses up what the user just did, which the page may still need: after a press it waits until that has lapsed. It looks
  // every second, because each further press begins those five seconds again; without a press nothing runs.
  let told = '';
  let waiting = 0;
  const tellFilm = () => {
    clearTimeout(waiting);
    if (told === location.href || !films().length) return;
    if (navigator.userActivation && navigator.userActivation.isActive) return void (waiting = setTimeout(tellFilm, 1000));
    told = location.href;
    post('film', { u: told });
  };
  addEventListener('playing', (e) => e.target.tagName === 'VIDEO' && tellFilm(), true);
  // The small player closes in two ways: its cross stops the video, its way back leaves it playing. The shell checks that
  // the user pressed something there, so a page that takes its video back by itself brings nothing forward.
  // An event the page made up is not one of these. A page that is already in use is not told about either: the message
  // would use up the press the page's own button may still need.
  // The engine tells of the cross in either order: that the video stopped may come just before it leaves.
  const stops = new WeakMap();
  addEventListener('pause', (e) => stops.set(e.target, performance.now()), true);
  addEventListener('leavepictureinpicture', (e) => {
    const film = e.target;
    if (!e.isTrusted || film.tagName !== 'VIDEO') return;
    // The cross stops the video; a page that starts it again at once does not turn that into a way back.
    let stopped = film.paused || performance.now() - (stops.get(film) ?? -1000) < 100;
    const stop = () => (stopped = true);
    film.addEventListener('pause', stop);
    setTimeout(() => {
      film.removeEventListener('pause', stop);
      // A page behind another tab may still take itself to be in focus, but it knows that it is not seen.
      const used = doc.visibilityState === 'visible' && doc.hasFocus();
      if (!stopped && !film.paused && !film.ended && !used) post('home', {});
    }, 60);
  }, true);

  /** The picture a video stands at. A protected one is left alone; one from another site is only told where it is. */
  const frame = (film) => {
    const m = players().find((x) => x.tagName === 'VIDEO' && numbers.get(x) === film);
    if (!m) return { state: 'gone' };
    if (m.mediaKeys) return { state: 'locked' };
    if (m.readyState < 2 || !m.videoWidth) return { state: 'waiting' };
    const time = Math.floor(m.currentTime);
    try {
      const scale = Math.min(1, 3840 / m.videoWidth);
      const paper = make('canvas', '');
      paper.width = Math.round(m.videoWidth * scale);
      paper.height = Math.round(m.videoHeight * scale);
      paper.getContext('2d').drawImage(m, 0, 0, paper.width, paper.height);
      return { state: 'taken', time, image: paper.toDataURL('image/png').split(',')[1] };
    } catch {
      const r = m.getBoundingClientRect();
      return { state: 'seen', time, box: [r.left, r.top, r.width, r.height], view: [innerWidth, innerHeight] };
    }
  };

  const control = (i, action, to) => {
    const m = players().filter((x) => x.currentSrc || x.src || x.srcObject)[i];
    if (!m) return false;
    if (action === 'play') m.play().catch(() => {});
    else if (action === 'pause') m.pause();
    else if (action === 'back') m.currentTime = Math.max(0, m.currentTime - 10);
    else if (action === 'forward') m.currentTime += 10;
    else if (action === 'seek' && Number.isFinite(to)) m.currentTime = Math.max(0, Math.min(to, Number.isFinite(m.duration) ? m.duration : to));
    return true;
  };

  /** The video this browser put into a small window of its own when its tab went away. */
  let floated = null;
  const floating = () => {
    // One the user opened counts as well: its page must not be put to sleep under it.
    if (!floated) return doc.pictureInPictureElement ? 'on' : 'none';
    if (doc.pictureInPictureElement === floated) return 'on';
    // Closing the little window pauses the video; its way back to the page does not.
    return floated.paused && !floated.ended ? 'closed' : 'back';
  };
  const float = async (what) => {
    if (what === 'look') {
      const where = floating();
      // One that plays without a sound is watched as well; the engine tells the shell of sound only.
      return where !== 'on' && films().some((m) => !m.paused && !m.ended) ? 'playing' : where;
    }
    if (what === 'on') {
      const size = (m) => m.videoWidth * m.videoHeight;
      const best = players()
        .filter((m) => m.tagName === 'VIDEO' && !m.paused && !m.ended && !m.muted && m.volume > 0 && size(m) > 0)
        .sort((a, b) => size(b) - size(a))[0];
      if (!best || doc.pictureInPictureElement) return 'none';
      if (!doc.pictureInPictureEnabled || best.disablePictureInPicture) return 'refused';
      try {
        await best.requestPictureInPicture();
      } catch {
        return 'refused';
      }
      floated = best;
      return 'on';
    }
    const was = floated ? floating() : 'none';
    floated = null;
    if (doc.pictureInPictureElement && (was === 'on' || what === 'end')) await doc.exitPictureInPicture().catch(() => {});
    return was === 'closed' ? 'closed' : 'back';
  };

  // ───────────── text the user typed and has not sent ─────────────
  const drafts = new Set();
  const written = (el) => clean(typeof el.value === 'string' ? el.value : el.textContent);
  addEventListener('input', (e) => {
    const el = e.composedPath()[0];
    if (!e.isTrusted || !editing(el) || /^(search|range|color|checkbox|radio)$/.test(el.type || '') || el.closest('[role="search"]')) return;
    drafts.add(el);
  }, true);
  addEventListener('submit', (e) => {
    for (const el of drafts) if (e.target.contains(el)) drafts.delete(el);
  }, true);
  const unsaved = () => {
    for (const el of drafts) if (!el.isConnected || !written(el)) drafts.delete(el);
    return drafts.size > 0;
  };

  // ───────────── live captions: short recordings of the playing video ─────────────
  let recording = null;
  let chunk = '';
  let band = null;
  const captions = (on) => {
    if (recording) {
      recording.stop = true;
      if (recording.rec.state !== 'inactive') recording.rec.stop();
      recording = null;
    }
    if (band) band.remove();
    band = null;
    chunk = '';
    if (!on) return true;
    const video = players().find((m) => !m.paused);
    if (!video || !video.captureStream || !window.MediaRecorder) return false;
    const tracks = video.captureStream().getAudioTracks();
    if (!tracks.length) return false;
    const stream = new MediaStream(tracks);
    const state = { stop: false, rec: null };
    // Each piece is a complete file, so the recorder is restarted every few seconds.
    const record = () => {
      if (state.stop) return;
      const rec = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      state.rec = rec;
      const parts = [];
      rec.ondataavailable = (e) => parts.push(e.data);
      rec.onstop = () => {
        if (state.stop) return;
        const file = new FileReader();
        file.onload = () => { chunk = String(file.result).split(',')[1] || ''; };
        file.readAsDataURL(new Blob(parts, { type: 'audio/webm' }));
        record();
      };
      rec.start();
      setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, 5000);
    };
    recording = state;
    record();
    return true;
  };
  const takeAudio = () => {
    const out = chunk;
    chunk = '';
    return out;
  };
  const caption = (text) => {
    if (!band) {
      band = make('div', 'position: fixed; left: 10%; right: 10%; bottom: 6%; z-index: 2147483647; padding: 8px 14px; border-radius: 8px; background: rgba(0,0,0,.78); color: #fff; font: 18px/1.4 Segoe UI, sans-serif; text-align: center; pointer-events: none;');
      band.setAttribute('data-kz-caption', '');
      mount(band);
    }
    band.textContent = text;
  };

  // ───────────── product facts for the comparison board ─────────────
  const facts = () => {
    const meta = (k) => {
      const el = doc.querySelector('meta[property="' + k + '"], meta[name="' + k + '"], meta[itemprop="' + k + '"]');
      return el ? clean(el.getAttribute('content')) : '';
    };
    let name = '';
    let price = '';
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const queue = [JSON.parse(s.textContent)];
        while (queue.length) {
          const node = queue.shift();
          if (Array.isArray(node)) queue.push(...node);
          else if (node && typeof node === 'object') {
            if (node['@type'] === 'Product') name = name || clean(node.name);
            if (node.price !== undefined || node.lowPrice !== undefined) price = price || clean((node.price ?? node.lowPrice) + ' ' + (node.priceCurrency || ''));
            queue.push(...Object.values(node));
          }
        }
      } catch (_) { /* not our data */ }
    }
    price = price || clean(meta('product:price:amount') + ' ' + meta('product:price:currency')) || meta('price');
    if (!price) {
      const el = doc.querySelector('[itemprop="price"], [class*="price" i]');
      price = el ? clean(el.getAttribute('content') || el.textContent).slice(0, 40) : '';
    }
    const specs = [];
    for (const row of doc.querySelectorAll('table tr, dl > div')) {
      const cells = row.querySelectorAll('th, td, dt, dd');
      if (cells.length !== 2) continue;
      const key = clean(cells[0].textContent);
      const value = clean(cells[1].textContent);
      if (key && value && key.length < 60 && value.length < 120 && specs.length < 30) specs.push([key, value]);
    }
    return { url: location.href, title: name || meta('og:title') || doc.title, price, specs };
  };

  const api = Object.freeze({
    applyPrefs, hideLast, reader, paragraphs, insertTranslations, clearTranslations, fingerprints, highlightNew,
    toc, radar, markSelection, ruler, cinema, warm, cleanPrint, bubble, closeBubble,
    restoreForm, fillIdentity, media, control, frame, player, float, unsaved, captions, takeAudio, caption, facts, watchTarget,
    selection: () => String(getSelection()).slice(0, 5000),
  });
  Object.defineProperty(window, '__kz', { value: api });

  applyPrefs(prefs);
  warm(cfg.warm);
}
