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
  space?: string;
  kept?: number;
}

/** What happens to the pages while something is shown over them (see `cover`). Returns the way to lift it. */
type Coverer = (reason: string) => () => void;

const rects = new Map<string, PaneRect>();
const suspended = new Set<string>();
/** The page shown above the others, and what covers those but not it. */
let raised: string | null = null;
/** The page that lives in the small window: the shell places it there, and nothing here covers it. */
let away: string | null = null;
const AWAY_BOX: PaneRect = { x: 0, y: 0, w: 1, h: 1 };
const UNDER_RAISED = new Set(['peek', 'freeze']);
let tabs: PaneTab[] = [];
let cancelFrame: (() => void) | undefined;
let inflight = false;
let dirty = false;
let lastSent = '';
let revision = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
let failedKey = '';
let exhausted = false;
let reportFailure: (() => void) | undefined;
let coverer: Coverer | null = null;
/** Addresses the user just entered and the shell has not acted on: tab id → where to, and from where. */
const wishes = new Map<string, { url: string; from: string }>();
/** Where the shell last said the page of a tab went. By the time it hears that back, the page may have gone on. */
const heard = new Map<string, string>();

/** Replace how the pages are covered. Done once, by `freeze.ts`. */
export function installCoverer(next: Coverer): void {
  coverer = next;
}

const round = (r: PaneRect): PaneRect => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });

/** What the shell should look like right now. Exported for tests. */
export function buildSpecs(): PaneSpec[] {
  const covered = suspended.size > 0; // an overlay is open: native pages would paint over it
  const all = [...suspended].some((reason) => !UNDER_RAISED.has(reason));
  return tabs.map((t) => ({
    id: t.id,
    url: t.url,
    private: t.isPrivate,
    ...(t.container ? { container: t.container } : {}),
    ...(t.tunnel ? { tunnel: t.tunnel } : {}),
    ...(t.space ? { space: t.space } : {}),
    rect: t.id === away ? AWAY_BOX : (t.id === raised ? all : covered) ? null : (rects.get(t.id) ?? null),
    ...(t.kept ? { kept: t.kept } : {}),
    ...(heard.get(t.id) === t.url && !wishes.has(t.id) ? { heard: true } : {}),
  }));
}

// The registry closes missing IDs. Empty tabs cost no native slot,
// while hidden pages with a URL must stay in the snapshot.
const liveSpecs = () => buildSpecs().filter((s) => s.url);
const keyOf = (specs: PaneSpec[]) => JSON.stringify(specs, (name, value: unknown) => (name === 'heard' ? undefined : value));

async function flush(): Promise<void> {
  if (inflight) {
    dirty = true;
    return;
  }
  inflight = true;
  try {
    do {
      dirty = false;
      const specs = liveSpecs();
      // Who an address came from changes nothing once it is known.
      const key = keyOf(specs);
      if (key === lastSent || (exhausted && key === failedKey)) continue;
      if (failedKey !== key) exhausted = false;
      const sending = revision;
      clearTimeout(retry);
      try {
        await bridge.panesSync(specs);
        for (const s of specs) if (wishes.get(s.id)?.url === s.url) wishes.delete(s.id);
        if (revision === sending) lastSent = key;
        failedKey = '';
      } catch {
        lastSent = '';
        if (revision !== sending) continue;
        // A repeated layout notification during the IPC call must not
        // replenish the retry budget. Only a different layout supersedes it.
        if (dirty && keyOf(liveSpecs()) !== key) continue;
        dirty = false;
        if (failedKey === key) {
          exhausted = true;
          reportFailure?.();
        } else {
          failedKey = key;
          // One retry per failed snapshot. Rebuild it from current state,
          // so a close, lock or navigation always wins over this timer.
          retry = setTimeout(schedule, 200);
        }
      }
    } while (dirty);
  } finally {
    inflight = false;
  }
}

function schedule(): void {
  if (!isNativeShell() || cancelFrame) return;
  const run = () => {
    cancelFrame = undefined;
    void flush();
  };
  if (typeof requestAnimationFrame === 'function') {
    const frame = requestAnimationFrame(run);
    cancelFrame = () => cancelAnimationFrame(frame);
  } else {
    const timer = setTimeout(run, 16);
    cancelFrame = () => clearTimeout(timer);
  }
}

export const panes = {
  onSyncFailure(report: () => void): () => void {
    reportFailure = report;
    return () => { if (reportFailure === report) reportFailure = undefined; };
  },

  retryFailed(): boolean {
    if (!failedKey) return false;
    panes.invalidate();
    return true;
  },

  /** The tabs that should have a page (empty `url` = start page, no webview). */
  setTabs(next: PaneTab[]): void {
    tabs = next;
    for (const id of [...rects.keys()]) if (!next.some((t) => t.id === id)) rects.delete(id);
    for (const known of [wishes, heard]) for (const id of [...known.keys()]) if (!next.some((t) => t.id === id)) known.delete(id);
    schedule();
  },

  /** The user sent tab `id` from one address to another. */
  wish(id: string, from: string, url: string): void {
    if (from && from !== url) wishes.set(id, { from, url });
  },

  /**
   * News that `id` is at `url`: true when it only repeats the address the user has just left (a page that
   * was being opened meanwhile says so late). Anything else, a redirect back included, is the page moving.
   */
  outdated(id: string, url: string): boolean {
    const wish = wishes.get(id);
    if (wish?.from === url) return true;
    wishes.delete(id);
    heard.set(id, url);
    return false;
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

  raised: (): string | null => raised,

  /** Which page is in the small window, if any. */
  apart(id: string | null): void {
    away = id;
    schedule();
  },

  /** Keep one page above whatever the preview's own cover hides. */
  raise(id: string | null): void {
    raised = id;
    schedule();
  },

  allowsThumbnail(id: string): boolean {
    return tabs.find(tab => tab.id === id)?.isPrivate === false;
  },

  /** The pages that have a place on screen, whether or not something covers them now. */
  placed(): string[] {
    return [...rects.keys()].filter((id) => id !== raised);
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
    for (let i = 0; i < 25 && (suspended.size > 0 || cancelFrame || inflight); i++) await pause();
    await pause(); // one more frame for the page to paint
  },

  /** The shell closed pages on its own: send the layout again so they are recreated. */
  invalidate(): void {
    revision++;
    exhausted = false;
    failedKey = '';
    clearTimeout(retry);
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
    revision++;
    clearTimeout(retry);
    exhausted = false;
    failedKey = '';
    reportFailure = undefined;
    rects.clear();
    wishes.clear();
    heard.clear();
    suspended.clear();
    raised = null;
    tabs = [];
    cancelFrame?.();
    cancelFrame = undefined;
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
