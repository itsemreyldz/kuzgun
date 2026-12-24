/** One listener for every `.kz-spot` element: tell the hovered one where the pointer is. */
export function installSpotlight(doc: Document = document): () => void {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const paused = () => reduced?.matches || doc.documentElement.dataset.effects === 'off';
  let pending: PointerEvent | undefined;
  let frame: number | undefined;
  const paint = () => {
    const e = pending;
    pending = undefined;
    frame = undefined;
    if (!e || paused() || !(e.target instanceof Element)) return;
    const el = e.target.closest<HTMLElement>('.kz-spot');
    if (!el?.isConnected || el.matches(':disabled')) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  const move = (e: PointerEvent) => {
    if (paused() || e.pointerType === 'touch') return;
    pending = e;
    frame ??= requestAnimationFrame(paint);
  };
  doc.addEventListener('pointermove', move, { passive: true });
  return () => {
    doc.removeEventListener('pointermove', move);
    if (frame !== undefined) cancelAnimationFrame(frame);
    pending = undefined;
  };
}
