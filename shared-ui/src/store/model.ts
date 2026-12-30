// Tabs, the empty state and the questions asked of it. No side effects.
import { mark, tx, type Lang } from '../lib/lang';
import { type Parked, type SpaceId } from '../lib/spaces';
import { type Ambient } from '../lib/ambient';
import { type BasketItem } from '../lib/basket';
import type { Grant, Want } from '../lib/types/sites';
import { hostKey } from '../lib/site';
import { titleFor } from '../lib/url';
import { type News, type DownloadItem, type PulseStatus, type SessionTab, type ShieldEvent, type Tab, type TabError, type UpdateStatus, type UsageStatus } from '../lib/types';
import { type Phase, type PageModes, type SplitState, MAX_LIVE_PAGES, type SummaryState, type UIState } from './types';
import { memo } from './memo';

export const newTabTitle = () => tx('Yeni sekme');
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
  peek: null,
} as const;
export const noUpdate: UpdateStatus = { stage: 'idle', reason: null, version: null, date: null, notes: null, size: null, received: 0, metered: false, checked_ms: 0, installed: null, news: false };
export const idlePulse: PulseStatus = { active: false, manual: false, detected: false };

export const initial = {
  /** The tab whose page is full screen (see `fullscreen` in the store types). */
  fullscreen: null as string | null,
  usage: null as UsageStatus | null,
  phase: 'booting' as Phase,
  info: null,
  lang: 'tr' as Lang,
  vault: null,
  error: null,
  busy: false,
  toast: null,
  offer: null,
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
  small: null,
  closing: null as string[] | null,
  ...closedOverlays,
  calm: false,
  addressFocus: 0,
  tabs: [] as Tab[],
  activeTabId: null,
  split: noSplit,
  stats: null,
  events: [] as ShieldEvent[],
  lastSeq: 0,
  updater: noUpdate,
  settingsSection: null,
  settingsRow: null,
  updateHiddenUntil: 0,
  summary: emptySummary,
  downloads: [] as DownloadItem[],
  restore: null,
  cutOff: null,
  welcome: false,
  welcomeNote: null,
  pulse: idlePulse,
  pageModes: {} as Record<string, PageModes>,
  basket: [] as BasketItem[],
  mediaPages: {} as Record<string, string[]>,
  films: {} as Record<string, string>,
  filmChoice: null,
  grants: [] as Grant[],
  asked: {} as Record<string, { origin: string; what: Want }[]>,
  shieldPauses: {} as Record<string, number>,
  onBattery: false,
  strained: false,
  copied: null,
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
export const HELD_BACK: TabError['code'][] = ['blocked', 'lookalike', 'insecure', 'focus', 'tunnel', 'crashed', 'frozen', 'resend'];

export const isLive = (t: Tab): boolean => !!t.url && !t.asleep && !t.error?.gone && !['blocked', 'lookalike', 'focus', 'tunnel'].includes(t.error?.code ?? '');

export const canSleep = (t: Tab, visible: string[], never: string[] = []): boolean =>
  isLive(t) && !t.pinned && !t.isPrivate && !visible.includes(t.id) && !(never.length > 0 && never.includes(hostKey(t.url)));

/** What only decorates is left out: on battery where the user wants that, and while memory is short. */
export const sparing = (s: Pick<UIState, 'vault' | 'onBattery' | 'strained'>): boolean => s.strained || (s.onBattery && !!s.vault?.data.settings.battery_saver);

/** How long a hidden page may stay as it is. On battery it rests sooner, if the user left that on. */
export function restAfter(s: Pick<UIState, 'vault' | 'onBattery'>): { freeze: number; unload: number } {
  const settings = s.vault?.data.settings;
  const minutes = settings?.sleep_after_minutes ?? 30;
  return s.onBattery && settings?.battery_saver ? { freeze: SUSPEND_AFTER_MS / 2, unload: Math.min(minutes, BATTERY_MINUTES) * 60_000 } : { freeze: SUSPEND_AFTER_MS, unload: minutes * 60_000 };
}

/** Hidden this long, a page is frozen (long before it is unloaded). */
export const SUSPEND_AFTER_MS = 2 * 60_000;
/** On battery a hidden page is unloaded after this many minutes at the latest. */
export const BATTERY_MINUTES = 10;

export const canSuspend = (t: Tab, visible: string[], never: string[] = []): boolean => canSleep(t, visible, never) && !t.asleep && !t.suspended && !t.playing;

export function nextSuspendAt(s: Pick<UIState, 'tabs' | 'split' | 'activeTabId' | 'vault' | 'onBattery'>): number | null {
  const settings = s.vault?.data.settings;
  if (!settings?.memory_saver) return null;
  const visible = visibleIds(s);
  const due = s.tabs.filter((t) => canSuspend(t, visible, settings.never_sleep)).map((t) => t.lastActive + restAfter(s).freeze);
  return due.length ? Math.min(...due) : null;
}

/** When the next background tab becomes due for sleep, or `null` if none will. */
export function nextSleepAt(s: Pick<UIState, 'tabs' | 'split' | 'activeTabId' | 'vault' | 'onBattery'>): number | null {
  const settings = s.vault?.data.settings;
  if (!settings?.memory_saver) return null;
  const visible = visibleIds(s);
  const due = s.tabs.filter((t) => canSleep(t, visible, settings.never_sleep)).map((t) => t.lastActive + restAfter(s).unload);
  return due.length ? Math.min(...due) : null;
}

/** What is worth offering again after the next unlock: never private tabs. */
export function sessionOf(tabs: Tab[]): SessionTab[] {
  return tabs
    .filter((t) => !t.isPrivate && t.url)
    .map((t) => ({ url: t.url, title: t.title, pinned: t.pinned, tag: t.tag, ...(t.container ? { container: t.container } : {}), ...(t.tunnel ? { tunnel: t.tunnel } : {}), ...(t.group ? { group: t.group } : {}) }));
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

/** An interrupted transfer can still need the original WebView to resume. */
export function busyPage(t: Tab, downloads: DownloadItem[]): boolean {
  return t.playing || !!t.floating || !!t.opened || downloads.some((d) => d.pane === t.id && (d.state === 'active' || d.state === 'paused' || d.state === 'interrupted'));
}

export const sleepPage = (t: Tab): Tab => ({ ...t, asleep: true, suspended: false, playing: false, floating: false, draft: false });

/** Allocate page slots before publishing any state change, including wakes and split view.
 * The native limit also reserves four slots each for the dock and canvas. */
export function enforceLiveLimit(before: UIState, change: Partial<UIState>): Partial<UIState> {
  const tabs = change.tabs;
  if (!tabs || tabs.length <= MAX_LIVE_PAGES) return change;
  const live = tabs.filter(isLive);
  const excess = live.length - MAX_LIVE_PAGES;
  if (excess <= 0) return change;
  const visible = visibleIds({ split: change.split ?? before.split, activeTabId: change.activeTabId === undefined ? before.activeTabId : change.activeTabId });
  const downloads = change.downloads ?? before.downloads;
  // The limit is real: a site kept awake goes last, but it goes before a new page cannot open.
  const never = before.vault?.data.settings.never_sleep ?? [];
  const kept = (t: Tab) => never.length > 0 && never.includes(hostKey(t.url));
  const candidates = live
    .filter((t) => !visible.includes(t.id) && !t.isPrivate && !busyPage(t, downloads))
    .sort((a, b) => Number(kept(a)) - Number(kept(b)) || Number(a.pinned) - Number(b.pinned) || a.lastActive - b.lastActive);
  const victims = new Set(candidates.slice(0, excess).map((t) => t.id));
  if (victims.size < excess) {
    // All remaining slots are protected. Defer newly requested pages, never
    // destroy a playing page, a transfer or a private document to make room.
    const existing = new Set(before.tabs.filter(isLive).map((t) => t.id));
    for (const t of live) {
      if (victims.size === excess) break;
      if (!existing.has(t.id)) victims.add(t.id);
    }
  }
  return { ...change, tabs: tabs.map((t) => victims.has(t.id) ? sleepPage(t) : t) };
}
