// Undo and redo. Drawings share their unchanged parts, so a step costs only what it changed.

import type { Doc } from './model';

export const STEPS = 100;

export interface History<T = Doc> {
  past: T[];
  now: T;
  next: T[];
  /** What the last step was, while more of the same may still join it. */
  tag: string | null;
  /** The drawing as it was last saved. */
  saved: T;
}

export const start = <T = Doc>(doc: T): History<T> => ({ past: [], now: doc, next: [], tag: null, saved: doc });

/** A new step; steps with the same tag in a row (typing, a slider) are one. */
export function push<T>(h: History<T>, doc: T, tag: string | null = null): History<T> {
  if (doc === h.now) return h;
  if (tag && tag === h.tag) return { ...h, now: doc, next: [] };
  return { ...h, past: [...h.past, h.now].slice(-STEPS), now: doc, next: [], tag };
}

export const seal = <T>(h: History<T>): History<T> => (h.tag ? { ...h, tag: null } : h);
export const undo = <T>(h: History<T>): History<T> => (h.past.length ? { ...h, past: h.past.slice(0, -1), now: h.past.at(-1)!, next: [h.now, ...h.next], tag: null } : h);
export const redo = <T>(h: History<T>): History<T> => (h.next.length ? { ...h, past: [...h.past, h.now], now: h.next[0]!, next: h.next.slice(1), tag: null } : h);
export const isDirty = <T>(h: History<T>) => h.now !== h.saved;
