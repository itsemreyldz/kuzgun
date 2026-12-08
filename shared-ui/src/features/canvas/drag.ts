// One drag gesture: reports how far the pointer is from where it was pressed.

import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { panes } from '../../lib/panes';

const STEP = 20;

/** Follow the pointer; native pages are hidden while it moves, or they would swallow it. */
export function drag(start: ReactPointerEvent, move: (dx: number, dy: number) => void): void {
  if (start.button !== 0) return;
  start.stopPropagation();
  const el = start.currentTarget;
  const from = { x: start.clientX, y: start.clientY };
  el.setPointerCapture?.(start.pointerId);
  const onMove = (e: Event) => {
    const p = e as PointerEvent;
    panes.suspend('canvas-drag', true);
    move(p.clientX - from.x, p.clientY - from.y);
  };
  const stop = () => {
    for (const [name, listener] of heard) el.removeEventListener(name, listener);
    panes.suspend('canvas-drag', false);
  };
  const heard: [string, (e: Event) => void][] = [
    ['pointermove', onMove],
    ['pointerup', stop],
    ['pointercancel', stop],
    ['lostpointercapture', stop],
  ];
  for (const [name, listener] of heard) el.addEventListener(name, listener);
}

/** The same with the arrow keys, one step at a time. */
export function arrows(event: KeyboardEvent, move: (dx: number, dy: number) => void): void {
  const by: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] };
  const step = by[event.key];
  if (!step || event.target !== event.currentTarget) return;
  event.preventDefault();
  move(...step);
}
