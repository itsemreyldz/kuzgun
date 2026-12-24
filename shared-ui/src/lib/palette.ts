// What the command palette searches, free of the store so the popup window can use it too.

import { makeMatcher } from './suggest';
import { tx } from './lang';

export type PaletteGroup = 'Açık sekmeler' | 'Yer imleri' | 'Geçmiş' | 'Kasa' | 'Komutlar' | 'Tema';

/** A row as the palette shows it: plain data, with nothing to run. */
export interface PaletteRow {
  id: string;
  group: PaletteGroup;
  title: string;
  detail?: string;
  keys?: string;
}

const LIMIT_PER_GROUP = 6;

/** With no query: open tabs and commands. With one: every source, a few rows each. */
export function searchPalette<T extends PaletteRow>(items: T[], query: string): T[] {
  const q = query.trim();
  if (!q) return items.filter((i) => i.group === 'Açık sekmeler' || i.group === 'Komutlar');
  const used = new Map<string, number>();
  const match = makeMatcher(q);
  return items.filter((i) => {
    const n = used.get(i.group) ?? 0;
    if (n >= LIMIT_PER_GROUP || !match(i.title, i.detail ?? '', tx(i.group))) return false;
    used.set(i.group, n + 1);
    return true;
  });
}
