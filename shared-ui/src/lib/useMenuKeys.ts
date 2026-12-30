import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';

/** Both menu hosts replace the parent list with its submenu. Remember the opener by index. */
export function useMenuKeys(
  box: RefObject<HTMLDivElement | null>,
  sub: unknown,
  back: () => void,
  close?: () => void,
) {
  const parent = useRef<number | null>(null);
  const buttons = () => Array.from(box.current?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []);

  useLayoutEffect(() => {
    const all = buttons();
    const index = sub ? 1 : parent.current ?? 0;
    (all[index] ?? all[0])?.focus();
    if (!sub) parent.current = null;
  }, [box, sub]);

  const remember = (button: HTMLButtonElement) => {
    parent.current = buttons().indexOf(button);
  };

  function onKey(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (sub && (e.key === 'ArrowLeft' || e.key === 'Escape')) back();
    else if (close && (e.key === 'Escape' || e.key === 'Tab')) close();
    else if (e.target instanceof HTMLInputElement) return;
    else if (e.key === 'ArrowRight' && e.target instanceof HTMLButtonElement && e.target.getAttribute('aria-haspopup') === 'menu') {
      e.target.click();
    } else {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const all = buttons();
      if (!all.length) return;
      const index = all.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : index + (e.key === 'ArrowDown' ? 1 : -1);
      all[(next + all.length) % all.length]?.focus();
    }
    e.preventDefault();
    e.stopPropagation();
  }
  return { onKey, remember };
}

/** A list that changes under a resting pointer also reports a move, of no distance: that is nobody's choice. */
export const handMoved = (e: { movementX: number; movementY: number }): boolean => e.movementX !== 0 || e.movementY !== 0;
