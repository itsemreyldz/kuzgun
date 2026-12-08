// The words of a page, or of what the reader has selected, for flashcards.
(() => {
  const picked = String(getSelection() || '').trim();
  const root = document.querySelector('article') || document.querySelector('main') || document.body;
  const text = picked.length > 40 ? picked : (root.innerText ?? root.textContent ?? '');
  return { url: location.href, title: document.title, selected: picked.length > 40, text: text.slice(0, 20000) };
})()
