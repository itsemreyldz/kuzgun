// Tabs, the empty state and the questions asked of it. No side effects.
import { mark, tx, type Lang } from '../lib/lang';
import { type Parked, type SpaceId } from '../lib/spaces';
import { type Ambient } from '../lib/ambient';
import { type BasketItem } from '../lib/basket';
import { titleFor } from '../lib/url';
import { type News, type DownloadItem, type PulseStatus, type SessionTab, type ShieldEvent, type Tab, type TabError } from '../lib/types';
import { type Phase, type PageModes, type SplitState, MAX_LIVE_PAGES, type SummaryState, type UIState } from './types';
import { memo } from './memo';

export const newTabTitle = () => tx('Yeni Sekme');
const VIEW_TITLES = { settings: mark('Ayarlar'), canvas: mark('Çalışma tuvali'), studio: mark('Stüdyo'), health: mark('Sistem Durumu'), history: mark('Geçmiş'), downloads: mark('İndirmeler') };
export const viewTitle = (view: NonNullable<Tab['view']>) => tx(VIEW_TITLES[view]);
export const RELEASES_URL = 'https://github.com/itsemreyldz/kuzgun/releases/latest';
export const newId = () => `t${Date.now().toString(36)}${(memo.tabCounter++).toString(36)}`;

export function makeTab(over: Partial<Tab> & Pick<Tab, 'id'>): Tab {
  const url = over.url ?? '';
  return {
    url,
    title: url ? titleFor(url) : newTabTitle(),
    isPrivate: false,
    pinned: false,
    tag: null,
    asleep: false,
    lastActive: Date.now(),
    error: null,
    dark: false,
    playing: false,
    muted: false,
    volume: 100,
    alarmAt: null,
    ...over,
  };
}

export const emptySummary: SummaryState = { status: 'idle', url: '', result: null, error: null };
export const noSplit: SplitState = { enabled: false, left: null, right: null, ratio: 0.5, orientation: 'row' };
export const closedOverlays = {
  xray: false,
  themeOpen: false,
  overviewOpen: false,
  panel: null,
  paletteOpen: false,
  shieldOpen: false,
  clearOpen: false,
  editingBookmark: null,
  tool: null,
  dragTab: null,
  sweeping: null,
} as const;
export const idlePulse: PulseStatus = { active: false, manual: false, detected: false };

export const initial = {
  /** The tab whose page is full screen (see `fullscreen` in the store types). */
  fullscreen: null as string | null,
  phase: 'booting' as Phase,
  info: null,
  lang: 'tr' as Lang,
  vault: null,
  error: null,
  busy: false,
  toast: null,
  ghost: false,
  syncFile: null,
  passkeyWaiting: false,
  dockOpen: null,
  dockLive: [] as string[],
  canvasPages: [] as { id: string; url: string }[],
  switcher: null,
  mini: false,
  miniOnTop: true,
  ambient: 'home' as Ambient,
  sunset: false,
  revealed: false,
  space: 'daily' as SpaceId,
  parked: {} as Parked,
  news: null as News | null,
  openWifi: false,
  ...closedOverlays,
  addressFocus: 0,
  tabs: [] as Tab[],
  activeTabId: null,
  split: noSplit,
  stats: null,
  events: [] as ShieldEvent[],
  lastSeq: 0,
  update: null,
  updateProgress: null,
  updateHiddenUntil: 0,
  summary: emptySummary,
  downloads: [] as DownloadItem[],
  restore: null,
  welcome: false,
  welcomeNote: null,
  pulse: idlePulse,
  pageModes: {} as Record<string, PageModes>,
  basket: [] as BasketItem[],
  mediaPages: {} as Record<string, string[]>,
};

// ───────────────────────────── selectors ─────────────────────────────

/** Ids of the tabs currently on screen. */
export function visibleIds(s: Pick<UIState, 'split' | 'activeTabId'>): string[] {
  const ids = s.split.enabled ? [s.split.left, s.split.right] : [s.activeTabId];
  return ids.filter((id): id is string => !!id);
}

