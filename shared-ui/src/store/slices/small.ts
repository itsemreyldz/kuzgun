// A link from another program in a small window of its own, until it is closed or made a tab.
import { bridge } from '../../lib/bridge';
import type { SmallView } from '../../lib/bridgeParts';
import { tx } from '../../lib/lang';
import { panes } from '../../lib/panes';
import type { PaneEvent } from '../../lib/types';
import { titleFor } from '../../lib/url';
import { type Context } from '../context';
import { scheduleVisit } from '../effects';
import { makeTab, newId } from '../model';
import { type Small, type UIState } from '../types';
import { sendElsewhere } from './placing';

export const viewOf = ({ url, title, failed }: Small): SmallView => ({ url, title, failed });

/** What to still hear from the page in the small window as from any other. */
const SHARED = new Set<PaneEvent['kind']>(['refused', 'swapped']);

/** News of the page in the small window. True when nothing else needs to hear it. */
export function smallHeard(ctx: Context, ev: PaneEvent): boolean {
  const { get, set } = ctx;
  const small = get().small;
  if (!small || !('id' in ev) || ev.id !== small.id) return false;
  const change = (next: Partial<Small>) => set((s) => (s.small ? { small: { ...s.small, ...next } } : {}));
  switch (ev.kind) {
    case 'location':
    case 'kept':
      change({ url: ev.url, title: small.url === ev.url ? small.title : titleFor(ev.url), failed: false });
      return true;
    case 'title':
      if (ev.title.trim()) change({ title: ev.title.trim() });
      return true;
    case 'blocked':
      if (!ev.current) change({ failed: true });
      return true;
    case 'load_error':
    case 'lookalike':
    case 'insecure':
    case 'focus_held':
      change({ url: ev.url, title: titleFor(ev.url), failed: true });
      return true;
    case 'resend':
      // The question needs more room than this window has.
      void get().keepSmall().then(() => get().applyPaneEvent(ev));
      return true;
    case 'crashed':
      change({ failed: true });
      return true;
    case 'elsewhere':
      get().closeSmall();
      sendElsewhere(ctx, { url: ev.url });
      void bridge.mainWindowForward().catch(() => {});
      return true;
    case 'open_tab':
      // There is one page here: what would open beside it opens in its place.
      change({ url: ev.url, title: titleFor(ev.url), failed: false });
      return true;
    case 'gesture':
      if (ev.gesture === 'close') get().closeSmall();
      else void bridge.paneHistory(small.id, ev.gesture).catch(() => {});
      return true;
    case 'shortcut':
      // The window has no tabs or tools; only what a single page needs works in it.
      if (ev.action === 'close_tab') get().closeSmall();
      else if (ev.action === 'reload') void bridge.paneHistory(small.id, 'reload').catch(() => {});
      return true;
    default:
      return !SHARED.has(ev.kind);
  }
}

export function smallSlice(ctx: Context) {
  const { get, set, fail, withDefaults } = ctx;
  return {
    async openSmall(url) {
      if (!/^https?:/i.test(url)) return;
      if (sendElsewhere(ctx, { url })) return void bridge.mainWindowForward().catch(() => {});
      // What was here is not lost: it goes on as a tab.
      if (get().small) await get().keepSmall(true);
      const small: Small = { id: `small-${newId()}`, url, title: titleFor(url), failed: false };
      try {
        await bridge.smallWindowOpen(small.id, viewOf(small));
      } catch (e) {
        get().newTab({ url });
        void bridge.mainWindowForward().catch(() => {});
        return fail(e);
      }
      if (get().phase !== 'unlocked' || get().ghost) return void bridge.smallWindowClose().catch(() => {});
      panes.apart(small.id);
      set({ small });
    },

    async keepSmall(quiet = false) {
      const small = get().small;
      if (!small) return;
      try {
        await bridge.smallWindowHome(small.id, quiet);
      } catch {
        // Its window is gone already: the page is loaded again in the tab.
      }
      // It may have moved on or been closed while the shell handed it over.
      const now = get().small;
      if (now?.id !== small.id) return;
      panes.apart(null);
      const { id, url, title, failed } = now;
      set((s) => ({ small: null, tabs: [...s.tabs, withDefaults(makeTab({ id, url, title }))] }));
      if (failed) void get().navigate(id, url);
      else scheduleVisit(id);
      if (quiet) return get().showToast(tx('Önceki bağlantı sekme olarak duruyor: {0}', title));
      get().selectTab(id);
    },

    closeSmall() {
      if (!get().small) return;
      panes.apart(null);
      set({ small: null });
      void bridge.smallWindowClose().catch(() => {});
    },

    fromSmall({ action, page }) {
      if (get().small?.id !== page) return;
      if (action === 'keep') void get().keepSmall();
      else if (action === 'close') get().closeSmall();
      else void bridge.paneHistory(page, 'reload').catch(() => {});
    },
  } satisfies Partial<UIState>;
}
