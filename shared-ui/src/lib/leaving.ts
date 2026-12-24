// A panel or dialog goes the way it came. What is shown leaving is a copy: the real one is already
// gone, so nothing waits for the motion, and a lock clears the screen at once.

import { useLayoutEffect, type RefObject } from 'react';
import { calm } from './theme';

/** A larger one would cost more to copy than its way out is worth. */
const MOST = 600;

export function useLeaving(ref: RefObject<HTMLElement | null>, how: 'drawer' | 'dialog', stays: () => boolean): void {
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      const parent = document.body;
      if (!el || typeof el.animate !== 'function' || calm() || !stays() || el.getElementsByTagName('*').length > MOST) return;
      const { left, top, width, height } = el.getBoundingClientRect();
      const copy = el.cloneNode(true) as HTMLElement;
      // Only a picture of it: found by no reader, script or test, and out of the way of the pointer.
      for (const part of [copy, ...copy.querySelectorAll('*')]) for (const name of ['id', 'role', 'data-testid', 'aria-label', 'aria-modal', 'name']) part.removeAttribute(name);
      copy.setAttribute('aria-hidden', 'true');
      copy.setAttribute('inert', '');
      Object.assign(copy.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, right: 'auto', bottom: 'auto', margin: '0', zIndex: '54', pointerEvents: 'none', animation: 'none' });
      parent.append(copy);
      const style = getComputedStyle(document.documentElement);
      const [pace, far] = ['--kz-pace', '--kz-far'].map((name) => Number.parseFloat(style.getPropertyValue(name)) || 0) as [number, number];
      const way = how === 'drawer' ? `translateX(${18 * far}px)` : `translateY(${4 * far}px) scale(${1 - 0.015 * far})`;
      const gone = copy.animate([{ opacity: 1 }, { opacity: 0, transform: way }], { duration: 130 * (pace || 1), easing: 'cubic-bezier(0.4, 0, 1, 1)' });
      gone.onfinish = gone.oncancel = () => copy.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
