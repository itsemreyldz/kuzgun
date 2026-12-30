import { useLayoutEffect, useRef, type RefObject } from 'react';
import { DROP_EASE, EASE, motionNow } from './moves';
import { calm } from './theme';

/** The balanced time of a slide, in ms. */
const SLIDE = 180;

/** Until when the tabs are on their way to new places: a press meanwhile may hit one that was not there a moment ago. */
let slidingUntil = 0;
/** The slide each element is on. A second one beside it takes both from the compositor, and the page draws every picture of them itself. */
const under = new WeakMap<HTMLElement, Animation>();
export const tabsSliding = () => performance.now() < slidingUntil;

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

/** Where a child stands in the row or the column: neither a scrolled strip nor a slide under way is in it. */
function placeIn(box: HTMLElement, el: HTMLElement): [x: number, y: number] {
  const own = el.offsetParent === box;
  return [el.offsetLeft - (own ? 0 : box.offsetLeft), el.offsetTop - (own ? 0 : box.offsetTop)];
}

/** How long the row is. `scrollWidth` would count a tab that is only passing outside it. */
export function rowLength(box: HTMLElement): number {
  const last = box.lastElementChild as HTMLElement | null;
  return last ? placeIn(box, last)[0] + last.offsetWidth : 0;
}

/**
 * Scroll the strip as little as shows the whole of the child. The engine's own `scrollIntoView` follows the picture: a row in which every tab had room was scrolled
 * after one that was still sliding, and cut back in each frame until it stood.
 */
export function showIn(box: HTMLElement, el: HTMLElement): void {
  const near = (at: number, size: number, from: number, room: number) => (at < from ? at : Math.max(from, Math.min(at, at + size - room)));
  const [x, y] = placeIn(box, el);
  const [left, top] = [near(x, el.offsetWidth, box.scrollLeft, box.clientWidth), near(y, el.offsetHeight, box.scrollTop, box.clientHeight)];
  if (left !== box.scrollLeft) box.scrollLeft = left;
  if (top !== box.scrollTop) box.scrollTop = top;
}

/** Whether any of it stands inside the box, in a row or in a column. */
const within = (p: Place, box: DOMRect) => p.x <= box.right && p.x + p.w >= box.left && p.y <= box.bottom && p.y + p.h >= box.top;

/**
 * Slide `[data-flip]` children to their new place after a reorder or a close. `dragged`: the one the hand just let go of. Only what changed its place and can be seen
 * moves: every running slide is styled again in each drawn frame, and with forty tabs most stand outside the strip.
 */
export function useFlip(ref: RefObject<HTMLElement | null>, dragged?: RefObject<string | null>): void {
  const seen = useRef(new Map<string, Place>());
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    if (calm() || !motionNow.tabs) {
      seen.current.clear();
      return;
    }
    const next = new Map<string, Place>();
    const view = box.getBoundingClientRect();
    for (const el of box.querySelectorAll<HTMLElement>('[data-flip]')) {
      const [inX, inY] = placeIn(box, el);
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
    const duration = SLIDE * motionNow.pace;
    // Only what the hand let go of may swing into its place; its neighbours make room without a word.
    const swings = motionNow.spring > 0 ? dragged?.current : null;
    for (const [el, dx, dy] of slides) {
      under.get(el)?.cancel();
      const slide = el.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration, easing: el.dataset.flip === swings ? DROP_EASE(motionNow.spring) : EASE });
      if (slide) under.set(el, slide);
    }
    if (dragged) dragged.current = null;
    // A closed tab is gone at once: no picture of its name stays behind.
    if (slides.length && [...seen.current.keys()].some((id) => !next.has(id))) slidingUntil = performance.now() + duration;
    seen.current = next;
  });
}
