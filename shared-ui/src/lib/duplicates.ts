// Tabs that show the very same address: query and fragment count, and so do the account and the tunnel.
import type { Tab } from './types';

export interface Repeated {
  keep: Tab;
  /** The ones that could go. */
  extra: Tab[];
}

const place = (t: Tab) => JSON.stringify([t.url, t.container ?? '', t.tunnel ?? '']);

/** The tab that stays is the one on screen, then a pinned one, then the one used last. Pinned, playing and private tabs never go. */
export function repeated(tabs: Tab[], onScreen: readonly string[]): Repeated[] {
  const groups = new Map<string, Tab[]>();
  for (const t of tabs) {
    if (t.isPrivate || !/^https?:/i.test(t.url)) continue;
    groups.set(place(t), [...(groups.get(place(t)) ?? []), t]);
  }
  return [...groups.values()].flatMap((same) => {
    const rank = (t: Tab) => (onScreen.includes(t.id) ? 4 : 0) + (t.pinned ? 2 : 0) + (t.playing ? 1 : 0);
    const keep = same.reduce((best, t) => (rank(t) - rank(best) || t.lastActive - best.lastActive) > 0 ? t : best);
    const extra = same.filter((t) => t !== keep && !t.pinned && !t.playing && !onScreen.includes(t.id));
    return extra.length ? [{ keep, extra }] : [];
  });
}
