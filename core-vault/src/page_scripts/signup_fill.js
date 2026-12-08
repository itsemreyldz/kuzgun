// Run by the shell only when the user asks for an alias on a sign-up form.
// With an empty address it only looks: it answers the shortest password length
// the form allows (0 = no limit) without writing anything.
(function kuzgunSignup(job) {
  if (location.origin !== job.origin) return 'origin';
  const usable = (el) => {
    if (el.disabled || el.readOnly) return false;
    for (let node = el; node instanceof Element; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hidden || style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  };
  const isMail = (el) => {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'email') return usable(el);
    const says = [el.name, el.id, el.getAttribute('autocomplete'), el.getAttribute('placeholder')].join(' ');
    return type === 'text' && /e-?mail|e-?posta/i.test(says) && usable(el);
  };
  const first = [...document.querySelectorAll('input')].find(isMail);
  if (!first) return 'no_form';
  const inputs = [...(first.form || document).querySelectorAll('input')];
  const mails = inputs.filter(isMail);
  // A box that asks for the password one already has is not a new one.
  const passwords = inputs.filter(
    (el) => el.type === 'password' && el.getAttribute('autocomplete') !== 'current-password' && usable(el),
  );
  if (!job.address) {
    const limits = passwords.map((el) => el.maxLength).filter((n) => n > 0);
    return limits.length ? Math.min(...limits) : 0;
  }
  const set = (el, value) => {
    // The prototype setter also reaches frameworks that wrap the element's own.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  mails.forEach((el) => set(el, job.address));
  passwords.forEach((el) => set(el, job.password));
  return passwords.length ? 'ok' : 'mail_only';
});
