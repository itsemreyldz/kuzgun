import { mark } from './lang';
import type { Density, SavedLayout, Settings, Theme } from './types';

type Bars = Pick<Settings, 'show_status_bar' | 'compact_bar' | 'bookmarks_bar' | 'vertical_tabs' | 'group_tabs'>;

export interface Layout {
  id: string;
  name: string;
  hint: string;
  bars: Bars;
  density: Density;
}

const bars = (status: boolean, compact: boolean, bookmarks: boolean, vertical: boolean, groups: boolean): Bars => ({
  show_status_bar: status,
  compact_bar: compact,
  bookmarks_bar: bookmarks,
  vertical_tabs: vertical,
  group_tabs: groups,
});

/** Ready arrangements of the window. Each only sets switches that can also be set one by one. */
export const LAYOUTS: readonly Layout[] = [
  { id: 'lykia', name: mark('Sade Lykia'), hint: mark('KUZGUN’un kendi düzeni: her şey tek satırda, altta çubuk yok'), bars: bars(false, true, false, false, false), density: 'balanced' },
  { id: 'minimal', name: mark('Yalın'), hint: mark('Yalnız sekmeler ve adres'), bars: bars(false, false, false, false, false), density: 'roomy' },
  { id: 'balanced', name: mark('Dengeli'), hint: mark('İki satır, altta durum çubuğu'), bars: bars(true, false, false, false, false), density: 'balanced' },
  { id: 'compact', name: mark('Kompakt'), hint: mark('Sekmeler ve adres tek satırda'), bars: bars(true, true, false, false, false), density: 'compact' },
  { id: 'productivity', name: mark('Verimlilik'), hint: mark('Solda gruplu sekmeler, üstte yer imleri'), bars: bars(true, false, true, true, true), density: 'compact' },
  { id: 'focus', name: mark('Odak'), hint: mark('Tek satır, geniş aralıklar'), bars: bars(false, true, false, false, false), density: 'roomy' },
];

/** What the plain arrangement changes in somebody's settings; everything else stays theirs. */
export const plainLykia = (settings: Settings): Settings => ({ ...settings, ...LAYOUTS[0]!.bars, group_tabs: settings.group_tabs, toolbar: ['lock'] });

/** What of the window an own layout holds. */
export const keptLayout = (name: string, s: Settings, theme: Theme): SavedLayout => ({
  name,
  show_status_bar: s.show_status_bar,
  compact_bar: s.compact_bar,
  bookmarks_bar: s.bookmarks_bar,
  vertical_tabs: s.vertical_tabs,
  group_tabs: s.group_tabs,
  density: theme.density,
  toolbar: [...s.toolbar],
  tab_width: s.tab_width,
  rail_width: s.rail_width,
  panel_width: s.panel_width,
});

/** The part of it that stands in the settings. */
export const wornLayout = ({ name: _, density: __, ...settings }: SavedLayout): Omit<SavedLayout, 'name' | 'density'> => settings;

/** The arrangement on screen, or null when the user has made their own. */
export function layoutOf(settings: Settings, theme: Theme): string | null {
  return LAYOUTS.find((l) => l.density === theme.density && (Object.keys(l.bars) as (keyof Bars)[]).every((k) => settings[k] === l.bars[k]))?.id ?? null;
}
