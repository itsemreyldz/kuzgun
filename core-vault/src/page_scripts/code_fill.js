// Write a one-time code into the page's code box, only on the expected origin.
(function kuzgunCode(job) {
  if (location.origin !== job.origin) return 'origin';
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  const set = (el, value) => {
    el.focus();
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const inputs = [...document.querySelectorAll('input')].filter((el) => {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return /^(text|tel|number|password)$/.test(type) && !el.disabled && !el.readOnly && el.getClientRects().length > 0;
  });
  const hints = (el) =>
    [el.getAttribute('autocomplete'), el.name, el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.labels && el.labels[0] && el.labels[0].textContent].join(' ');
  const named = (el) =>
    /otp|totp|2fa|two.?factor|verif|do[gğ]rulama|\bkod|\bcode/i.test(hints(el)) && !/post|zip|promo|coupon|kupon|country|ulke/i.test(hints(el));
  const exact = inputs.find((el) => el.getAttribute('autocomplete') === 'one-time-code' && el.maxLength !== 1);
  if (exact) {
    set(exact, job.code);
    return 'ok';
  }
  // One box per digit.
  const boxes = inputs.filter((el) => el.maxLength === 1);
  if (boxes.length >= job.code.length) {
    boxes.slice(0, job.code.length).forEach((el, i) => set(el, job.code[i]));
    return 'ok';
  }
  const target = inputs.find((el) => el.getAttribute('type') !== 'password' && named(el));
  if (!target) return 'no_form';
  set(target, job.code);
  return 'ok';
});
