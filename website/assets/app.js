// The parts of the site that answer the visitor. Everything can be read without this file.
const $ = (selector, from = document) => from.querySelector(selector);
const all = (selector, from = document) => [...from.querySelectorAll(selector)];
const look = window.kzLook;

// Light and dark.
const button = $('[data-theme-switch]');
const name = () => {
  const next = look.current() === 'dark' ? 'light' : 'dark';
  button.setAttribute('aria-label', button.dataset[next]);
  button.title = button.dataset[next];
};
button.hidden = false;
button.addEventListener('click', () => look.set(look.current() === 'dark' ? 'light' : 'dark'));
addEventListener('look', name);
name();

// The other language opens at the same section.
const language = $('[data-language]');
language.addEventListener('click', () => {
  const passed = all('main > section').filter((s) => s.getBoundingClientRect().top < innerHeight / 2);
  const at = passed.length;
  const id = passed.at(-1)?.id;
  if (at > 1) language.hash = id || `bolum-${at}`;
});
const numbered = /^#bolum-(\d+)$/.exec(location.hash);
if (numbered) all('main > section')[numbered[1] - 1]?.scrollIntoView();

// The menu of small screens closes once it was used.
const menu = $('.menu');
menu.addEventListener('click', (e) => e.target.closest('a') && menu.removeAttribute('open'));
menu.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !menu.open) return;
  menu.open = false;
  $('summary', menu).focus();
});
document.addEventListener('click', (e) => menu.contains(e.target) || menu.removeAttribute('open'));

// Light beside dark: one line between two pictures.
const compare = $('[data-compare]');
if (compare) {
  const range = $('input', compare);
  range.hidden = false;
  range.addEventListener('input', () => compare.style.setProperty('--at', `${range.value}%`));
}

// Themes and atmospheres on one picture.
const wardrobe = $('[data-wardrobe]');
if (wardrobe) {
  const view = $('[data-wardrobe-view]');
  const caption = $('[data-wardrobe-name]');
  let turn = 0;
  const show = async () => {
    const { dataset } = $('input:checked', wardrobe);
    const mine = ++turn;
    const next = new Image();
    next.src = dataset.scene ? dataset[look.current()] : dataset.src;
    await next.decode().catch(() => {});
    // A slower picture never replaces the one chosen after it.
    if (mine !== turn) return;
    view.src = next.src;
    view.alt = caption.textContent = dataset.alt;
  };
  wardrobe.hidden = false;
  wardrobe.addEventListener('change', show);
  addEventListener('look', () => $('input:checked', wardrobe).dataset.scene && show());
}

// The gallery, one picture at a time.
const viewer = $('[data-viewer]');
if (viewer) {
  const links = all('[data-zoom]');
  const picture = $('img', viewer);
  let at = 0;
  const show = (index) => {
    at = (index + links.length) % links.length;
    const link = links[at];
    picture.src = link.dataset[look.current()];
    picture.alt = $('img', link).alt;
    $('figcaption', viewer).textContent = link.nextElementSibling.textContent;
    $('[data-count]', viewer).textContent = `${at + 1} / ${links.length}`;
  };
  links.forEach((link, i) =>
    link.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      show(i);
      viewer.showModal();
    }),
  );
  viewer.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) show(at + Number(step.dataset.step));
    else if (e.target.closest('[data-close]') || e.target === viewer) viewer.close();
  });
  viewer.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(at - 1);
    if (e.key === 'ArrowRight') show(at + 1);
  });
  viewer.addEventListener('close', () => links[at].focus());
  let from = null;
  picture.addEventListener('pointerdown', (e) => (from = e.clientX));
  picture.addEventListener('pointerup', (e) => {
    const moved = from === null ? 0 : e.clientX - from;
    from = null;
    if (Math.abs(moved) > 40) show(at + (moved < 0 ? 1 : -1));
  });
  picture.addEventListener('dragstart', (e) => e.preventDefault());
}
