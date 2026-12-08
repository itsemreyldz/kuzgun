// One request of the page agent, evaluated on demand. `read`, `tables`, `controls`
// and `pick` change nothing. `click` and `fill` run only after the user approved
// that very element, and refuse if it is no longer what was approved.
(function kuzgunAgent(op, args) {
  'use strict';
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const shown = (el) => {
    if (el.checkVisibility) return el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (n.hidden || s.display === 'none' || s.visibility === 'hidden') return false;
    }
    return true;
  };

  // Passwords, cards and one-time codes are neither listed nor filled.
  const SECRET = /pass|parola|şifre|sifre|cvv|cvc|card|kart|iban|otp/i;
  const secret = (el) => {
    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false;
    const auto = el.getAttribute('autocomplete') || '';
    return el.type === 'password' || /^cc-|password|one-time-code/.test(auto) || SECRET.test(`${el.name} ${el.id}`);
  };

  const kindOf = (el) => {
    if (el.tagName === 'A') return 'link';
    if (el.tagName === 'SELECT') return 'select';
    if (el.tagName === 'TEXTAREA') return 'field';
    if (el.tagName === 'INPUT') {
      if (/^(button|submit|reset|image)$/.test(el.type)) return 'button';
      return /^(checkbox|radio)$/.test(el.type) ? 'choice' : 'field';
    }
    return 'button';
  };

  const labelOf = (el) => {
    const kind = kindOf(el);
    const named = clean(el.getAttribute('aria-label'));
    if (named) return named.slice(0, 80);
    if (kind === 'field' || kind === 'select' || kind === 'choice') {
      const label = clean(el.labels?.[0]?.textContent);
      return (label || clean(el.getAttribute('placeholder')) || clean(el.getAttribute('title')) || clean(el.getAttribute('name'))).slice(0, 80);
    }
    const written = el.tagName === 'INPUT' ? el.value || el.alt : el.innerText || el.textContent;
    return clean(written || el.querySelector('img[alt]')?.alt || el.getAttribute('title')).slice(0, 80);
  };

  const pathOf = (el) => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
      if (n.id && document.querySelectorAll(`#${CSS.escape(n.id)}`).length === 1) {
        parts.unshift(`#${CSS.escape(n.id)}`);
        break;
      }
      const peers = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [n];
      parts.unshift(`${n.tagName.toLowerCase()}:nth-of-type(${peers.indexOf(n) + 1})`);
    }
    return parts.join(' > ');
  };

  const describe = (el) => {
    const kind = kindOf(el);
    const found = { path: pathOf(el), kind, label: labelOf(el), site: location.host };
    if (kind === 'link') found.href = el.href;
    return found;
  };

  if (op === 'read') {
    const root = document.querySelector('article, main, [role="main"]');
    const text = clean(root?.innerText ?? '').length > 400 ? root.innerText : (document.body?.innerText ?? document.body?.textContent ?? '');
    return {
      title: document.title,
      url: location.href,
      ready: document.readyState === 'complete',
      text: String(text).replace(/\n\s*\n+/g, '\n').slice(0, 12000),
    };
  }

  if (op === 'tables') {
    return [...document.querySelectorAll('table')]
      .filter(shown)
      .map((t) => ({
        caption: clean(t.caption?.textContent).slice(0, 200),
        rows: [...t.rows].slice(0, 50).map((r) => [...r.cells].slice(0, 12).map((c) => clean(c.textContent).slice(0, 200))),
      }))
      .filter((t) => t.rows.length > 1 && t.rows[0].length > 1)
      .slice(0, 6);
  }

  if (op === 'controls') {
    return [...document.querySelectorAll('a[href], button, input, select, textarea, [role="button"]')]
      .filter((el) => el.type !== 'hidden' && el.type !== 'file' && !el.disabled && !secret(el) && shown(el))
      .map(describe)
      .filter((c) => c.label)
      .slice(0, 80);
  }

  if (op === 'pick') {
    try {
      return [...document.querySelectorAll(String(args.selector))]
        .map((el) => clean(el.innerText || el.textContent).slice(0, 500))
        .filter(Boolean)
        .slice(0, 50);
    } catch {
      return [];
    }
  }

  // The element must still be the one the user was shown.
  let el = null;
  try {
    el = document.querySelector(String(args.path));
  } catch {
    el = null;
  }
  if (location.host !== args.site || !el || secret(el) || kindOf(el) !== args.kind || labelOf(el) !== args.label || (args.kind === 'link' && el.href !== args.href)) return 'changed';

  if (op === 'click') {
    el.click();
    return 'ok';
  }
  if (op === 'fill') {
    const value = String(args.value ?? '');
    if (args.kind === 'select') {
      const option = [...el.options].find((o) => o.value === value || clean(o.textContent) === value);
      if (!option) return 'no_option';
      el.value = option.value;
    } else if (args.kind === 'field') {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      // The prototype's setter, so that pages that track their fields notice.
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    } else {
      return 'changed';
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return 'ok';
  }
  return 'unknown';
});
