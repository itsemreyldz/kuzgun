// Local-only search over open tabs, bookmarks and history (pure, unit-tested).
// Nothing typed here ever leaves the device.

import type { Bookmark, HistoryEntry, Tab } from './types';

const TURKISH: Record<string, string> = { İ: 'i', I: 'i', ı: 'i', î: 'i', Î: 'i', Ş: 's', ş: 's', Ç: 'c', ç: 'c', Ğ: 'g', ğ: 'g', Ö: 'o', ö: 'o', Ü: 'u', ü: 'u', û: 'u', Û: 'u', â: 'a', Â: 'a' };

/** Case- and diacritic-insensitive form (same rules as `library::fold`). */
export function fold(s: string): string {
  return s.replace(/[İIıîÎŞşÇçĞğÖöÜüûÛâÂ]/g, (c) => TURKISH[c]!).toLowerCase();
}

/** Every whitespace-separated term of `query` occurs in some field. */
export function matches(query: string, ...fields: string[]): boolean {
  return makeMatcher(query)(...fields);
}

export function makeMatcher(query: string) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  return (...fields: string[]) => {
    const hay = fold(fields.join('\n'));
    return terms.every((term) => hay.includes(term));
  };
}

/** Whether one change turns `a` into `b`: a letter too many, missing, wrong, or two that changed places. */
function oneOff(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1)) return true;
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/** As `matches`, but words of five letters and more may be mistyped by one. */
export function nearly(query: string, ...fields: string[]): boolean {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const words = fold(fields.join(' ')).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return terms.some((t) => t.length >= 5) && terms.every((t) =>
    words.some((w) => w.startsWith(t) || (t.length >= 5 && [t.length - 1, t.length, t.length + 1].some((n) => n <= w.length && oneOff(t, w.slice(0, n))))));
}

export type SuggestionKind = 'tab' | 'bookmark' | 'history';

export interface Suggestion {
  kind: SuggestionKind;
  title: string;
  url: string;
  /** Set for open tabs: choosing it switches instead of navigating. */
  tabId?: string;
}

const bare = (url: string) => fold(url.replace(/^https?:\/\/(www\.)?/, ''));

/** Ranked, de-duplicated by address: host prefix first, then open tabs, bookmarks, frequent history. */
export function suggest(
  query: string,
  sources: { tabs: Tab[]; bookmarks: Bookmark[]; history: HistoryEntry[]; currentTabId?: string | null },
  limit = 8,
): Suggestion[] {
  const q = query.trim();
  if (!q) return [];
  const match = makeMatcher(q);
  const prefix = fold(q.replace(/^https?:\/\/(www\.)?/, ''));
  const seen = new Map<string, Suggestion & { score: number }>();
  const add = (s: Suggestion, base: number) => {
    if (!s.url || !match(s.title, s.url)) return;
    const score = base + (bare(s.url).startsWith(prefix) ? 100 : 0);
    const old = seen.get(s.url);
    if (!old || score > old.score) seen.set(s.url, { ...s, score });
  };
  for (const t of sources.tabs) {
    if (t.id !== sources.currentTabId) add({ kind: 'tab', title: t.title, url: t.url, tabId: t.id }, 30);
  }
  for (const b of sources.bookmarks) add({ kind: 'bookmark', title: b.title, url: b.url }, 20);
  for (const h of sources.history) add({ kind: 'history', title: h.title || h.url, url: h.url }, Math.min(h.visits, 15));
  return [...seen.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score: _, ...s }) => s);
}
