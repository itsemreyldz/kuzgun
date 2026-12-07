import { useLayoutEffect, useRef, type RefObject } from 'react';

const SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** Slide `[data-flip]` children to their new place after a reorder or a close. */
export function useFlip(ref: RefObject<HTMLElement | null>): void {
  const seen = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const calm =
      document.documentElement.dataset.effects === 'off' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const next = new Map<string, { x: number; y: number }>();
    for (const el of box.querySelectorAll<HTMLElement>('[data-flip]')) {
      const { x, y } = el.getBoundingClientRect();
      const old = seen.current.get(el.dataset.flip!);
      if (old && !calm && (old.x !== x || old.y !== y)) {
        el.animate?.([{ transform: `translate(${old.x - x}px, ${old.y - y}px)` }, { transform: 'none' }], { duration: 260, easing: SPRING });
      }
      next.set(el.dataset.flip!, { x, y });
    }
    seen.current = next;
  });
}
