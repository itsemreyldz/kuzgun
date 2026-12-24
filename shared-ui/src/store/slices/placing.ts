// Opening an address where its site rule wants it, and pointing at the tab that already shows it.
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { type ContainerId } from '../../lib/containers';
import { hostKey } from '../../lib/site';
import { titleFor } from '../../lib/url';
import { spaceTunnel } from '../../features/addons/tunnelRoute';
import { type UIState } from '../types';
import { activeTab } from '../model';
import { scheduleVisit } from '../effects';
import { type Context } from '../context';
import { elsewhere, placeName, stayKey } from '../placing';
import { memo } from '../memo';

export interface Sending {
  url: string;
  isPrivate?: boolean;
  container?: ContainerId;
  tunnel?: string;
  tag?: string | null;
  from?: string;
  after?: string;
  /** The tab that was to show the address. */
  back?: string;
}

/** Open the address in the place its rule names. Returns the new tab, or `null` when the address may stay here. */
export function sendElsewhere(ctx: Context, to: Sending): string | null {
  const { get } = ctx;
  const s = get();
  const place = elsewhere(s, to.url, { id: to.back, isPrivate: !!to.isPrivate || to.container === 'temp', container: to.container });
  if (!place) return null;
  const origin = s.space;
  // What was to go through a tunnel still does, wherever it opens.
  const opener = s.tabs.find((t) => t.id === (to.from ?? to.after ?? to.back));
  const tunnel = to.tunnel || opener?.tunnel || spaceTunnel(s);
  s.switchSpace(place.space);
  const moved = get().space !== origin;
  // An empty space greets with a blank tab; the page takes its place.
  const front = moved ? activeTab(get()) : undefined;
  const blank = front && !front.url && !front.view && !front.pinned ? front.id : null;
  const id = get().newTab({ url: to.url, tag: to.tag, container: place.container, tunnel, here: true, ...(moved ? {} : { from: to.back ?? to.from, after: to.back ?? to.after }) });
  if (blank) get().closeTab(blank);
  get().showToast(tx('{0} kuralı: {1} içinde açıldı.', hostKey(to.url), placeName(place, origin)), {
    label: tx('Bu kez taşıma'),
    run: () => {
      if (get().tabs.some((t) => t.id === id)) get().closeTab(id);
      get().switchSpace(origin);
      const known = to.back && get().tabs.some((t) => t.id === to.back) ? to.back : null;
      void get().stayHere(known ?? get().newTab({ container: to.container, tunnel }), to.url);
    },
  });
  return id;
}

/** Say that another tab already shows this address. `fresh`: this tab was opened for it and can go. */
export function offerOpen(ctx: Context, id: string, url: string, fresh: boolean): void {
  const s = ctx.get();
  const tab = s.tabs.find((t) => t.id === id);
  if (!s.vault?.data.settings.duplicate_hint || !tab || tab.isPrivate || !/^https?:/i.test(url)) return;
  const other = s.tabs.find((t) => t.id !== id && !t.isPrivate && t.url === url && (t.container ?? '') === (tab.container ?? '') && (t.tunnel ?? '') === (tab.tunnel ?? ''));
  if (!other) return;
  s.showToast(tx('Bu adres başka bir sekmede açık.'), {
    label: tx('O sekmeye geç'),
    run: () => {
      if (!ctx.get().tabs.some((t) => t.id === other.id)) return;
      ctx.get().selectTab(other.id);
      if (fresh) ctx.get().closeTab(id);
    },
  });
}

export function placingSlice(ctx: Context) {
  const { get, patchTab, fail } = ctx;
  return {
    async stayHere(id, url) {
      try {
        await bridge.ruleStayHere(id, url);
      } catch (e) {
        return fail(e);
      }
      memo.stay.add(stayKey(id, url));
      patchTab(id, (t) => ({ ...t, url, view: undefined, title: titleFor(url), asleep: false, suspended: false, error: null, lastActive: Date.now() }));
      if (get().tabs.some((t) => t.id === id)) scheduleVisit(id);
    },
  } satisfies Partial<UIState>;
}
