// "Same site" grouping of the tab list: purely a view, the tab order is untouched.
import type { Tab } from './types';
import { siteOf } from './site';

const COLORS = ['#38BDF8', '#A78BFA', '#F59E0B', '#F472B6', '#34D399', '#FB7185'];

export interface SiteGroup {
  site: string;
  color: string;
  tabs: Tab[];
}

export type TabRow = { group: SiteGroup } | { tab: Tab };

export function siteColor(site: string): string {
  let hash = 0;
  for (const c of site) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length]!;
}

/** Two or more unpinned tabs of one site become a group at the first one's place. */
export function groupTabs(tabs: Tab[]): TabRow[] {
  const bySite = new Map<string, Tab[]>();
  for (const t of tabs) {
    const site = t.pinned ? null : siteOf(t.url);
    if (site) bySite.set(site, [...(bySite.get(site) ?? []), t]);
  }
  const done = new Set<string>();
  const rows: TabRow[] = [];
  for (const t of tabs) {
    const site = t.pinned ? null : siteOf(t.url);
    const members = site ? bySite.get(site)! : [];
    if (!site || members.length < 2) rows.push({ tab: t });
    else if (!done.has(site)) {
      done.add(site);
      rows.push({ group: { site, color: siteColor(site), tabs: members } });
    }
  }
  return rows;
}
