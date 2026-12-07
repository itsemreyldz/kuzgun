(function kuzgunCardFill(card) {
  'use strict';
  // Fills a payment form on the user's request. The security code is never stored, so it is never filled.
  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if (!secure) return 'insecure';
  const visible = (el) => !el.disabled && !el.readOnly && el.getClientRects().length > 0;
  const fields = [...document.querySelectorAll('input, select')].filter(visible);
  const describe = (el) => [el.name, el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label')].join(' ').toLowerCase();
  const find = (token, pattern) =>
    fields.find((el) => (el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/).includes(token)) ||
    fields.find((el) => pattern.test(describe(el)));
  const put = (el, value) => {
    if (!el) return false;
    if (el.tagName === 'SELECT') {
      const option = [...el.options].find((o) => o.value === value || o.value === String(Number(value)) || o.text.trim() === value);
      if (!option) return false;
      el.value = option.value;
    } else {
      const proto = Object.getPrototypeOf(el);
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  const number = find('cc-number', /card.?num|cardno|cc.?num|kart.?no|kart.?numara/);
  if (!put(number, card.number)) return 'no_form';
  put(find('cc-name', /card.?holder|name.?on.?card|kart.?sahibi|karttaki/), card.holder);
  const month = String(card.exp_month).padStart(2, '0');
  const year = String(card.exp_year);
  const both = find('cc-exp', /exp.?date|expiry$|son.?kullanma(?!.*(ay|yıl))|mm.?\/.?y/);
  if (!put(both, `${month}/${year.slice(2)}`)) {
    put(find('cc-exp-month', /exp.?month|\bmonth\b|\bay\b/), month);
    const yearField = find('cc-exp-year', /exp.?year|\byear\b|\byıl\b|\byil\b/);
    if (!put(yearField, year)) put(yearField, year.slice(2));
  }
  return 'ok';
})
