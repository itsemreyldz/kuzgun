// Coming back to a list of KUZGUN's own: the search, the filter, how far it was scrolled and the row that was used are
// as they were left. Held in memory only, for one opening of the vault and a short while; web pages are never touched.

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { memo } from '../store/memo';
import { motionNow } from './moves';

/** After this long somebody who opens a list is not coming back to it. */
const LATELY = 10 * 60_000;

interface Place {
  epoch: number;
  left: number;
  top: number;
  /** The row last used, which one it was in the list, and which of its keys. */
  row: { id: string; index: number; key: number } | null;
  fields: Record<string, unknown>;
}

const places = new Map<string, Place>();

function placeOf(list: string): Place {
  const known = places.get(list);
  if (known && known.epoch === memo.vaultEpoch && (!known.left || Date.now() - known.left < LATELY)) return known;
  const fresh: Place = { epoch: memo.vaultEpoch, left: 0, top: 0, row: null, fields: {} };
  places.set(list, fresh);
  return fresh;
}

/** A lock, a panic or another profile: nothing of the lists stays in memory. */
export const forgetPlaces = () => places.clear();

/** A piece of state that is still there when the list is opened again. */
export function useKept<T>(list: string, field: string, initial: T): [T, (value: T) => void] {
  const [value, set] = useState<T>(() => (placeOf(list).fields[field] as T | undefined) ?? initial);
  return [
    value,
    (next) => {
      placeOf(list).fields[field] = next;
      set(next);
    },
  ];
}

const KEYS = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)';
const rowsOf = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>('[data-row]')];

/** One light over a row, once. */
export function trace(row: HTMLElement): void {
  if (!motionNow.trace) return;
  row.classList.remove('kz-trace');
  void row.offsetWidth;
  row.classList.add('kz-trace');
  row.addEventListener('animationend', () => row.classList.remove('kz-trace'), { once: true });
}

/** Bring a row into sight, give it the keyboard and show with a light which one it is. */
export function showRow(row: HTMLElement, key = 0, block: ScrollLogicalPosition = 'nearest'): void {
  row.scrollIntoView?.({ block });
  const keys = [...row.querySelectorAll<HTMLElement>(KEYS)];
  (keys[key] ?? keys[0])?.focus({ preventScroll: true });
  trace(row);
}

/** `box` scrolls and holds the `[data-row]`s. */
export function useReturn(list: string, box: RefObject<HTMLElement | null>): void {
  const alive = useRef(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    alive.current = true;
    const place = placeOf(list);
    const { top, row } = place;
    el.scrollTop = top;
    if (row && place.left) {
      // After the window around the list has put the keyboard on its search field.
      setTimeout(() => {
        if (!alive.current) return;
        const rows = rowsOf(el);
        // One that is gone leaves its place to its neighbour.
        const target = rows.find((r) => r.dataset.row === row.id) ?? rows[Math.min(row.index, rows.length - 1)];
        if (target) showRow(target, target.dataset.row === row.id ? row.key : 0);
      });
    }
    place.row = null;
    const used = (e: Event) => {
      const at = (e.target as Element).closest<HTMLElement>('[data-row]');
      if (!at) return;
      const key = [...at.querySelectorAll<HTMLElement>(KEYS)].findIndex((k) => k.contains(e.target as Node));
      placeOf(list).row = { id: at.dataset.row!, index: rowsOf(el).indexOf(at), key: Math.max(0, key) };
    };
    const scrolled = () => {
      placeOf(list).top = el.scrollTop;
    };
    el.addEventListener('click', used, true);
    el.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      alive.current = false;
      el.removeEventListener('click', used, true);
      el.removeEventListener('scroll', scrolled);
    };
  }, [list, box]);
  useEffect(
    () => () => {
      const place = places.get(list);
      if (place) place.left = Date.now();
    },
    [list],
  );
}
