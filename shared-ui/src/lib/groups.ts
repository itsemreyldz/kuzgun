// Groups in the tab list: the user's own, which move their tabs together, and "same site", which is only a view.
import { tx } from './lang';
import type { Tab } from './types';
import { siteOf } from './site';

const COLORS = ['#38BDF8', '#A78BFA', '#F59E0B', '#F472B6', '#34D399', '#FB7185'];
/** The longest name the vault keeps. */
export const MAX_GROUP_NAME = 40;
/** This many related tabs are worth a suggestion. */
export const RELATED = 3;

export interface TabGroup {
  /** Its name, or the site. */
  name: string;
  /** Made by the user: it can be renamed and taken apart. */
  own: boolean;
  color: string;
  tabs: Tab[];
}

export type TabRow = { group: TabGroup } | { tab: Tab };

export function siteColor(site: string): string {
  let hash = 0;
  for (const c of site) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length]!;
}

/** The user's groups, each at its first tab's place; with `bySite`, two or more other tabs of one site as well. */
export function groupTabs(tabs: Tab[], bySite: boolean): TabRow[] {
  const first = new Map<string, number>();
  const rows: TabRow[] = [];
  for (const t of tabs) {
    const own = !t.pinned && t.group ? t.group : null;
    const name = own ?? (bySite && !t.pinned ? siteOf(t.url) : null);
    const key = own ? `own ${name}` : name;
    const index = key ? first.get(key) : undefined;
    if (key && index !== undefined) {
      const row = rows[index]!;
      if ('group' in row) row.group.tabs.push(t);
      else rows[index] = { group: { name: name!, own: false, color: siteColor(name!), tabs: [row.tab, t] } };
      continue;
    }
    if (key) first.set(key, rows.length);
    rows.push(own ? { group: { name: own, own: true, color: siteColor(own), tabs: [t] } } : { tab: t });
  }
  return rows;
}

/** The tabs of a group stand together, where its first one is. */
export function gathered(tabs: Tab[]): Tab[] {
  return groupTabs(tabs, false).flatMap((row) => ('tab' in row ? [row.tab] : row.group.tabs));
}

export const groupNames = (tabs: Tab[]): string[] => [...new Set(tabs.flatMap((t) => (t.group && !t.pinned ? [t.group] : [])))];

/** A name nobody has yet, from the site of a tab. */
export function freshName(tabs: Tab[], from: Tab | undefined): string {
  const base = (siteOf(from?.url) ?? '').slice(0, MAX_GROUP_NAME - 4) || tx('Grup');
  const taken = groupNames(tabs);
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base} ${n}`;
    if (!taken.includes(name)) return name;
  }
}

/** Tabs without a group that belong with this one: opened from it, from the same tab as it, or of its site. */
export function relatedTo(tabs: Tab[], tab: Tab): Tab[] {
  const site = siteOf(tab.url);
  const root = tab.from ?? tab.id;
  return tabs.filter(
    (t) => t.url && !t.pinned && !t.group && !t.view && t.isPrivate === tab.isPrivate && (t.id === root || t.from === root || (!!site && siteOf(t.url) === site)),
  );
}
