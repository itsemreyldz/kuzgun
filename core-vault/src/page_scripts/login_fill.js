// Run by the shell only when the user presses "Doldur" for a saved login.
// The shell has already matched the page's origin; this checks it again.
(function kuzgunFill(login) {
  if (location.origin !== login.origin) return 'origin';
  const usable = (el) => {
    if (el.disabled || el.readOnly) return false;
    for (let node = el; node instanceof Element; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hidden || style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  };
  const isName = (el) => ['', 'text', 'email', 'tel'].includes((el.getAttribute('type') || '').toLowerCase()) && usable(el);
  const password = [...document.querySelectorAll('input[type="password"]')].find(usable);
  const names = [...((password && password.form) || document).querySelectorAll('input')].filter(isName);
  // Next to a password: the last name field before it. Alone (two-step sign-in): only a field that says what it is.
  const user = password
    ? names.filter((el) => el.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING).pop()
    : names.find((el) => el.type === 'email' || /user|e-?mail|login|kullanici|eposta/i.test(el.name + ' ' + el.id + ' ' + el.autocomplete));
  const set = (el, value) => {
    // The prototype setter also reaches frameworks that wrap the element's own.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  if (user && login.username) set(user, login.username);
  if (password) set(password, login.password);
  return password ? 'ok' : user && login.username ? 'user_only' : 'no_form';
});
