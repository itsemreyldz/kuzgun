import { useLayoutEffect, useRef, type RefObject } from 'react';
import { calm } from './theme';

const SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';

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
  /** Where it stands on the screen. */
  x: number;
  y: number;
  /** Where it stands among its neighbours: neither a scrolled strip nor a slide under way is in these. */
  inX: number;
  inY: number;
  w: number;
  h: number;
  el: HTMLElement;
}

/** Whether any of it stands inside the box, in a row or in a column. */
const within = (p: Place, box: DOMRect) => p.x <= box.right && p.x + p.w >= box.left && p.y <= box.bottom && p.y + p.h >= box.top;

/**
 * Slide `[data-flip]` children to their new place after a reorder or a close. Only what changed its place and can be seen
 * moves: every running slide is styled again in each drawn frame, and with forty tabs most stand outside the strip.
 */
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
    const view = box.getBoundingClientRect();
    for (const el of box.querySelectorAll<HTMLElement>('[data-flip]')) {
      const own = el.offsetParent === box;
      const [inX, inY] = [el.offsetLeft - (own ? 0 : box.offsetLeft), el.offsetTop - (own ? 0 : box.offsetTop)];
      next.set(el.dataset.flip!, { x: view.x - box.scrollLeft + inX, y: view.y - box.scrollTop + inY, inX, inY, w: el.offsetWidth, h: el.offsetHeight, el });
    }
    // Finish layout reads before scheduling any compositor work.
    const slides: [HTMLElement, number, number][] = [];
    for (const [id, now] of next) {
      const old = seen.current.get(id);
      if (!old || (old.inX === now.inX && old.inY === now.inY) || !(within(old, view) || within(now, view))) continue;
      // One that is still sliding goes on from where the eye has it.
      const drawn = now.el.getBoundingClientRect();
      slides.push([now.el, old.inX - now.inX + Math.round(drawn.x - now.x), old.inY - now.inY + Math.round(drawn.y - now.y)]);
    }
    for (const [el, dx, dy] of slides) el.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 260, easing: SPRING });
    // Only a single close is animated; switching spaces replaces the whole strip.
    const closed = [...seen.current].filter(([id]) => !next.has(id));
    if (closed.length === 1 && within(closed[0]![1], view)) leave(closed[0]![1]);
    seen.current = next;
  });
}
