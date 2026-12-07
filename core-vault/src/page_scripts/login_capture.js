// Run by the shell only when the user presses "Bu sayfadaki girişi kaydet".
// Returns what is typed into the page's sign-in fields, or null.
(function kuzgunCapture() {
  const filled = [...document.querySelectorAll('input[type="password"]')].filter((el) => el.value);
  if (!filled.length) return null;
  // On a change-password form the new password comes after the old one.
  const password = filled[filled.length - 1];
  const name = [...(password.form || document).querySelectorAll('input')]
    .filter((el) => ['', 'text', 'email', 'tel'].includes((el.getAttribute('type') || '').toLowerCase()) && el.value)
    .filter((el) => el.compareDocumentPosition(filled[0]) & Node.DOCUMENT_POSITION_FOLLOWING)
    .pop();
  return { username: name ? name.value : '', password: password.value, title: document.title };
});
