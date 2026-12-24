// A small window of its own is made as tall as what it holds, now and whenever that changes.

import { useEffect, type RefObject } from 'react';

/** `on`: changes when the content appears for the first time. `tell` has to stay the same function. */
export function useFit(content: RefObject<HTMLElement | null>, tell: (height: number) => Promise<unknown>, on?: unknown): void {
  useEffect(() => {
    const el = content.current;
    if (!el) return;
    let last = 0;
    const fit = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height > 0 && height !== last) {
        last = height;
        void tell(height);
      }
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [content, tell, on]);
}
