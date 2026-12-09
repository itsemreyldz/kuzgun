// The bookmarks bar: whether it shows, and what goes on it (pure).

import type { Bookmark, Settings } from './types';

/** A workspace may show or hide the bar for itself; without a say it follows the general switch. */
export function bookmarksBarOn(settings: Pick<Settings, 'bookmarks_bar' | 'workspaces'>, space: string): boolean {
  return settings.workspaces[space]?.bookmarks_bar ?? settings.bookmarks_bar;
}

export type Chip = { kind: 'link'; bookmark: Bookmark } | { kind: 'folder'; name: string; items: Bookmark[] };

/** The top level as chips, then each folder as one entry that opens a list. */
export function chipsOf(bookmarks: readonly Bookmark[]): Chip[] {
  const links: Chip[] = [];
  const folders = new Map<string, Bookmark[]>();
  for (const bookmark of bookmarks) {
    if (!bookmark.folder) links.push({ kind: 'link', bookmark });
    else folders.set(bookmark.folder, [...(folders.get(bookmark.folder) ?? []), bookmark]);
  }
  return [...links, ...[...folders].map(([name, items]): Chip => ({ kind: 'folder', name, items }))];
}
