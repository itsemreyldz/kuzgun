// Bridge between the React layout and the native page webviews.
//
// Websites do not render inside the React tree: each tab owns a native child
// webview that the shell places over the content area. React only describes
// what it wants (tabs, the box each visible page should fill, and whether
// something is drawn on top) and this module pushes that description to the
// shell, coalesced to one call per frame and never more than one in flight.

import { useEffect } from 'react';
import { bridge, isNativeShell } from './bridge';
import type { PaneRect, PaneSpec } from './types';

export interface PaneTab {
  id: string;
  url: string;
  isPrivate: boolean;
  container?: string;
  tunnel?: string;
  kept?: number;
}

/** What happens to the pages while something is shown over them (see `cover`). Returns the way to lift it. */
type Coverer = (reason: string) => () => void;

const rects = new Map<string, PaneRect>();
const suspended = new Set<string>();
let tabs: PaneTab[] = [];
let scheduled = false;
let inflight = false;
let dirty = false;
let lastSent = '';
let coverer: Coverer | null = null;

/** Replace how the pages are covered. Done once, by `freeze.ts`. */
export function installCoverer(next: Coverer): void {
  coverer = next;
}

const round = (r: PaneRect): PaneRect => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });

/** What the shell should look like right now. Exported for tests. */
export function buildSpecs(): PaneSpec[] {
  const covered = suspended.size > 0; // an overlay is open: native pages would paint over it
  return tabs.map((t) => ({
    id: t.id,
    url: t.url,
    private: t.isPrivate,
    ...(t.container ? { container: t.container } : {}),
    ...(t.tunnel ? { tunnel: t.tunnel } : {}),
    rect: covered ? null : (rects.get(t.id) ?? null),
    ...(t.kept ? { kept: t.kept } : {}),
  }));
}

async function flush(): Promise<void> {
  if (inflight) {
    dirty = true;
    return;
  }
  inflight = true;
  try {
    do {
      dirty = false;
      const specs = buildSpecs();
      const key = JSON.stringify(specs);
      if (key === lastSent) continue;
      try {
        await bridge.panesSync(specs);
        lastSent = key;
      } catch {
        lastSent = ''; // retry on the next change; the shell reports its own errors
      }
    } while (dirty);
  } finally {
    inflight = false;
  }
}

function schedule(): void {
  if (!isNativeShell() || scheduled) return;
  scheduled = true;
  const run = () => {
    scheduled = false;
    void flush();
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else setTimeout(run, 16);
}

export const panes = {
  /** The tabs that should have a page (empty `url` = start page, no webview). */
  setTabs(next: PaneTab[]): void {
    tabs = next;
    for (const id of [...rects.keys()]) if (!next.some((t) => t.id === id)) rects.delete(id);
    schedule();
  },

  /** Where tab `id`'s page should be drawn, or `null` when its placeholder is not on screen. */
  setRect(id: string, rect: PaneRect | null): void {
    if (rect) rects.set(id, round(rect));
    else rects.delete(id);
    schedule();
  },

  rectOf(id: string): PaneRect | undefined {
    return rects.get(id);
  },

  /** The page of `id` is on screen: it has a place and nothing covers it. */
  shows(id: string): boolean {
    return suspended.size === 0 && rects.has(id);
  },

  /** The pages that have a place on screen, whether or not something covers them now. */
  placed(): string[] {
    return [...rects.keys()];
  },

  /**
   * Something is drawn over the pages: hide them, or stand a picture of them in their place
   * (see `freeze.ts`). Call the result when the thing is gone.
   */
  cover(reason: string): () => void {
    if (coverer) return coverer(reason);
    panes.suspend(reason, true);
    return () => panes.suspend(reason, false);
  },

  /** Wait until nothing covers the pages and the shell has the layout (before taking a picture of one). */
  async whenShown(): Promise<void> {
    const pause = () => new Promise<void>((done) => setTimeout(done, 20));
    for (let i = 0; i < 25 && (suspended.size > 0 || scheduled || inflight); i++) await pause();
    await pause(); // one more frame for the page to paint
  },

  /** The shell closed pages on its own: send the layout again so they are recreated. */
  invalidate(): void {
    lastSent = '';
    dirty = true;
    schedule();
  },

  /** Hide every native page while `reason` is active (an overlay or a drag is on top of the content). */
  suspend(reason: string, on: boolean): void {
    const had = suspended.has(reason);
    if (on === had) return;
    if (on) suspended.add(reason);
    else suspended.delete(reason);
    schedule();
  },

  /** Test helper: forget everything. */
  reset(): void {
    rects.clear();
    suspended.clear();
    tabs = [];
    scheduled = false;
    inflight = false;
    dirty = false;
    lastSent = '';
  },
};

/** Hide the native pages for as long as `active` is true (use in anything that overlays the content area). */
export function usePaneSuspend(active: boolean, reason: string): void {
  useEffect(() => {
    if (!active) return;
    return panes.cover(reason);
  }, [active, reason]);
}
