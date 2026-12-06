import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useUI } from '../store';
import { clampCenter, OPEN_RING_EVENT, pickSegment, ringPositions, type Point } from '../lib/radial';
import { usePaneSuspend } from '../lib/panes';
import { HudFrame } from './fx';
import { EyeIcon, GhostIcon, PlusIcon, SparkIcon } from './icons';

/** Hold time before the ring opens: right button on desktop, finger on touch. */
export const HOLD_MS_MOUSE = 350;
export const HOLD_MS_TOUCH = 500;
const RADIUS = 104;
const DEAD_ZONE = 34;
const MOVE_CANCEL_PX = 10;
export { OPEN_RING_EVENT };

/** Open the ring in "sticky" (click / keyboard) mode from anywhere. */
export function openRing(at?: Point) {
  window.dispatchEvent(new CustomEvent(OPEN_RING_EVENT, { detail: at }));
}

interface Item {
  id: 'private' | 'summarize' | 'xray' | 'ghost';
  label: string;
  icon: ReactNode;
  danger?: boolean;
  run: () => void;
}

interface OpenState {
  center: Point;
  /** `hold`: release over a segment to choose. `sticky`: click / keyboard. */
  mode: 'hold' | 'sticky';
}

const isEditable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function RadialCommandRing() {
  const xray = useUI((s) => s.xray);
  const [open, setOpen] = useState<OpenState | null>(null);
  const [hover, setHover] = useState(-1);
  const openRef = useRef<OpenState | null>(null);
  const hoverRef = useRef(-1);
  const timer = useRef<number | null>(null);
  const press = useRef<{ x: number; y: number; id: number } | null>(null);

  const items: Item[] = [
    {
      id: 'private',
      label: 'Yeni Gizli Sekme',
      icon: <PlusIcon width={24} height={24} />,
      run: () => useUI.getState().newTab({ isPrivate: true }),
    },
    {
      id: 'summarize',
      label: 'Sayfayı Özetle',
      icon: <SparkIcon width={24} height={24} />,
      run: () => void useUI.getState().summarize(),
    },
    {
      id: 'xray',
      label: xray ? 'X-Ray Kapat' : 'X-Ray Aç',
      icon: <EyeIcon width={24} height={24} />,
      run: () => useUI.getState().toggleXray(),
    },
    {
      id: 'ghost',
      label: 'Hayalet Mod (RAM Yak)',
      icon: <GhostIcon width={24} height={24} />,
      danger: true,
      run: () => void useUI.getState().setGhost(true),
    },
  ];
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
      it?.run();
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
      if (!(isTouch || isRight) || isEditable(e.target)) return;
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

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="ring"
          data-ring
          className={`fixed inset-0 z-50 ${sticky ? '' : 'pointer-events-none'}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          <div className="absolute inset-0 bg-black/40" aria-hidden="true" />
          <div
            role="menu"
            aria-label="Komut halkası"
            onKeyDown={onMenuKey}
            className="absolute"
            style={{ left: open.center.x, top: open.center.y }}
          >
            <svg
              aria-hidden="true"
              className="kz-orbit pointer-events-none absolute"
              style={{ left: -(RADIUS + 22), top: -(RADIUS + 22) }}
              width={(RADIUS + 22) * 2}
              height={(RADIUS + 22) * 2}
              viewBox={`${-(RADIUS + 22)} ${-(RADIUS + 22)} ${(RADIUS + 22) * 2} ${(RADIUS + 22) * 2}`}
              fill="none"
            >
              <circle r={RADIUS} stroke="var(--kz-accent)" strokeOpacity="0.35" strokeDasharray="2 10" strokeLinecap="round" />
              <circle r={RADIUS + 20} stroke="var(--kz-ghost)" strokeOpacity="0.25" strokeDasharray="38 24" />
            </svg>
            <HudFrame
              aria-hidden="true"
              chamfer={14}
              ticks={false}
              className="absolute -left-8 -top-8 h-16 w-16"
              innerClassName="flex items-center justify-center"
            >
              <span className="h-2 w-2 rounded-full bg-accent" />
            </HudFrame>
            {items.map((it, i) => {
              const pos = positions[i]!;
              const active = hover === i;
              return (
                <motion.button
                  key={it.id}
                  type="button"
                  role="menuitem"
                  autoFocus={sticky && i === 0}
                  tabIndex={sticky ? 0 : -1}
                  aria-label={it.label}
                  onClick={() => choose(i)}
                  initial={{ x: 0, y: 0, scale: 0.4, opacity: 0 }}
                  animate={{ x: pos.x - 32, y: pos.y - 32, scale: active ? 1.14 : 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 520, damping: 32, mass: 0.7 }}
                  className={`absolute left-0 top-0 h-16 w-16 cursor-pointer ${it.danger ? 'text-ghost' : 'text-accent'}`}
                >
                  <HudFrame
                    chamfer={16}
                    ticks={active}
                    stroke={
                      active
                        ? it.danger
                          ? 'var(--kz-ghost)'
                          : 'var(--kz-accent)'
                        : `color-mix(in srgb, ${it.danger ? 'var(--kz-ghost)' : 'var(--kz-accent)'} 45%, transparent)`
                    }
                    fill={active ? 'rgba(24, 24, 30, 0.92)' : 'rgba(14, 14, 18, 0.8)'}
                    className="h-full w-full"
                    innerClassName="flex items-center justify-center"
                  >
                    {it.icon}
                  </HudFrame>
                </motion.button>
              );
            })}
            <p
              className="telemetry pointer-events-none absolute w-64 -translate-x-1/2 text-center text-ink"
              style={{ top: RADIUS + 52 }}
              aria-live="polite"
            >
              {hover >= 0 ? items[hover]?.label : sticky ? 'Bir komut seçin' : 'Bırakarak seçin'}
            </p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
