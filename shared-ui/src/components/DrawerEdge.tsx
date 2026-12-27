import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { tx } from '../lib/lang';
import { panes } from '../lib/panes';
import { useUI } from '../store';

/** The same limits as core-vault/src/migrator/settings.rs. */
const [MIN, MAX, USUAL, STEP] = [320, 640, 400, 16];
/** In a small window the panel gives way: the page beside it never disappears. */
export const drawerWidth = (px: number) => `min(${px}px, calc(100vw - 240px))`;
const fit = (px: number) => Math.round(Math.min(MAX, Math.max(MIN, px)));

/** The edge of the side panel: dragged, or moved with the arrow keys; two presses bring the usual width back. */
export function DrawerEdge() {
  const kept = useUI((s) => s.vault?.data.settings.panel_width);
  const [moving, setMoving] = useState<number | null>(null);
  const edge = useRef<HTMLDivElement>(null);
  const browser = useRef<HTMLElement | null>(null);
  // Closed in the middle of a drag: the width goes back to the one that is kept.
  useEffect(
    () => () => {
      panes.suspend('drag', false);
      const px = useUI.getState().vault?.data.settings.panel_width;
      if (px) browser.current?.style.setProperty('--kz-drawer', drawerWidth(px));
    },
    [],
  );
  if (kept === undefined) return null;
  const width = moving ?? kept;

  const save = (px: number) => {
    const s = useUI.getState();
    const settings = s.vault?.data.settings;
    if (settings && settings.panel_width !== fit(px)) void s.saveSettings({ ...settings, panel_width: fit(px) });
  };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (moving === null || e.buttons !== 1) return;
    const next = fit(innerWidth - e.clientX);
    // Panel and page read one variable: both follow the pointer, and only the end is written to the vault.
    browser.current?.style.setProperty('--kz-drawer', drawerWidth(next));
    setMoving(next);
  };
  const end = () => {
    panes.suspend('drag', false);
    if (moving !== null) save(moving);
    setMoving(null);
  };
  const key = (e: KeyboardEvent) => {
    const next = { ArrowLeft: width + STEP, ArrowRight: width - STEP, Home: MIN, End: MAX, Enter: USUAL }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    save(next);
  };

  return (
    <div
      ref={edge}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={tx('Yan panelin eni')}
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={width}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        panes.suspend('drag', true); // a native page under the cursor would steal the drag
        browser.current = edge.current?.closest<HTMLElement>('[data-testid="browser"]') ?? null;
        setMoving(kept);
      }}
      onPointerMove={drag}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => save(USUAL)}
      onKeyDown={key}
      className="kz-drawer-edge"
    />
  );
}
