import { useEffect, useRef, useState, type DragEvent } from 'react';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';

type Side = 'left' | 'right';
/** How long a tab is held at an edge before the edge answers: passing over it on the way elsewhere means nothing. */
export const HOLD_MS = 350;
/** The part of the page area that counts as its edge. */
const EDGE = 0.22;

/** A tab held at the left or right edge of the page area opens beside the page there. Anywhere else, and with Esc, nothing happens. */
export function DropZones() {
  const dragging = useUI((s) => s.dragTab);
  const [side, setSide] = useState<Side | null>(null);
  const timer = useRef(0);
  const near = useRef<Side | null>(null);
  const reach = (to: Side | null) => {
    if (to === near.current) return;
    near.current = to;
    clearTimeout(timer.current);
    setSide(null);
    if (to) timer.current = window.setTimeout(() => setSide(to), HOLD_MS);
  };
  useEffect(() => () => reach(null), [dragging]);
  if (!dragging) return null;
  const over = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const at = (e.clientX - box.left) / Math.max(1, box.width);
    reach(at < EDGE ? 'left' : at > 1 - EDGE ? 'right' : null);
  };
  return (
    <div
      className="absolute inset-0 z-30"
      data-testid="drop-zones"
      data-side={side ?? undefined}
      onDragOver={over}
      onDragLeave={() => reach(null)}
      onDrop={(e) => {
        e.preventDefault();
        if (side) useUI.getState().splitWith(dragging, side);
        useUI.getState().setDragTab(null);
      }}
    >
      {(['left', 'right'] as const).map((edge) => (
        <div
          key={edge}
          className={`pointer-events-none absolute inset-y-2 grid place-items-center rounded-lg border-2 text-[13px] ${edge === 'left' ? 'left-2' : 'right-2'} ${
            side === edge ? 'w-[calc(50%-12px)] border-accent bg-accent/10 text-ink' : 'w-1.5 border-line-strong text-ink-dim'
          }`}
        >
          {side === edge && <span className="rounded-md bg-surface px-3 py-1.5 font-medium">{edge === 'left' ? tx('Solda aç') : tx('Sağda aç')}</span>}
        </div>
      ))}
    </div>
  );
}