export const activeTab = (s: Pick<UIState, 'tabs' | 'activeTabId'>): Tab | undefined =>
  s.tabs.find((t) => t.id === s.activeTabId);

/** A tab that owns a native page webview right now. */
/** Errors KUZGUN raised itself to stop a page. */
export const HELD_BACK: TabError['code'][] = ['blocked', 'lookalike', 'insecure', 'focus', 'tunnel', 'crashed', 'frozen'];

export const isLive = (t: Tab): boolean => !!t.url && !t.asleep && !['blocked', 'lookalike', 'focus', 'tunnel'].includes(t.error?.code ?? '');

export const canSleep = (t: Tab, visible: string[]): boolean => isLive(t) && !t.pinned && !t.isPrivate && !visible.includes(t.id);

/** Hidden this long, a page is frozen (long before it is unloaded). */
export const SUSPEND_AFTER_MS = 2 * 60_000;

export const canSuspend = (t: Tab, visible: string[]): boolean => canSleep(t, visible) && !t.asleep && !t.suspended && !t.playing;

export function nextSuspendAt(s: Pick<UIState, 'tabs' | 'split' | 'activeTabId' | 'vault'>): number | null {
  if (!s.vault?.data.settings.memory_saver) return null;
  const visible = visibleIds(s);
  const due = s.tabs.filter((t) => canSuspend(t, visible)).map((t) => t.lastActive + SUSPEND_AFTER_MS);
  return due.length ? Math.min(...due) : null;
}

/** When the next background tab becomes due for sleep, or `null` if none will. */
export function nextSleepAt(s: Pick<UIState, 'tabs' | 'split' | 'activeTabId' | 'vault'>): number | null {
  const settings = s.vault?.data.settings;
  if (!settings?.memory_saver) return null;
  const visible = visibleIds(s);
  const due = s.tabs.filter((t) => canSleep(t, visible)).map((t) => t.lastActive + settings.sleep_after_minutes * 60_000);
  return due.length ? Math.min(...due) : null;
}

/** What is worth offering again after the next unlock: never private tabs. */
export function sessionOf(tabs: Tab[]): SessionTab[] {
  return tabs
    .filter((t) => !t.isPrivate && t.url)
    .map((t) => ({ url: t.url, title: t.title, pinned: t.pinned, tag: t.tag, ...(t.container ? { container: t.container } : {}), ...(t.tunnel ? { tunnel: t.tunnel } : {}) }));
}

/** The session of every work space, each tab marked with where it belongs. */
/** An open network, with the extra care for it switched on. */
export function publicNetwork(s: Pick<UIState, 'openWifi' | 'vault'>): boolean {
  return s.openWifi && s.vault?.data.settings.public_wifi_shield !== false;
}

export function wholeSession(s: Pick<UIState, 'tabs' | 'space' | 'parked'>): SessionTab[] {
  const marked = (space: SpaceId, tabs: Tab[]) => sessionOf(tabs).map((t) => (space === 'daily' ? t : { ...t, space }));
  return [
    ...marked(s.space, s.tabs),
    ...Object.entries(s.parked).flatMap(([space, p]) => marked(space as SpaceId, p.tabs)),
  ];
}

/** Pinned tabs always sit in front. */
export const pinnedFirst = (tabs: Tab[]): Tab[] => [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];

export function enforceLiveLimit(tabs: Tab[], visible: string[]): Tab[] {
  let excess = tabs.filter(isLive).length - MAX_LIVE_PAGES;
  if (excess <= 0) return tabs;
  // Least recently used first; private pages (whose state cannot be reloaded) last.
  const victims = tabs
    .filter((t) => isLive(t) && !visible.includes(t.id))
    .sort((a, b) => Number(a.isPrivate) - Number(b.isPrivate) || a.lastActive - b.lastActive)
    .slice(0, excess)
    .map((t) => t.id);
  return tabs.map((t) => (victims.includes(t.id) ? { ...t, asleep: true } : t));
}
