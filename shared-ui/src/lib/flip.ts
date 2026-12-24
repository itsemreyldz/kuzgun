import { useLayoutEffect, useRef, type RefObject } from 'react';
import { calm } from './theme';

const SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** Slide `[data-flip]` children to their new place after a reorder or a close. */
/** A closed tab shrinks away where it was: a lifeless copy, gone after the animation. */
function leave(old: Place): void {
  if (old.el.hasAttribute('data-private')) return;
  const ghost = old.el.cloneNode(true) as HTMLElement;
  for (const node of [ghost, ...ghost.querySelectorAll<HTMLElement>('*')]) {
    for (const name of ['role', 'data-flip', 'data-tab', 'aria-label', 'aria-selected', 'title']) node.removeAttribute(name);
  }
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('inert', '');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${old.x}px`,
    top: `${old.y}px`,
    width: `${old.w}px`,
    height: `${old.h}px`,
    margin: '0',
    pointerEvents: 'none',
    zIndex: '30',
  });
  document.body.append(ghost);
  const gone = ghost.animate?.([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.9)' }], { duration: 180, easing: SPRING });
  if (gone) gone.onfinish = gone.oncancel = () => ghost.remove();
  else ghost.remove();
}

interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
  el: HTMLElement;
}

export function useFlip(ref: RefObject<HTMLElement | null>): void {
  const seen = useRef(new Map<string, Place>());
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    if (calm()) {
      seen.current.clear();
      return;
    }
    const next = new Map<string, Place>();
    for (const el of box.querySelectorAll<HTMLElement>('[data-flip]')) {
      const { x, y, width: w, height: h } = el.getBoundingClientRect();
      next.set(el.dataset.flip!, { x, y, w, h, el });
    }
    // Finish layout reads before scheduling any compositor work.
    for (const [id, { x, y, el }] of next) {
      const old = seen.current.get(id);
      if (old && (old.x !== x || old.y !== y)) {
        el.animate?.([{ transform: `translate(${old.x - x}px, ${old.y - y}px)` }, { transform: 'none' }], { duration: 260, easing: SPRING });
      }
    }
    // Only a single close is animated; switching spaces replaces the whole strip.
    const closed = [...seen.current].filter(([id]) => !next.has(id));
    if (closed.length === 1) leave(closed[0]![1]);
    seen.current = next;
  });
}
