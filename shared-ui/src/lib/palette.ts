// What the command palette searches, free of the store so the popup window can use it too.

import { makeMatcher, nearly } from './suggest';
import { mark, tx } from './lang';

export type PaletteGroup = 'Açık sekmeler' | 'Yer imleri' | 'Geçmiş' | 'Kasa' | 'Komutlar' | 'Ayarlar' | 'Tema';

/** A row as the palette shows it: plain data, with nothing to run. */
export interface PaletteRow {
  id: string;
  group: PaletteGroup;
  title: string;
  detail?: string;
  keys?: string;
  /** What else it is called; not shown. */
  words?: string;
  /** Deletes something: only ever run by choosing it. */
  danger?: boolean;
}

/** What to try when nothing was found. */
export const EXAMPLE = mark('Örnek: “indirilenler”, “karanlık mod”, “küçük ekran”');

const LIMIT_PER_GROUP = 6;

/** With no query: open tabs and commands. With one: every source, a few rows each. */
export function searchPalette<T extends PaletteRow>(items: T[], query: string): T[] {
  const q = query.trim();
  if (!q) return items.filter((i) => i.group === 'Açık sekmeler' || i.group === 'Komutlar');
  const match = makeMatcher(q);
  // By group, in their order: what is called that first, then what is also known as it.
  const groups = new Map<string, [T[], T[]]>();
  for (const i of items) {
    const rank = match(i.title, i.detail ?? '', tx(i.group)) ? 0 : i.words && match(i.title, i.words) ? 1 : null;
    if (!groups.has(i.group)) groups.set(i.group, [[], []]);
    if (rank !== null) groups.get(i.group)![rank].push(i);
  }
  // A slip of the finger still finds a command, if nothing is really called that.
  const commands = groups.get('Komutlar');
  if (commands && !commands[0].length && !commands[1].length) commands[1] = items.filter((i) => i.group === 'Komutlar' && nearly(q, i.title, i.words ?? ''));
  return [...groups.values()].flatMap(([named, known]) => [...named, ...known].slice(0, LIMIT_PER_GROUP));
}

/** The row Enter runs before anything was chosen: never one that deletes. -1 if there is none. */
export const firstChoice = (rows: PaletteRow[]): number => rows.findIndex((r) => !r.danger);
