/** One listener for every `.kz-spot` element: tell the hovered one where the pointer is. */
export function installSpotlight(doc: Document = document): () => void {
  const move = (e: PointerEvent) => {
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>('.kz-spot') : null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  doc.addEventListener('pointermove', move, { passive: true });
  return () => doc.removeEventListener('pointermove', move);
}
