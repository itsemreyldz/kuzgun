// Runs before the first paint: puts back the look the visitor chose here. Without a choice the page follows the system.
(() => {
  const root = document.documentElement;
  let chosen = null;
  try {
    chosen = localStorage.getItem('look');
  } catch {
    // Storage may be closed; the page then follows the system.
  }
  const system = matchMedia('(prefers-color-scheme: dark)');
  const current = () => chosen ?? (system.matches ? 'dark' : 'light');
  /** Pictures wear the look of the page, not only that of the system. */
  const dress = (source) => {
    source.media = !chosen ? '(prefers-color-scheme: dark)' : chosen === 'dark' ? 'all' : 'not all';
  };
  const apply = () => {
    if (chosen) root.dataset.theme = chosen;
    document.querySelectorAll('source[data-look]').forEach(dress);
  };
  if (chosen !== 'light' && chosen !== 'dark') chosen = null;
  root.classList.add('js');
  apply();
  if (chosen) {
    // The parser is still at work: each picture is dressed as it arrives, before it is fetched twice.
    const watch = new MutationObserver((changes) => {
      for (const { addedNodes } of changes) for (const n of addedNodes) if (n.nodeName === 'SOURCE') dress(n);
    });
    watch.observe(root, { childList: true, subtree: true });
    addEventListener('DOMContentLoaded', () => watch.disconnect());
  }
  window.kzLook = {
    current,
    set(look) {
      chosen = look;
      try {
        localStorage.setItem('look', look);
      } catch {
        // The choice then lasts as long as the page.
      }
      apply();
      dispatchEvent(new Event('look'));
    },
  };
  system.addEventListener('change', () => dispatchEvent(new Event('look')));
})();
