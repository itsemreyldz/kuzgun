import { tx } from '../lib/lang';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useUI } from '../store';
import { ActionIcon, isOn, isReady, runAction } from '../features/actions/run';
import { ACTIONS, DEFAULT_RING, known, nameOf } from '../lib/actionList';
import { clampCenter, OPEN_RING_EVENT, openRing, pickSegment, ringPositions, type Point } from '../lib/radial';
import { usePaneSuspend } from '../lib/panes';

/** Hold time before the ring opens: right button on desktop, finger on touch. */
export const HOLD_MS_MOUSE = 350;
export const HOLD_MS_TOUCH = 500;
const RADIUS = 104;
/** Fewer than this is not a ring. */
const MIN_RING = 3;
const DEAD_ZONE = 34;
const MOVE_CANCEL_PX = 10;
export { OPEN_RING_EVENT, openRing };

interface OpenState {
  center: Point;
  /** `hold`: release over a segment to choose. `sticky`: click / keyboard. */
  mode: 'hold' | 'sticky';
}

const isEditable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Surfaces with their own context menu (tabs). */
const hasOwnMenu = (t: EventTarget | null) => t instanceof Element && !!t.closest('[data-no-ring]');

export function RadialCommandRing() {
  const chosen = useUI((s) => s.vault?.data.settings.ring);
  // The names follow what is on.
  useUI((s) => s.xray);
  const list = known(chosen ?? []);
  const ids = list.length >= MIN_RING ? list : DEFAULT_RING;
  const [open, setOpen] = useState<OpenState | null>(null);
  const [hover, setHover] = useState(-1);
  const openRef = useRef<OpenState | null>(null);
  const hoverRef = useRef(-1);
  const timer = useRef<number | null>(null);
  const press = useRef<{ x: number; y: number; id: number } | null>(null);

  const items = ids.map((id) => ({ id, label: tx(nameOf(id, isOn(id, useUI.getState()))), danger: ACTIONS[id].danger, off: !isReady(id, useUI.getState()), run: () => runAction(id) }));
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const show = useCallback((s: OpenState | null) => {
    openRef.current = s;
    hoverRef.current = -1;
    setOpen(s);
    setHover(-1);
  }, []);

  const choose = useCallback(
    (i: number) => {
      const it = itemsRef.current[i];
      show(null);
      if (it && !it.off) it.run();
    },
    [show],
  );

  useEffect(() => {
    const clear = () => {
      if (timer.current != null) window.clearTimeout(timer.current);
      timer.current = null;
      press.current = null;
    };

    const onDown = (e: PointerEvent) => {
      const isTouch = e.pointerType === 'touch';
      const isRight = e.pointerType === 'mouse' && e.button === 2;
      if (!(isTouch || isRight) || isEditable(e.target) || hasOwnMenu(e.target)) return;
      // A press while the ring is open (sticky) outside the ring closes it.
      if (openRef.current?.mode === 'sticky') {
        if (!(e.target as HTMLElement).closest('[data-ring]')) show(null);
        return;
      }
      press.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
      timer.current = window.setTimeout(
        () => {
          const p = press.current;
          if (!p) return;
          const center = clampCenter({ x: p.x, y: p.y }, RADIUS + 32, 8, window.innerWidth, window.innerHeight);
          show({ center, mode: 'hold' });
          // Remember where the pointer really is so the dead-zone is measured from the press.
          press.current = { ...p, x: p.x, y: p.y };
        },
        isTouch ? HOLD_MS_TOUCH : HOLD_MS_MOUSE,
      );
    };

    const onMove = (e: PointerEvent) => {
      const p = press.current;
      const o = openRef.current;
      if (o?.mode === 'hold' && p) {
        const seg = pickSegment(e.clientX - o.center.x, e.clientY - o.center.y, itemsRef.current.length, DEAD_ZONE);
        if (seg !== hoverRef.current) {
          hoverRef.current = seg;
          setHover(seg);
        }
      } else if (p && timer.current != null && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_CANCEL_PX) {
        clear(); // the user is scrolling / dragging, not holding
      }
    };

    const onUp = () => {
      const o = openRef.current;
      if (o?.mode === 'hold') {
        const i = hoverRef.current;
        clear();
        if (i >= 0) choose(i);
        else show(null);
      } else {
        clear();
      }
    };

    const onContext = (e: Event) => {
      // Our ring replaces the native menu on non-editable surfaces.
      if (!isEditable(e.target)) e.preventDefault();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openRef.current) {
        e.preventDefault();
        show(null);
      }
    };

    const onOpenEvent = (e: Event) => {
      const at = (e as CustomEvent<Point | null | undefined>).detail;
      const raw = at && Number.isFinite(at.x) && Number.isFinite(at.y) ? at : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      show({ center: clampCenter(raw, RADIUS + 32, 8, window.innerWidth, window.innerHeight), mode: 'sticky' });
    };

    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('contextmenu', onContext);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_RING_EVENT, onOpenEvent);
    return () => {
      clear();
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('contextmenu', onContext);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_RING_EVENT, onOpenEvent);
    };
  }, [choose, show]);

  usePaneSuspend(open !== null, 'ring'); // the ring is drawn by the UI; native pages would cover it

  const positions = ringPositions(items.length, RADIUS);
  const sticky = open?.mode === 'sticky';

  // Arrow-key roving focus inside the sticky ring.
  const onMenuKey = (e: React.KeyboardEvent) => {
    if (!sticky) return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    const cur = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const move = (d: number) => buttons[(cur + d + buttons.length) % buttons.length]?.focus();
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') (e.preventDefault(), move(1));
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') (e.preventDefault(), move(-1));
  };

  if (!open) return null;
  return (
    <div data-ring className={`kz-fade fixed inset-0 z-[60] ${sticky ? '' : 'pointer-events-none'}`}>
      <div className="absolute inset-0 bg-black/50" aria-hidden="true" />
      <div role="menu" aria-label={tx('Komut halkası')} onKeyDown={onMenuKey} className="absolute" style={{ left: open.center.x, top: open.center.y }}>
        <span
          aria-hidden="true"
          className="absolute rounded-full border border-line-strong"
          style={{ left: -RADIUS, top: -RADIUS, width: RADIUS * 2, height: RADIUS * 2 }}
        />
        <span aria-hidden="true" className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-ink-dim" />
        {items.map((it, i) => {
          const pos = positions[i]!;
          const active = hover === i;
          return (
            <button
              key={it.id}
              type="button"
              role="menuitem"
              autoFocus={sticky && i === 0}
              tabIndex={sticky ? 0 : -1}
              aria-label={it.label}
              aria-disabled={it.off || undefined}
              onClick={() => choose(i)}
              onFocus={() => setHover(i)}
              onMouseEnter={() => setHover(i)}
              className={`absolute left-0 top-0 grid h-14 w-14 cursor-pointer place-items-center rounded-full border bg-raised transition-transform duration-100 hover:border-line-strong ${
                active ? (it.danger ? 'border-ghost' : 'border-accent') : 'border-line'
              } ${it.danger ? 'text-danger-ink' : 'text-ink'} ${it.off ? 'opacity-45' : ''}`}
              style={{ transform: `translate(${pos.x - 28}px, ${pos.y - 28}px) scale(${active ? 1.14 : 1})` }}
            >
              <ActionIcon id={it.id} size={22} />
            </button>
          );
        })}
        <p
          className="pointer-events-none absolute w-max max-w-64 -translate-x-1/2 rounded-full border border-line bg-raised px-3 py-1 text-center text-[13px] text-ink"
          style={{ top: RADIUS + 40 }}
          aria-live="polite"
        >
          {hover >= 0 ? items[hover]?.label : sticky ? tx('Bir komut seçin') : tx('Bırakarak seçin')}
        </p>
      </div>
    </div>
  );
}
