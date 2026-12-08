import { isLang, loadLanguage, tx, locale, type Lang } from './lib/lang';
import { create } from 'zustand';
import { bridge, isNativeShell, requestAttention, setNativeTitle, toCmdError } from './lib/bridge';
import { applyTheme } from './lib/theme';
import { isDockPane } from './lib/dock';
import { savedSpace, type Parked, type SpaceId } from './lib/spaces';
import { thumbs } from './lib/thumbs';
import type { ContainerId } from './lib/containers';
import { isDistracting, VOLUME_FACTOR, warmthFor, type Ambient } from './lib/ambient';
import { panes } from './lib/panes';
import { OPEN_RING_EVENT } from './lib/radial';
import { add as addItems, type BasketItem } from './lib/basket';
import { normalizeInput, searchBase, titleFor } from './lib/url';
import { siteOf } from './lib/site';
import { DECOY_TITLES, errorText } from './i18n';
import type {
  News,
  PinnedSite,
  AppInfo,
  AppUpdate,
  CmdError,
  DownloadItem,
  PageSummary,
  PaneEvent,
  PulseStatus,
  Region,
  SessionTab,
  Settings,
  ShieldEvent,
  ShieldStats,
  ShortcutAction,
  Tab,
  TabError,
  Theme,
  ThemePreset,
  ToolDialog,
  VaultData,
  VaultView,
} from './lib/types';

export type Phase = 'booting' | 'native_required' | 'onboarding' | 'locked' | 'unlocked';
export type SplitOrientation = 'row' | 'col';
export type Panel = 'bookmarks' | 'history' | 'downloads' | 'settings' | 'passwords' | 'records' | 'sync' | 'extensions' | 'page' | 'ai' | 'media' | 'station' | 'basket' | 'bag' | 'auto' | 'summary';

/** Reading aids that are on inside a tab's page; gone when the page changes. */
export type PageMode = 'ruler' | 'cinema' | 'contents' | 'radar';
export type PageModes = Partial<Record<PageMode, boolean>>;
const MODE_TOOL: Record<PageMode, string> = { ruler: 'ruler', cinema: 'cinema', contents: 'toc', radar: 'radar' };
const MODE_MISSING: Record<PageMode, string> = {
  get ruler() {
    return tx('Okuma perdesi bu sayfada açılamadı.');
  },
  get cinema() {
    return tx('Bu sayfada görünen bir video yok.');
  },
  get contents() {
    return tx('Bu sayfada başlık bulunamadı.');
  },
  get radar() {
    return tx('Bu sayfada işaretlenecek başlık veya eşleşme yok.');
  },
};
const MAX_CLOSED_TABS = 25;

interface ClosedTab {
  url: string;
  tag: string | null;
  container?: ContainerId;
  /** Id of the tab it sat after. */
  after: string | undefined;
}

/** Share of its chosen volume a playing tab keeps while a newer one plays. */
export const DUCK_FACTOR = 0.2;

export interface SplitState {
  enabled: boolean;
  /** Tab ids shown first / second while split; one of them is the active tab. */
  left: string | null;
  right: string | null;
  /** share of the first pane */
  ratio: number;
  orientation: SplitOrientation;
}

export const SPLIT_MIN = 0.3;
export const SPLIT_MAX = 0.7;
/** Native page webviews kept alive at once; older ones are put to sleep. */
export const MAX_LIVE_PAGES = 24;
export const VISIT_DELAY_MS = 1200;
export const SESSION_DELAY_MS = 800;

export interface SummaryState {
  status: 'idle' | 'loading' | 'done' | 'error';
  url: string;
  result: PageSummary | null;
  error: string | null;
}

const MAX_EVENTS = 200;
const newTabTitle = () => tx('Yeni Sekme');
const RELEASES_URL = 'https://github.com/itsemreyldz/kuzgun/releases/latest';
let tabCounter = 0;
const newId = () => `t${Date.now().toString(36)}${(tabCounter++).toString(36)}`;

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

export interface UIState {
  phase: Phase;
  info: AppInfo | null;
  /** Interface language. */
  lang: Lang;
  setLanguage: (lang: Lang) => Promise<void>;
  vault: VaultView | null;
  error: CmdError | null;
  busy: boolean;
  toast: string | null;

  ghost: boolean;
  xray: boolean;
  themeOpen: boolean;
  panel: Panel | null;
  paletteOpen: boolean;
  shieldOpen: boolean;
  clearOpen: boolean;
  tool: ToolDialog | null;
  pulse: PulseStatus;
  /** Bumped whenever the address bar should take the keyboard. */
  addressFocus: number;
  editingBookmark: string | null;

  tabs: Tab[];
  activeTabId: string | null;
  split: SplitState;

  stats: ShieldStats | null;
  events: ShieldEvent[];
  lastSeq: number;
  update: AppUpdate | null;
  summary: SummaryState;
  downloads: DownloadItem[];
  /** Tabs from the previous session, offered until restored or dismissed. */
  restore: SessionTab[] | null;

  boot: () => Promise<void>;
  createVault: (password: string, settings: Settings, preset?: ThemePreset) => Promise<boolean>;
  unlock: (password: string) => Promise<boolean>;
  unlockWithDevice: () => Promise<void>;
  restoreVault: (path: string, password: string) => Promise<void>;
  fillPersona: () => Promise<void>;
  lock: () => Promise<void>;

  newTab: (opts?: { isPrivate?: boolean; url?: string; after?: string; tag?: string | null; from?: string; container?: ContainerId }) => string;
  closeTab: (id: string) => void;
  /** Bring back the most recently closed tab (never a private one). */
  reopenTab: () => void;
  /** The window is the small corner strip. */
  mini: boolean;
  miniOnTop: boolean;
  setMini: (on: boolean) => void;
  setMiniOnTop: (on: boolean) => void;
  /** Play or pause what a tab has on it. */
  mediaToggle: (id: string, play: boolean) => Promise<void>;
  /** Ambient mode of this session. */
  ambient: Ambient;
  setAmbient: (mode: Ambient) => void;
  /** The evening look is on. */
  sunset: boolean;
  setSunset: (on: boolean) => void;
  /** Show the tabs a mode hid. */
  revealed: boolean;
  toggleRevealed: () => void;
  /** The Ctrl+Tab choice in progress. */
  switcher: { ids: string[]; index: number; fromPage: boolean } | null;
  openSwitcher: (step: number, fromPage?: boolean) => void;
  moveSwitcher: (step: number) => void;
  commitSwitcher: (id?: string) => void;
  cancelSwitcher: () => void;
  /** The work space on screen; the others wait in `parked` with their pages closed. */
  space: SpaceId;
  parked: Parked;
  switchSpace: (id: SpaceId) => void;
  /** The tab the sweeper keeps, while its dialog is open. */
  sweeping: string | null;
  openSweep: (keep?: string) => void;
  closeSweep: () => void;
  runSweep: (ids: string[]) => void;
  /** Address of the pinned app shown in the side pane. */
  dockOpen: string | null;
  /** Pinned apps whose page exists in this session. */
  dockLive: string[];
  openDock: (url: string) => void;
  closeDock: () => void;
  pinToDock: (tabId: string) => Promise<void>;
  unpinDock: (url: string) => Promise<void>;
  describeBookmark: (id: string, note: string, cover: string) => Promise<boolean>;
  pageModes: Record<string, PageModes>;
  setPageMode: (mode: PageMode, on: boolean, term?: string) => Promise<void>;
  /** Keep the right-clicked element of a page hidden. */
  hideElement: (id: string) => Promise<void>;
  closeOtherTabs: (id: string) => void;
  selectTab: (id: string) => void;
  cycleTab: (step: 1 | -1) => void;
  togglePin: (id: string) => void;
  setTag: (id: string, tag: string | null) => void;
  sleepTab: (id: string) => void;
  /** Close the page and show the start page in this tab. */
  goHome: (id: string) => void;
  toggleMute: (id: string) => void;
  setVolume: (id: string, volume: number) => void;
  /** Visit an address despite the imitation warning. */
  proceedLookalike: (id: string) => Promise<void>;
  /** Put a tab away until `wakeMs`. */
  snooze: (id: string, wakeMs: number) => Promise<void>;
  wakeSnoozed: () => Promise<void>;
  cancelSnooze: (id: string) => Promise<void>;
  /** Start (minutes) or stop (null) a tab's countdown. */
  setAlarm: (id: string, minutes: number | null) => void;
  fireAlarms: () => void;
  /** Show tab `id` on one side of a split view. */
  splitWith: (id: string, side: 'left' | 'right') => void;
  /** The tab being dragged; drop zones appear over the page area while set. */
  dragTab: string | null;
  setDragTab: (id: string | null) => void;
  /** Drag and drop in the tab list: place `id` before `target`. */
  moveTab: (id: string, target: string) => void;
  sleepIdleTabs: () => Promise<void>;
  suspendIdleTabs: () => Promise<void>;
  navigate: (id: string, input: string) => Promise<void>;
  pageAction: (action: 'back' | 'forward' | 'reload') => Promise<void>;
  /** Something happened inside a native page webview. */
  applyPaneEvent: (ev: PaneEvent) => void;
  runShortcut: (action: ShortcutAction) => void;
  focusAddress: () => void;

  toggleXray: () => void;
  setXray: (on: boolean) => void;
  setGhost: (on: boolean) => Promise<void>;
  toggleGhost: () => Promise<void>;
  /** The shell changed the vault (device sync): show it. */
  adoptVault: (view: VaultView) => void;
  setThemeOpen: (open: boolean) => void;
  setPanel: (panel: Panel | null) => void;
  setPalette: (open: boolean) => void;
  setShieldOpen: (open: boolean) => void;
  setClearOpen: (open: boolean) => void;
  saveTheme: (theme: Theme) => Promise<boolean>;
  saveSettings: (settings: Settings) => Promise<boolean>;
  setSplit: (patch: Partial<SplitState>) => void;
  toggleSplit: () => void;
  runMacro: (index: number) => void;
  pollShield: () => Promise<void>;
  setSiteShield: (url: string, enabled: boolean) => Promise<void>;
  summarize: () => Promise<void>;
  closeSummary: () => void;

  bookmarkCurrent: () => Promise<void>;
  addBookmark: (title: string, url: string, folder?: string) => Promise<boolean>;
  updateBookmark: (id: string, title: string, url: string, folder: string) => Promise<boolean>;
  removeBookmark: (id: string) => Promise<void>;
  createFolder: (name: string) => Promise<boolean>;
  renameFolder: (from: string, to: string) => Promise<boolean>;
  removeFolder: (name: string) => Promise<void>;
  setEditingBookmark: (id: string | null) => void;
  removeHistory: (url: string) => Promise<void>;
  clearHistory: () => Promise<void>;

  refreshDownloads: () => Promise<void>;
  downloadAction: (id: number, action: 'cancel' | 'save' | 'remove' | 'reveal') => Promise<void>;
  clearSession: (clearHistory: boolean) => Promise<void>;
  restoreSession: () => void;
  dismissRestore: () => void;

  openTool: (tool: ToolDialog | null) => void;
  toggleForceDark: () => Promise<void>;
  /** `lens`: translate the marked part instead of copying it. */
  readArea: (lens?: boolean) => Promise<void>;
  /** Recognise the selected part of the captured page; the text goes to the clipboard. */
  finishRead: (region: Region) => Promise<void>;
  shareSelection: () => Promise<void>;
  screenshot: (full: boolean) => Promise<void>;
  /** Rewrite the clipboard as plain text, dropping fonts and colours. */
  plainClipboard: () => Promise<void>;
  basket: BasketItem[];
  addToBasket: (values: string[]) => void;
  /** Addresses of each tab that played something savable. */
  mediaPages: Record<string, string[]>;
  showQr: () => Promise<void>;
  rotateIdentity: () => Promise<void>;
  importBookmarks: (sources: string[]) => Promise<void>;
  /** Add tabs brought from another browser, not yet loaded. */
  addAsleep: (pages: { url: string; title: string }[]) => void;
  /** Write the open tabs into the vault now (before they are sent to another device). */
  flushSession: () => Promise<void>;
  /** The network in use has no password. */
  openWifi: boolean;
  /** Open an unencrypted page held back on an open network. */
  proceedInsecure: (id: string) => Promise<void>;
  /** Headlines fetched this session; never written to disk. */
  news: News | null;
  setPins: (pins: PinnedSite[]) => Promise<boolean>;
  addFeed: (url: string) => Promise<boolean>;
  removeFeed: (url: string) => Promise<boolean>;
  loadNews: () => Promise<void>;
  copyText: (text: string, done: string) => Promise<void>;
  toggleGameMode: () => Promise<void>;
  applyPulse: (status: PulseStatus) => void;
  /** Game mode: discard every page that is not on screen. */
  sleepBackgroundTabs: () => Promise<void>;

  checkUpdates: () => Promise<void>;
  installUpdate: () => Promise<void>;
  showToast: (msg: string | null) => void;
  clearError: () => void;
}

const emptySummary: SummaryState = { status: 'idle', url: '', result: null, error: null };
const noSplit: SplitState = { enabled: false, left: null, right: null, ratio: 0.5, orientation: 'row' };
const closedOverlays = {
  xray: false,
  themeOpen: false,
  panel: null,
  paletteOpen: false,
  shieldOpen: false,
  clearOpen: false,
  editingBookmark: null,
  tool: null,
  dragTab: null,
  sweeping: null,
} as const;
const idlePulse: PulseStatus = { active: false, manual: false, detected: false };

const initial = {
  phase: 'booting' as Phase,
  info: null,
  lang: 'tr' as Lang,
  vault: null,
  error: null,
  busy: false,
  toast: null,
  ghost: false,
  dockOpen: null,
  dockLive: [] as string[],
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
  summary: emptySummary,
  downloads: [] as DownloadItem[],
  restore: null,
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
const HELD_BACK: TabError['code'][] = ['blocked', 'lookalike', 'insecure'];

export const isLive = (t: Tab): boolean => !!t.url && !t.asleep && t.error?.code !== 'blocked' && t.error?.code !== 'lookalike';

const canSleep = (t: Tab, visible: string[]): boolean => isLive(t) && !t.pinned && !t.isPrivate && !visible.includes(t.id);

/** Hidden this long, a page is frozen (long before it is unloaded). */
export const SUSPEND_AFTER_MS = 2 * 60_000;

const canSuspend = (t: Tab, visible: string[]): boolean => canSleep(t, visible) && !t.asleep && !t.suspended && !t.playing;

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
    .map((t) => ({ url: t.url, title: t.title, pinned: t.pinned, tag: t.tag, ...(t.container ? { container: t.container } : {}) }));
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
const pinnedFirst = (tabs: Tab[]): Tab[] => [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];

function enforceLiveLimit(tabs: Tab[], visible: string[]): Tab[] {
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

// ───────────────────────────── ambient modes ─────────────────────────────

/** Tabs an ambient mode keeps out of the strip: distracting ones not on screen. */
export function hiddenIds(s: Pick<UIState, 'ambient' | 'revealed' | 'tabs' | 'split' | 'activeTabId'>): string[] {
  if (s.ambient === 'home' || s.revealed) return [];
  const shown = visibleIds(s);
  return s.tabs.filter((t) => !shown.includes(t.id) && isDistracting(t.url)).map((t) => t.id);
}

/** Tabs night mode itself turned dark, to be turned back. */
const darkened = new Set<string>();

type Look = Pick<UIState, 'ambient' | 'sunset' | 'vault'>;
const warmthNow = (s: Look) => warmthFor(s.vault?.data.settings.warm_filter ?? 0, s.ambient, s.sunset);

/** Give one page the current light (and, at night, the dark). */
function dressPage(id: string) {
  const s = useUI.getState();
  const t = s.tabs.find((x) => x.id === id);
  if (!t?.url || t.error) return;
  if (!t.asleep) void bridge.paneTool(id, 'warm', [warmthNow(s)])?.catch(() => {});
  if (s.ambient === 'night' && !t.dark) {
    darkened.add(id);
    void bridge.paneForceDark(id, true)?.catch(() => {});
    useUI.setState((now) => ({ tabs: now.tabs.map((x) => (x.id === id ? { ...x, dark: true } : x)) }));
  }
}

/** Apply a change of mode or of sunset to everything that is open. */
function applyAmbient() {
  const s = useUI.getState();
  void bridge.noticesQuiet(s.ambient !== 'home' || s.sunset)?.catch(() => {});
  if (s.ambient !== 'night') {
    for (const id of darkened) {
      if (!s.tabs.some((t) => t.id === id)) continue;
      void bridge.paneForceDark(id, false)?.catch(() => {});
      useUI.setState((now) => ({ tabs: now.tabs.map((x) => (x.id === id ? { ...x, dark: false } : x)) }));
    }
    darkened.clear();
  }
  for (const t of s.tabs) dressPage(t.id);
  syncAudio();
}

// ───────────────────────────── sound ─────────────────────────────

/** Playing tabs, oldest first: the newest one keeps its volume. */
let playOrder: string[] = [];
/** What the shell was last told per tab (`muted:volume`). */
const sentAudio = new Map<string, string>();

/** Push each page's mute and loudness to the shell when they differ from what it has. */
function syncAudio() {
  const s = useUI.getState();
  const duck = !!s.vault?.data.settings.auto_duck;
  const audible = s.tabs.filter((t) => isLive(t) && t.playing && !t.muted).map((t) => t.id);
  playOrder = [...playOrder.filter((id) => audible.includes(id)), ...audible.filter((id) => !playOrder.includes(id))];
  const newest = playOrder[playOrder.length - 1];
  for (const t of s.tabs) {
    if (!isLive(t)) continue;
    const ducked = duck && t.id !== newest && playOrder.includes(t.id);
    const factor = VOLUME_FACTOR[s.ambient];
    const own = ducked ? t.volume * DUCK_FACTOR : t.volume;
    // A silent mode mutes and leaves the level alone.
    const muted = t.muted || factor === 0;
    const volume = Math.round(factor === 0 ? own : own * factor);
    const key = `${muted}:${volume}`;
    if ((sentAudio.get(t.id) ?? 'false:100') === key) continue;
    sentAudio.set(t.id, key);
    void bridge.paneSetAudio(t.id, muted, volume).catch(() => sentAudio.delete(t.id));
  }
}

// ───────────────────────────── debounced persistence ─────────────────────────────

const visitTimers = new Map<string, ReturnType<typeof setTimeout>>();
let sessionTimer: ReturnType<typeof setTimeout> | null = null;
let savedSession = '';
let listening = false;

function cancelTimers() {
  for (const t of visitTimers.values()) clearTimeout(t);
  visitTimers.clear();
  if (sessionTimer) clearTimeout(sessionTimer);
  sessionTimer = null;
}

const patchData = (vault: VaultView | null, patch: Partial<VaultData>): VaultView | null =>
  vault && { ...vault, data: { ...vault.data, ...patch } };

/** Record a page in the encrypted history once its title has settled. */
function scheduleVisit(id: string) {
  clearTimeout(visitTimers.get(id));
  visitTimers.set(
    id,
    setTimeout(async () => {
      visitTimers.delete(id);
      const s = useUI.getState();
      const tab = s.tabs.find((t) => t.id === id);
      if (!tab?.url || tab.isPrivate || tab.error || s.ghost || !s.vault?.data.settings.save_history) return;
      try {
        const entry = await bridge.historyRecord(tab.url, tab.title);
        if (!entry) return;
        useUI.setState((now) => ({
          vault: patchData(now.vault, {
            history: [entry, ...(now.vault?.data.history ?? []).filter((h) => h.url !== entry.url)],
          }),
        }));
      } catch {
        /* history is best-effort */
      }
    }, VISIT_DELAY_MS),
  );
}

async function saveSessionNow() {
  if (sessionTimer) clearTimeout(sessionTimer);
  sessionTimer = null;
  const s = useUI.getState();
  if (s.phase !== 'unlocked' || s.ghost) return;
  const tabs = wholeSession(s);
  // While the previous session is still on offer, an empty browser must not erase it.
  if (tabs.length === 0 && s.restore) return;
  const key = JSON.stringify(tabs);
  if (key === savedSession) return;
  savedSession = key;
  try {
    await bridge.sessionSave(tabs);
  } catch {
    savedSession = '';
  }
}

function scheduleSessionSave() {
  if (sessionTimer) clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => void saveSessionNow(), SESSION_DELAY_MS);
}

export const useUI = create<UIState>((set, get) => {
  const patchTab = (id: string, f: (t: Tab) => Tab) =>
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? f(t) : t)) }));

  const fail = (e: unknown) => {
    const err = toCmdError(e);
    set({ toast: errorText(err.code, err.message) });
  };

  /** Run a vault command that returns the new view; `false` (and a toast) on failure. */
  const vaultOp = async (op: () => Promise<VaultView>, done?: string): Promise<boolean> => {
    try {
      const vault = await op();
      set(done ? { vault, toast: done } : { vault });
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };

  /** Counts settings changes, to tell an answer that has been overtaken. */
  let settingsTurn = 0;

  /** Closed tabs of this session, newest last; memory only. */
  let closed: ClosedTab[] = [];
  /** A tab starts in the dark when every page does. */
  const withDefaults = (t: Tab): Tab => (get().vault?.data.settings.auto_dark ? { ...t, dark: true } : t);
  const forgetModes = (id: string) => {
    if (get().pageModes[id]) set((s) => ({ pageModes: Object.fromEntries(Object.entries(s.pageModes).filter(([k]) => k !== id)) }));
  };
  /** What a freshly loaded page gets back: half-written text and new-paragraph marks. */
  const settle = (id: string) => {
    const tab = get().tabs.find((t) => t.id === id);
    const settings = get().vault?.data.settings;
    if (!tab?.url || tab.isPrivate || !settings) return;
    if (settings.form_recovery) {
      void bridge.paneFormRestore(id, tab.url).then((n) => n > 0 && set({ toast: tx('Yarım kalan yazınız geri getirildi.') }), () => {});
    }
    if (settings.change_highlight && settings.save_history) {
      void bridge.pageChanges(id, tab.url).then(
        (n) => n > 0 && set({ toast: tx('Son ziyaretinizden beri eklenen {0} bölüm işaretlendi.', n) }),
        () => {},
      );
    }
  };

  /** Put saved tabs back into their work spaces, asleep until looked at. */
  const placeSaved = (saved: SessionTab[]): Tab[] => {
    const made = saved.map(({ space, ...t }) => ({ space: savedSpace({ ...t, space }), tab: withDefaults(makeTab({ ...t, id: newId(), asleep: true })) }));
    set((s) => {
      const parked = { ...s.parked };
      for (const { space, tab } of made) {
        if (space === s.space) continue;
        const there = parked[space] ?? { tabs: [], active: null };
        parked[space] = { ...there, tabs: pinnedFirst([...there.tabs, tab]) };
      }
      return { parked, tabs: pinnedFirst([...s.tabs, ...made.filter((m) => m.space === s.space).map((m) => m.tab)]) };
    });
    return made.filter((m) => m.space === get().space).map((m) => m.tab);
  };

  /** Fresh browser after unlocking: pinned tabs come back, the rest is offered. */
  const enterBrowser = (vault: VaultView) => {
    applyTheme(vault.data.theme);
    const session = vault.data.session;
    savedSession = JSON.stringify(session);
    const offered = session.filter((t) => !t.pinned);
    set({ vault, phase: 'unlocked', busy: false, restore: offered.length ? offered : null, tabs: [], activeTabId: null, space: 'daily', parked: {} });
    placeSaved(session.filter((t) => t.pinned));
    get().newTab();
    void bridge.gameStatus().then((s) => get().applyPulse(s), () => {});
  };

  const subscribe = () => {
    if (listening) return;
    listening = true;
    void bridge.onUpdateReady((u) => set({ update: u }));
    void bridge.onPaneEvent((e) => get().applyPaneEvent(e));
    void bridge.onShieldChanged(() => void get().pollShield());
    void bridge.onDownloadsChanged(() => void get().refreshDownloads());
    void bridge.onFiltersUpdated(() => void get().pollShield());
    void bridge.onWatch((c) => get().showToast(`${c.label}: ${c.before} → ${c.after}`));
    void bridge.onGameChanged((s) => get().applyPulse(s));
    void bridge.onNetwork((open) => set({ openWifi: open }));
    void bridge.networkOpen().then((open) => set({ openWifi: open === true }), () => {});
    // The key was pulled out: lock, whatever is on screen.
    void bridge.onUsbKey((present) => {
      if (!present && get().phase === 'unlocked') void get().lock();
    });
    void bridge.onOpenUrl((url) => {
      if (get().phase === 'unlocked' && !get().ghost) get().newTab({ url });
    });
  };

  return {
    ...initial,

    async boot() {
      if (!isNativeShell()) {
        set({ phase: 'native_required' });
        return;
      }
      try {
        const [info, snap] = await Promise.all([bridge.appInfo(), bridge.vaultSnapshot()]);
        const lang = isLang(info.lang) ? info.lang : 'tr';
        // Before the first screen, so nothing flashes in another language.
        await loadLanguage(lang);
        set({ info, lang });
        subscribe();
        if (snap) {
          if (get().phase !== 'unlocked') enterBrowser(snap);
        } else {
          set({ phase: info.vault_exists ? 'locked' : 'onboarding' });
        }
      } catch (e) {
        set({ error: toCmdError(e), phase: 'locked' });
      }
    },

    async createVault(password, settings, preset) {
      set({ busy: true, error: null });
      try {
        await bridge.vaultCreate(password);
        let view = await bridge.updateSettings(settings);
        if (preset && preset !== view.data.theme.preset) view = await bridge.updateTheme({ ...view.data.theme, preset });
        enterBrowser(view);
        // First run: offer to bring bookmarks over, only if there are any.
        void bridge.importSources().then(
          (found) => found.length > 0 && get().phase === 'unlocked' && get().openTool({ kind: 'import' }),
          () => {},
        );
        return true;
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
        return false;
      }
    },

    async unlock(password) {
      set({ busy: true, error: null });
      try {
        enterBrowser(await bridge.vaultUnlock(password));
        return true;
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
        return false;
      }
    },

    async unlockWithDevice() {
      set({ busy: true, error: null });
      try {
        enterBrowser(await bridge.helloUnlock());
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
      }
    },

    async restoreVault(path, password) {
      set({ busy: true, error: null });
      try {
        enterBrowser(await bridge.recoveryRestore(path, password));
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
      }
    },

    async fillPersona() {
      const tab = activeTab(get());
      if (!tab?.url) return get().showToast(tx('Önce formun bulunduğu sayfayı açın.'));
      try {
        const filled = await bridge.personaFill(tab.id);
        get().showToast(filled ? tx('Sahte kimlik dolduruldu ({0} alan). Bu siteye hep aynı kişi görünürsünüz.', filled) : tx('Bu sayfada doldurulacak boş bir alan bulunamadı.'));
      } catch (e) {
        const err = toCmdError(e);
        get().showToast(errorText(err.code, err.message));
      }
    },

    async lock() {
      await saveSessionNow();
      cancelTimers();
      await bridge.vaultLock();
      closed = [];
      thumbs.clear();
      set({
        ...closedOverlays,
        vault: null,
        phase: 'locked',
        tabs: [],
        activeTabId: null,
        split: noSplit,
        events: [],
        lastSeq: 0,
        summary: emptySummary,
        restore: null,
        pageModes: {},
        basket: [],
        mediaPages: {},
        dockOpen: null,
        dockLive: [],
        space: 'daily',
        parked: {},
        news: null,
        ambient: 'home',
        sunset: false,
        revealed: false,
      });
      darkened.clear();
    },

    newTab(opts = {}) {
      const id = newId();
      // A temporary tab is also private: no history, not saved, nothing offered later.
      const isPrivate = !!opts.isPrivate || opts.container === 'temp' || get().space === 'ghost';
      const tab = withDefaults(makeTab({ id, url: opts.url ?? '', isPrivate, tag: opts.tag ?? null }));
      if (opts.from) tab.from = opts.from;
      if (opts.container) tab.container = opts.container;
      set((s) => {
        const tabs = [...s.tabs];
        const after = opts.after ? tabs.findIndex((t) => t.id === opts.after) : -1;
        tabs.splice(after >= 0 ? after + 1 : tabs.length, 0, tab);
        return { tabs: pinnedFirst(tabs) };
      });
      get().selectTab(id);
      set((s) => ({ tabs: enforceLiveLimit(s.tabs, visibleIds(s)) }));
      if (!tab.url) get().focusAddress();
      else scheduleVisit(id);
      return id;
    },

    closeTab(id) {
      clearTimeout(visitTimers.get(id));
      visitTimers.delete(id);
      const before = get();
      const index = before.tabs.findIndex((t) => t.id === id);
      if (index < 0) return;
      const gone = before.tabs[index]!;
      if (gone.url && !gone.isPrivate) {
        closed = [...closed, { url: gone.url, tag: gone.tag, container: gone.container, after: before.tabs[index - 1]?.id }].slice(-MAX_CLOSED_TABS);
      }
      forgetModes(id);
      thumbs.forget(id);
      const tabs = before.tabs.filter((t) => t.id !== id);
      const inSplit = before.split.enabled && (before.split.left === id || before.split.right === id);
      const partner = before.split.left === id ? before.split.right : before.split.left;
      set({ tabs, split: inSplit ? { ...before.split, enabled: false, left: null, right: null } : before.split });
      if (before.activeTabId === id) {
        const next = (inSplit ? tabs.find((t) => t.id === partner) : undefined) ?? tabs[Math.min(index, tabs.length - 1)];
        set({ activeTabId: null });
        if (next) get().selectTab(next.id);
      }
      if (get().tabs.length === 0) get().newTab();
    },

    openSweep(keep) {
      const id = keep ?? get().activeTabId;
      if (!id || !get().tabs.find((t) => t.id === id)?.url) {
        set({ toast: tx('Süpürge için önce ana sekmenizde bir sayfa açın.') });
        return;
      }
      set({ ...closedOverlays, sweeping: id });
    },

    closeSweep: () => set({ sweeping: null }),

    runSweep(ids) {
      const keep = get().sweeping;
      set({ sweeping: null });
      if (keep) get().selectTab(keep);
      for (const id of ids) get().closeTab(id);
      set({ toast: tx('{0} sekme süpürüldü.', ids.length) });
    },

    openDock(url) {
      set((s) => ({
        dockOpen: s.dockOpen === url ? null : url,
        dockLive: s.dockLive.includes(url) ? s.dockLive : [...s.dockLive, url],
      }));
    },

    closeDock: () => set({ dockOpen: null }),

    async pinToDock(tabId) {
      const tab = get().tabs.find((t) => t.id === tabId);
      if (!tab?.url || tab.isPrivate) return;
      if ((get().vault?.data.dock.length ?? 0) >= 4 && !get().vault?.data.dock.some((a) => a.url === tab.url)) {
        set({ toast: tx('Hızlı Dok dolu: en çok dört uygulama. Birini sağ tıklayıp çıkarın.') });
        return;
      }
      await vaultOp(() => bridge.dockAdd(tab.title, tab.url), tx('Hızlı Dok’a sabitlendi.'));
    },

    async unpinDock(url) {
      set((s) => ({ dockOpen: s.dockOpen === url ? null : s.dockOpen, dockLive: s.dockLive.filter((u) => u !== url) }));
      await vaultOp(() => bridge.dockRemove(url));
    },

    describeBookmark: (id, note, cover) => vaultOp(() => bridge.describeBookmark(id, note, cover)),

    setMini(on) {
      if (on === get().mini) return;
      set(on ? { ...closedOverlays, mini: true } : { mini: false });
      void bridge.miniMode(on, get().miniOnTop)?.catch(() => set({ mini: false }));
    },

    setMiniOnTop(on) {
      set({ miniOnTop: on });
      if (get().mini) void bridge.miniMode(true, on)?.catch(() => {});
    },

    async mediaToggle(id, play) {
      try {
        const found = (await bridge.paneTool<{ i: number; paused: boolean }[]>(id, 'media')) ?? [];
        // Pause what is playing; resume the first thing that is not.
        for (const m of play ? found.filter((x) => x.paused).slice(0, 1) : found.filter((x) => !x.paused)) {
          await bridge.paneTool(id, 'control', [m.i, play ? 'play' : 'pause']);
        }
      } catch (e) {
        fail(e);
      }
    },

    setAmbient(mode) {
      if (mode === get().ambient) return;
      set({ ambient: mode, revealed: false });
      const s = get();
      // The tab in front is never hidden, so step off a distracting one.
      const front = activeTab(s);
      if (mode !== 'home' && front && isDistracting(front.url)) {
        const calm = [...s.tabs].filter((t) => !isDistracting(t.url)).sort((a, b) => b.lastActive - a.lastActive)[0];
        if (calm) s.selectTab(calm.id);
        else s.newTab();
      }
    },

    setSunset(on) {
      if (on !== get().sunset) set({ sunset: on });
    },

    toggleRevealed: () => set((s) => ({ revealed: !s.revealed })),

    openSwitcher(step, fromPage = false) {
      const { tabs, activeTabId, switcher, ghost } = get();
      if (switcher) return get().moveSwitcher(step);
      const hidden = hiddenIds(get());
      const ids = tabs.map((t) => t.id).filter((id) => !hidden.includes(id));
      if (ghost || ids.length < 2) return;
      const here = Math.max(0, ids.indexOf(activeTabId ?? ''));
      set({ ...closedOverlays, switcher: { ids, index: (here + step + ids.length) % ids.length, fromPage } });
    },

    moveSwitcher(step) {
      set((s) => {
        if (!s.switcher) return {};
        const n = s.switcher.ids.length;
        return { switcher: { ...s.switcher, index: (((s.switcher.index + step) % n) + n) % n } };
      });
    },

    commitSwitcher(id) {
      const { switcher } = get();
      if (!switcher) return;
      set({ switcher: null });
      get().selectTab(id ?? switcher.ids[switcher.index]!);
    },

    cancelSwitcher: () => set({ switcher: null }),

    switchSpace(id) {
      const s = get();
      if (id === s.space || s.ghost || s.phase !== 'unlocked') return;
      const parked = { ...s.parked };
      // Leaving the ghost space closes its tabs; any other space keeps them, unloaded.
      if (s.space !== 'ghost') {
        const kept = s.tabs.filter((t) => t.url || t.pinned).map((t) => ({ ...t, asleep: !!t.url, playing: false }));
        if (kept.length) parked[s.space] = { tabs: kept, active: s.activeTabId };
        else delete parked[s.space];
      }
      const next = parked[id];
      delete parked[id];
      for (const t of s.tabs) {
        clearTimeout(visitTimers.get(t.id));
        visitTimers.delete(t.id);
      }
      set({ ...closedOverlays, space: id, parked, tabs: next?.tabs ?? [], activeTabId: null, split: noSplit, pageModes: {} });
      const active = next?.tabs.find((t) => t.id === next.active) ?? next?.tabs[0];
      if (active) get().selectTab(active.id);
      else get().newTab();
    },

    reopenTab() {
      const last = closed.pop();
      if (!last) {
        set({ toast: tx('Geri açılacak bir sekme yok.') });
        return;
      }
      get().newTab({ url: last.url, tag: last.tag, after: last.after, container: last.container });
    },

    async setPageMode(mode, on, term) {
      const tab = activeTab(get());
      if (!tab?.url || tab.error) return;
      try {
        const found = await bridge.paneTool<boolean | number>(tab.id, MODE_TOOL[mode], mode === 'radar' ? [on, term ?? ''] : [on]);
        if (on && !found) set({ toast: MODE_MISSING[mode] });
        set((s) => ({ pageModes: { ...s.pageModes, [tab.id]: { ...s.pageModes[tab.id], [mode]: on && !!found } } }));
      } catch (e) {
        fail(e);
      }
    },

    async hideElement(id) {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab?.url) return;
      try {
        const selector = await bridge.paneTool<string>(id, 'hideLast');
        if (!selector) {
          set({ toast: tx('Bu öğe gizlenemiyor.') });
          return;
        }
        // A private tab leaves no trace in the vault.
        if (tab.isPrivate) {
          set({ toast: tx('Öğe gizlendi. Gizli sekmede kalıcı olarak kaydedilmez.') });
          return;
        }
        const prefs = await bridge.sitePrefs(tab.url);
        const vault = await bridge.sitePrefsSet(tab.url, { ...prefs, hidden: [...prefs.hidden, selector] });
        set({ vault, toast: tx('Öğe bu sitede artık görünmeyecek. Sayfa araçlarından geri getirebilirsiniz.') });
      } catch (e) {
        fail(e);
      }
    },

    closeOtherTabs(id) {
      for (const t of get().tabs) if (t.id !== id && !t.pinned) get().closeTab(t.id);
      get().selectTab(id);
    },

    selectTab(id) {
      const s = get();
      if (!s.tabs.some((t) => t.id === id)) return;
      const split = { ...s.split };
      if (split.enabled && split.left !== id && split.right !== id) {
        // The chosen tab takes the place of the focused side.
        if (s.activeTabId === split.right) split.right = id;
        else split.left = id;
      }
      const now = Date.now();
      const leaving = visibleIds(s);
      const entering = visibleIds({ split, activeTabId: id });
      set({
        activeTabId: id,
        split,
        tabs: s.tabs.map((t) => {
          // A page that wakes up is silent until the engine says otherwise.
          if (entering.includes(t.id)) return { ...t, asleep: false, suspended: false, playing: t.asleep ? false : t.playing, lastActive: now };
          return leaving.includes(t.id) ? { ...t, lastActive: now } : t;
        }),
      });
    },

    cycleTab(step) {
      const { tabs, activeTabId } = get();
      const i = tabs.findIndex((t) => t.id === activeTabId);
      const next = tabs[(i + step + tabs.length) % tabs.length];
      if (next) get().selectTab(next.id);
    },

    togglePin(id) {
      set((s) => ({ tabs: pinnedFirst(s.tabs.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t))) }));
    },

    setTag(id, tag) {
      patchTab(id, (t) => ({ ...t, tag }));
    },

    sleepTab(id) {
      const s = get();
      if (visibleIds(s).includes(id)) return;
      patchTab(id, (t) => (t.url ? { ...t, asleep: true } : t));
    },

    async suspendIdleTabs() {
      const s = get();
      if (!s.vault?.data.settings.memory_saver || s.ghost) return;
      const visible = visibleIds(s);
      const downloading = s.downloads.filter((d) => d.state === 'active').map((d) => d.pane);
      const due = s.tabs.filter((t) => canSuspend(t, visible) && Date.now() - t.lastActive >= SUSPEND_AFTER_MS);
      for (const t of due) {
        const frozen = !downloading.includes(t.id) && (await bridge.paneSuspend(t.id).catch(() => false));
        // Refused: look again after another period instead of at once.
        patchTab(t.id, (x) => (frozen ? { ...x, suspended: true } : { ...x, lastActive: Date.now() }));
      }
    },

    async sleepIdleTabs() {
      const s = get();
      const settings = s.vault?.data.settings;
      if (!settings?.memory_saver || s.ghost) return;
      const limit = settings.sleep_after_minutes * 60_000;
      const due = (state: UIState) => {
        const visible = visibleIds(state);
        return state.tabs.filter((t) => canSleep(t, visible) && Date.now() - t.lastActive >= limit);
      };
      if (due(s).length === 0) return;
      let busy: string[] = [];
      try {
        busy = await bridge.panesAudible();
      } catch {
        return; // never discard a page we cannot check
      }
      busy = busy.concat(get().downloads.filter((d) => d.state === 'active').map((d) => d.pane));
      const ids = due(get()).map((t) => t.id);
      set((now) => ({
        tabs: now.tabs.map((t) => {
          if (!ids.includes(t.id)) return t;
          // Playing or downloading counts as use: look again after another period.
          return busy.includes(t.id) ? { ...t, lastActive: Date.now() } : { ...t, asleep: true };
        }),
      }));
    },

    goHome(id) {
      clearTimeout(visitTimers.get(id));
      visitTimers.delete(id);
      patchTab(id, (t) => ({ ...t, url: '', title: newTabTitle(), error: null, asleep: false, playing: false, dark: false }));
    },

    toggleMute(id) {
      patchTab(id, (t) => ({ ...t, muted: !t.muted }));
    },

    setVolume(id, volume) {
      const next = Math.round(Math.min(100, Math.max(0, volume)));
      patchTab(id, (t) => ({ ...t, volume: next, muted: next === 0 ? t.muted : false }));
    },

    async proceedLookalike(id) {
      const error = get().tabs.find((t) => t.id === id)?.error;
      if (error?.code !== 'lookalike') return;
      try {
        await bridge.lookalikeAllow(error.url);
        patchTab(id, (t) => ({ ...t, url: error.url, title: titleFor(error.url), error: null }));
      } catch (e) {
        fail(e);
      }
    },

    async proceedInsecure(id) {
      const error = get().tabs.find((t) => t.id === id)?.error;
      if (error?.code !== 'insecure') return;
      try {
        await bridge.insecureAllow(error.url);
        patchTab(id, (t) => ({ ...t, url: error.url, title: titleFor(error.url), error: null }));
      } catch (e) {
        fail(e);
      }
    },

    async snooze(id, wakeMs) {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab?.url || tab.isPrivate) {
        set({ toast: tx('Gizli veya boş sekme ertelenemez.') });
        return;
      }
      const when = new Date(wakeMs).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      if (await vaultOp(() => bridge.snoozeTab(tab.url, tab.title, wakeMs), tx('Sekme ertelendi: {0} tarihinde açılacak.', when))) {
        get().closeTab(id);
      }
    },

    async wakeSnoozed() {
      if (get().phase !== 'unlocked' || get().ghost) return;
      try {
        const { tabs, view } = await bridge.snoozeWakeDue();
        set({ vault: view });
        for (const t of tabs) {
          const woken = withDefaults(makeTab({ id: newId(), url: t.url, title: t.title || titleFor(t.url), asleep: true }));
          set((s) => ({ tabs: pinnedFirst([...s.tabs, woken]) }));
        }
        if (tabs.length) set({ toast: tabs.length === 1 ? tx('Ertelenen sekme geri geldi: {0}', tabs[0]!.title) : tx('{0} ertelenen sekme geri geldi.', tabs.length) });
      } catch (e) {
        fail(e);
      }
    },

    async cancelSnooze(id) {
      await vaultOp(() => bridge.snoozeRemove(id));
    },

    setAlarm(id, minutes) {
      patchTab(id, (t) => ({ ...t, alarmAt: minutes === null ? null : Date.now() + minutes * 60_000 }));
      if (minutes !== null) set({ toast: tx('Geri sayım başladı: {0} dakika.', minutes) });
    },

    fireAlarms() {
      const ring = (t: Tab) => t.alarmAt !== null && t.alarmAt <= Date.now();
      const waiting = Object.entries(get().parked).flatMap(([space, p]) => p.tabs.filter(ring).map((t) => ({ space: space as SpaceId, t })));
      const due = [...get().tabs.filter(ring).map((t) => ({ space: get().space, t })), ...waiting];
      for (const { space, t } of due) {
        // A countdown in another space brings that space forward.
        get().switchSpace(space);
        patchTab(t.id, (x) => ({ ...x, alarmAt: null }));
        get().selectTab(t.id);
        set({ toast: tx('Süre doldu: {0}', t.title) });
      }
      if (due.length) void requestAttention();
    },

    splitWith(id, side) {
      const s = get();
      if (!s.tabs.some((t) => t.id === id)) return;
      const shown = s.split.enabled ? (side === 'left' ? s.split.right : s.split.left) : s.activeTabId;
      // Otherwise the page used most recently, not just the first tab in the list.
      const recent = s.tabs
        .filter((t) => t.id !== id)
        .sort((a, b) => Number(!!b.url) - Number(!!a.url) || b.lastActive - a.lastActive)[0];
      let other = shown && shown !== id ? shown : recent?.id;
      if (!other) {
        other = get().newTab();
      }
      const [left, right] = side === 'left' ? [id, other] : [other, id];
      set((now) => ({
        split: { ...now.split, enabled: true, left, right, orientation: 'row' },
        activeTabId: id,
        tabs: now.tabs.map((t) => (t.id === left || t.id === right ? { ...t, asleep: false, lastActive: Date.now() } : t)),
      }));
    },

    setDragTab(id) {
      set({ dragTab: id });
    },

    moveTab(id, target) {
      if (id === target) return;
      set((s) => {
        const moving = s.tabs.find((t) => t.id === id);
        const from = s.tabs.findIndex((t) => t.id === id);
        const to = s.tabs.findIndex((t) => t.id === target);
        if (!moving || to < 0) return s;
        const rest = s.tabs.filter((t) => t.id !== id);
        // Moving right lands after the target, moving left before it.
        rest.splice(rest.findIndex((t) => t.id === target) + (from < to ? 1 : 0), 0, moving);
        return { tabs: pinnedFirst(rest) };
      });
    },

    async navigate(id, input) {
      const url = normalizeInput(input, searchBase(get().vault?.data.settings.search_cockpit ?? true));
      if (!url) {
        set({ toast: tx('Geçerli bir adres veya arama terimi girin.') });
        return;
      }
      try {
        const verdict = await bridge.shieldCheck(url, null, 'document');
        if (verdict.action === 'block') {
          set({ toast: tx('Kalkan engelledi: {0}', titleFor(url)) });
          // With no page to keep showing, explain what happened in the tab itself.
          patchTab(id, (t) => (t.url && !t.error ? t : { ...t, url, title: titleFor(url), error: { code: 'blocked', url } }));
          void get().pollShield();
          return;
        }
      } catch (e) {
        fail(e);
        return;
      }
      // Entering the address the page already shows means "load it again": the shell only
      // navigates when the address changes, so ask it to reload and keep the title.
      const before = get().tabs.find((t) => t.id === id);
      const again = before?.url === url && isLive(before);
      patchTab(id, (t) => ({ ...t, url, title: again ? t.title : titleFor(url), asleep: false, error: null, lastActive: Date.now() }));
      set((s) => ({ tabs: enforceLiveLimit(s.tabs, visibleIds(s)) }));
      scheduleVisit(id);
      if (again) {
        try {
          await bridge.paneHistory(id, 'reload');
        } catch (e) {
          fail(e);
        }
      }
    },

    async pageAction(action) {
      const tab = activeTab(get());
      if (!tab?.url) return;
      if (tab.error) {
        if (action === 'reload' && tab.error.code !== 'lookalike') {
          const failed = tab.error;
          patchTab(tab.id, (t) => ({ ...t, error: null }));
          if (failed.code === 'blocked') return get().navigate(tab.id, failed.url);
        } else {
          return;
        }
      }
      try {
        await bridge.paneHistory(tab.id, action);
      } catch (e) {
        fail(e);
      }
    },

    applyPaneEvent(ev) {
      if (get().ghost && ev.kind !== 'ghost') return;
      switch (ev.kind) {
        case 'location':
          // The page moved on its own (link, redirect, script): follow it without re-navigating.
          patchTab(ev.id, (t) => (t.url === ev.url ? t : { ...t, url: ev.url, title: titleFor(ev.url), error: null }));
          forgetModes(ev.id);
          scheduleVisit(ev.id);
          break;
        case 'title': {
          const title = ev.title.trim();
          if (!title) break;
          patchTab(ev.id, (t) => (t.title === title ? t : { ...t, title }));
          scheduleVisit(ev.id);
          break;
        }
        case 'blocked':
          set({ toast: tx('Kalkan engelledi: {0}', titleFor(ev.url)) });
          patchTab(ev.id, (t) =>
            ev.current
              ? { ...t, url: ev.current, title: titleFor(ev.current) }
              : { ...t, url: ev.url, title: titleFor(ev.url), error: { code: 'blocked', url: ev.url } },
          );
          break;
        case 'ring': {
          // Page coordinates → window coordinates, then open the ring there.
          const r = panes.rectOf(ev.id);
          window.dispatchEvent(new CustomEvent(OPEN_RING_EVENT, { detail: { x: (r?.x ?? 0) + ev.x, y: (r?.y ?? 0) + ev.y } }));
          break;
        }
        case 'ghost':
          void get().toggleGhost();
          break;
        case 'focus': {
          const { split, activeTabId } = get();
          if (split.enabled && ev.id !== activeTabId && (ev.id === split.left || ev.id === split.right)) get().selectTab(ev.id);
          break;
        }
        case 'shortcut':
          void bridge.shellFocus().catch(() => {});
          // Ctrl+W inside a pinned app closes its pane, not the tab behind it.
          if (ev.action === 'close_tab' && isDockPane(ev.id)) get().closeDock();
          else if (ev.action === 'next_tab' || ev.action === 'prev_tab') get().openSwitcher(ev.action === 'next_tab' ? 1 : -1, true);
          else get().runShortcut(ev.action);
          break;
        case 'open_tab': {
          const opener = get().tabs.find((t) => t.id === ev.id);
          // A link stays in its opener's container (a temporary one gets its own, still apart).
          if (opener) get().newTab({ url: ev.url, isPrivate: opener.isPrivate, after: opener.id, tag: opener.tag, from: opener.id, container: opener.container });
          else if (isDockPane(ev.id)) get().newTab({ url: ev.url });
          break;
        }
        case 'loaded':
          // A finished load disproves a load error, never a warning: the page that was
          // typed away from can finish after the next address was already stopped.
          patchTab(ev.id, (t) => (t.error && !HELD_BACK.includes(t.error.code) ? { ...t, error: null } : t));
          forgetModes(ev.id);
          settle(ev.id);
          // The shell applies the saved light; a mode or the sunset may ask for more.
          if (get().ambient !== 'home' || get().sunset) dressPage(ev.id);
          break;
        case 'gesture':
          if (ev.gesture === 'close') {
            if (isDockPane(ev.id)) get().closeDock();
            else get().closeTab(ev.id);
          }
          else void bridge.paneHistory(ev.id, ev.gesture).catch(fail);
          break;
        case 'peek':
          // Nothing is fetched ahead of a click on a network anyone can listen to.
          if (publicNetwork(get())) break;
          // Many links have nothing to preview; that is not worth a message.
          void bridge.linkPreview(ev.id, ev.url, ev.x, ev.y).catch(() => {});
          break;
        case 'swapped':
          set({ toast: tx('Bir program kopyaladığınız ödeme adresini değiştirmeye çalıştı. Doğru adres panoya geri kondu; bilgisayarınızı taratın.') });
          break;
        case 'word':
          if (get().vault?.data.settings.dictionary) void import('./lib/aiSession').then((ai) => ai.defineWord(ev));
          break;
        case 'menu':
          if (ev.action === 'basket') {
            get().addToBasket([ev.value]);
            set({ toast: tx('Sepete eklendi.') });
          } else {
            void get().hideElement(ev.id);
          }
          break;
        case 'media':
          set((s) => {
            const known = s.mediaPages[ev.id] ?? [];
            return known.includes(ev.url) ? {} : { mediaPages: { ...s.mediaPages, [ev.id]: [...known, ev.url].slice(-20) } };
          });
          break;
        case 'load_error':
          patchTab(ev.id, (t) => ({ ...t, error: { code: ev.code, url: ev.url } }));
          break;
        case 'lookalike':
          patchTab(ev.id, (t) => ({
            ...t,
            url: ev.url,
            title: titleFor(ev.url),
            error: { code: 'lookalike', url: ev.url, shown: ev.shown, imitates: ev.imitates },
          }));
          break;
        case 'insecure':
          patchTab(ev.id, (t) => ({ ...t, url: ev.url, title: titleFor(ev.url), error: { code: 'insecure', url: ev.url } }));
          break;
        case 'audio':
          // Only KUZGUN mutes a page, so the engine's `muted` just echoes an order of
          // ours (a tab's own choice, or a silent mode) and is not taken as a choice.
          patchTab(ev.id, (t) => (t.playing === ev.playing ? t : { ...t, playing: ev.playing }));
          break;
        case 'refused':
          set({ toast: tx('Tehlikeli dosya engellendi: "{0}" belge gibi görünen bir program.', ev.file_name) });
          break;
      }
    },

    runShortcut(action) {
      const s = get();
      if (s.phase !== 'unlocked') return;
      if (action === 'ghost') return void s.toggleGhost();
      if (s.ghost) return;
      if (action.startsWith('macro')) return s.runMacro(Number(action.slice(5)) - 1);
      const toggle = (panel: Panel) => s.setPanel(s.panel === panel ? null : panel);
      switch (action) {
        case 'new_tab':
        case 'new_private_tab':
          set(closedOverlays);
          s.newTab({ isPrivate: action === 'new_private_tab' });
          break;
        case 'close_tab':
          set(closedOverlays);
          if (s.activeTabId) s.closeTab(s.activeTabId);
          break;
        case 'next_tab':
          s.openSwitcher(1);
          break;
        case 'prev_tab':
          s.openSwitcher(-1);
          break;
        case 'focus_address':
          s.focusAddress();
          break;
        case 'reload':
          void s.pageAction('reload');
          break;
        case 'bookmark':
          void s.bookmarkCurrent();
          break;
        case 'bookmarks':
          toggle('bookmarks');
          break;
        case 'history':
          toggle('history');
          break;
        case 'downloads':
          toggle('downloads');
          break;
        case 'palette':
          s.setPalette(!s.paletteOpen);
          break;
        case 'force_dark':
          void s.toggleForceDark();
          break;
        case 'read_area':
          void s.readArea();
          break;
        case 'qr_code':
          void s.showQr();
          break;
        case 'reopen_tab':
          set(closedOverlays);
          s.reopenTab();
          break;
      }
    },

    focusAddress: () => set((s) => ({ ...closedOverlays, addressFocus: s.addressFocus + 1 })),

    toggleXray: () => get().setXray(!get().xray),
    setXray: (on) => set(on ? { ...closedOverlays, xray: true } : { xray: false }),

    async setGhost(on) {
      if (get().ghost === on) return;
      if (on) {
        cancelTimers();
        closed = [];
        set({ basket: [] });
      }
      // Flip the UI first so the morph starts within the same frame…
      if (on) thumbs.clear();
      set(on ? { ghost: on, dockOpen: null, dockLive: [], sweeping: null, switcher: null } : { ghost: on });
      if (on) {
        const title = DECOY_TITLES[get().vault?.data.settings.ghost_decoy ?? 'news'];
        void setNativeTitle(title);
        set((s) => {
          const tabs = s.tabs.filter((t) => !t.isPrivate);
          return {
            ...closedOverlays,
            tabs,
            activeTabId: tabs.some((t) => t.id === s.activeTabId) ? s.activeTabId : (tabs[0]?.id ?? null),
            events: [],
            lastSeq: 0,
            stats: null,
            downloads: [],
            summary: emptySummary,
            split: noSplit,
          };
        });
        // …then burn the native side (telemetry, cookies, caches, downloads).
        try {
          await bridge.ghostBurn(false);
        } catch (e) {
          fail(e);
        }
        if (get().tabs.length === 0) get().newTab();
      } else {
        void setNativeTitle('KUZGUN');
      }
    },

    toggleGhost: () => get().setGhost(!get().ghost),

    async setLanguage(lang) {
      await loadLanguage(lang);
      // Empty tabs carry a translated title.
      set((s) => ({ lang, tabs: s.tabs.map((t) => (t.url ? t : { ...t, title: newTabTitle() })) }));
      await bridge.langSet(lang).catch(fail);
    },

    setThemeOpen: (open) => set(open ? { ...closedOverlays, themeOpen: true } : { themeOpen: false }),
    adoptVault: (vault) => {
      if (get().phase !== 'unlocked') return;
      applyTheme(vault.data.theme);
      set({ vault });
    },
    setPanel: (panel) => {
      set(panel ? { ...closedOverlays, panel } : { panel: null, editingBookmark: null });
      if (panel === 'downloads') void get().refreshDownloads();
    },
    setPalette: (open) => set(open ? { ...closedOverlays, paletteOpen: true } : { paletteOpen: false }),
    setShieldOpen: (open) => {
      set(open ? { ...closedOverlays, shieldOpen: true } : { shieldOpen: false });
      if (open) void get().pollShield();
    },
    setClearOpen: (open) => set(open ? { ...closedOverlays, clearOpen: true } : { clearOpen: false }),

    async saveTheme(theme) {
      try {
        const view = await bridge.updateTheme(theme);
        applyTheme(view.data.theme);
        set({ vault: view, error: null });
        return true;
      } catch (e) {
        set({ error: toCmdError(e) });
        fail(e);
        return false;
      }
    },

    async saveSettings(settings) {
      const before = get().vault?.data.settings;
      const warmth = before?.warm_filter;
      const turn = ++settingsTurn;
      const show = (next: Settings) => set((s) => (s.vault ? { vault: { ...s.vault, data: { ...s.vault.data, settings: next } } } : {}));
      // Shown at once: callers build the next change on what is on screen, so it cannot undo this one.
      show(settings);
      const ok = await vaultOp(async () => {
        const view = await bridge.updateSettings(settings);
        // An older answer must not put back what a newer change has replaced.
        const newer = turn !== settingsTurn ? get().vault?.data.settings : undefined;
        return newer ? { ...view, data: { ...view.data, settings: newer } } : view;
      });
      if (!ok && before && turn === settingsTurn) show(before);
      if (ok) void get().pollShield();
      if (ok && settings.warm_filter !== warmth) {
        // The light changes at once, also on pages that are already open.
        for (const t of get().tabs) {
          if (t.url && !t.asleep && !t.error) void bridge.paneTool(t.id, 'warm', [warmthNow(get())]).catch(() => {});
        }
      }
      return ok;
    },

    setSplit(patch) {
      set((s) => {
        const next = { ...s.split, ...patch };
        next.ratio = Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, next.ratio));
        return { split: next };
      });
    },

    runMacro(index) {
      const macro = get().vault?.data.macros[index];
      if (!macro) return;
      set({ panel: null, split: { ...get().split, enabled: false, left: null, right: null } });
      const ids = macro.urls.map((url) => get().newTab({ url }));
      get().selectTab(ids[0]!);
      if (macro.split && ids[1]) {
        set((s) => ({ split: { ...s.split, enabled: true, left: ids[0]!, right: ids[1]!, orientation: 'row' }, activeTabId: ids[0]! }));
      }
      void bridge.windowPlace(macro.screen).catch(() => get().showToast(tx('Pencere o ekrana taşınamadı.')));
    },

    toggleSplit() {
      const s = get();
      if (s.split.enabled) {
        set({ split: { ...s.split, enabled: false, left: null, right: null } });
        return;
      }
      const left = s.activeTabId;
      if (!left) return;
      let right = s.tabs.find((t) => t.id !== left)?.id;
      if (!right) {
        right = get().newTab();
        set({ activeTabId: left });
      }
      set((now) => ({
        split: { ...now.split, enabled: true, left, right },
        tabs: now.tabs.map((t) => (t.id === right ? { ...t, asleep: false, lastActive: Date.now() } : t)),
      }));
    },

    async pollShield() {
      if (get().ghost || get().phase !== 'unlocked') return;
      try {
        const [stats, fresh] = await Promise.all([bridge.shieldStats(), bridge.shieldEventsSince(get().lastSeq)]);
        set((s) => {
          const unseen = fresh.filter((e) => e.seq > s.lastSeq);
          return {
            stats,
            events: unseen.length ? [...s.events, ...unseen].slice(-MAX_EVENTS) : s.events,
            lastSeq: unseen.length ? Math.max(s.lastSeq, ...unseen.map((e) => e.seq)) : s.lastSeq,
          };
        });
      } catch {
        /* telemetry is best-effort */
      }
    },

    async setSiteShield(url, enabled) {
      const site = siteOf(url);
      if (!site) return;
      if (await vaultOp(() => bridge.shieldSetSite(url, enabled), enabled ? tx('{0}: kalkan açıldı.', site) : tx('{0}: kalkan kapatıldı.', site))) {
        // Page scripts are fixed when a page is created, so reopen this site's pages.
        const ids = get().tabs.filter((t) => isLive(t) && siteOf(t.url) === site).map((t) => t.id);
        if (ids.length === 0) return;
        try {
          await bridge.panesReset(ids);
          panes.invalidate();
        } catch (e) {
          fail(e);
        }
      }
    },

    async summarize() {
      const tab = activeTab(get());
      // A side panel: the page stays visible beside its summary.
      set({ ...closedOverlays, panel: 'summary' });
      if (!tab || !tab.url) {
        set({ summary: { status: 'error', url: '', result: null, error: tx('Özetlenecek bir sayfa açık değil.') } });
        return;
      }
      set({ summary: { status: 'loading', url: tab.url, result: null, error: null } });
      try {
        const result = await bridge.pageSummary(tab.url);
        set({ summary: { status: 'done', url: tab.url, result, error: null } });
      } catch (e) {
        const err = toCmdError(e);
        set({ summary: { status: 'error', url: tab.url, result: null, error: errorText(err.code, err.message) } });
      }
    },

    closeSummary: () => set((s) => ({ summary: emptySummary, panel: s.panel === 'summary' ? null : s.panel })),

    async bookmarkCurrent() {
      const tab = activeTab(get());
      if (!tab?.url) {
        set({ toast: tx('Yer imi eklenecek bir sayfa yok.') });
        return;
      }
      const existing = get().vault?.data.bookmarks.find((b) => b.url === tab.url);
      if (existing) {
        // Already saved: show it for editing rather than silently removing it.
        get().setPanel('bookmarks');
        set({ editingBookmark: existing.id });
        return;
      }
      await get().addBookmark(tab.title, tab.url);
    },

    addBookmark: (title, url, folder = '') => vaultOp(() => bridge.addBookmark(title, url, folder), tx('Yer imi kaydedildi.')),
    updateBookmark: (id, title, url, folder) => vaultOp(() => bridge.updateBookmark(id, title, url, folder)),
    async removeBookmark(id) {
      await vaultOp(() => bridge.removeBookmark(id), tx('Yer imi silindi.'));
    },
    createFolder: (name) => vaultOp(() => bridge.createFolder(name)),
    renameFolder: (from, to) => vaultOp(() => bridge.renameFolder(from, to)),
    async removeFolder(name) {
      await vaultOp(() => bridge.removeFolder(name));
    },
    setEditingBookmark: (id) => set({ editingBookmark: id }),

    async removeHistory(url) {
      await vaultOp(() => bridge.historyRemove(url));
    },
    async clearHistory() {
      await vaultOp(() => bridge.historyClear(), tx('Gezinme geçmişi temizlendi.'));
    },

    async refreshDownloads() {
      if (get().ghost || get().phase !== 'unlocked') return;
      try {
        set({ downloads: await bridge.downloadsList() });
      } catch {
        /* the list refreshes on the next change */
      }
    },

    async downloadAction(id, action) {
      try {
        if (action === 'save') set({ toast: tx('Kaydedildi: {0}', await bridge.downloadSave(id)) });
        else if (action === 'cancel') await bridge.downloadCancel(id);
        else if (action === 'remove') await bridge.downloadRemove(id);
        else await bridge.downloadReveal(id);
      } catch (e) {
        fail(e);
      }
      await get().refreshDownloads();
    },

    async clearSession(clearHistory) {
      cancelTimers();
      thumbs.clear();
      // Close every page first so nothing is written back after the wipe.
      set({ ...closedOverlays, tabs: [], activeTabId: null, split: noSplit, summary: emptySummary, restore: null, dockOpen: null, dockLive: [], space: 'daily', parked: {}, news: null });
      const ok = await vaultOp(() => bridge.sessionClear(clearHistory), tx('Oturum temizlendi: çerezler, önbellek ve indirmeler silindi.'));
      savedSession = '';
      set({ events: [], lastSeq: 0, downloads: [] });
      get().newTab();
      if (ok) void get().pollShield();
    },

    restoreSession() {
      const offered = get().restore;
      if (!offered) return;
      const blank = get().tabs.filter((t) => !t.url && !t.pinned && !t.isPrivate).map((t) => t.id);
      set((s) => ({ restore: null, tabs: s.tabs.filter((t) => !blank.includes(t.id)) }));
      const here = placeSaved(offered);
      if (here[0]) get().selectTab(here[0].id);
      // Everything saved belonged to other spaces.
      else if (get().tabs.length === 0) get().newTab();
    },

    dismissRestore() {
      set({ restore: null });
      scheduleSessionSave();
    },

    openTool: (tool) => set(tool ? { ...closedOverlays, tool } : { tool: null }),

    async toggleForceDark() {
      const tab = activeTab(get());
      if (!tab?.url || tab.error) {
        set({ toast: tx('Gece modu için açık bir sayfa gerekli.') });
        return;
      }
      const on = !tab.dark;
      try {
        const result = await bridge.paneForceDark(tab.id, on);
        patchTab(tab.id, (t) => ({ ...t, dark: on }));
        set({
          toast:
            result === 'dark'
              ? tx('Bu sayfa zaten koyu; gece modu sonraki sayfalarda uygulanacak.')
              : on ? tx('Gece modu açıldı.') : tx('Gece modu kapatıldı.'),
        });
      } catch (e) {
        fail(e);
      }
    },

    async readArea(lens = false) {
      const tab = activeTab(get());
      if (!tab || !isLive(tab) || tab.error) {
        set({ toast: tx('Metin okunacak bir sayfa açık değil.') });
        return;
      }
      set(closedOverlays);
      try {
        // Taken while the page is on screen (a menu may just have closed); the selection window hides it.
        await panes.whenShown();
        const image = await bridge.ocrCapture(tab.id);
        get().openTool({ kind: 'ocr', image, ...(lens ? { lens: tab.id } : {}) });
      } catch (e) {
        fail(e);
      }
    },

    async finishRead(region) {
      try {
        const text = await bridge.ocrRead(region);
        set({
          tool: null,
          toast: text.trim() ? tx('Metin panoya kopyalandı ({0} karakter).', text.length) : tx('Seçilen alanda metin bulunamadı.'),
        });
      } catch (e) {
        set({ tool: null });
        fail(e);
      }
    },

    async shareSelection() {
      const tab = activeTab(get());
      if (!tab?.url || !/^https?:/.test(tab.url)) {
        set({ toast: tx('Paylaşmak için açık bir web sayfası gerekli.') });
        return;
      }
      let quote = '';
      if (isLive(tab) && !tab.error) {
        try {
          quote = (await bridge.paneSelection(tab.id)).trim();
        } catch {
          /* nothing selected: share the link alone */
        }
      }
      try {
        set(closedOverlays);
        get().openTool({ kind: 'share', quote, title: tab.title, url: await bridge.cleanLink(tab.url) });
      } catch (e) {
        fail(e);
      }
    },

    async screenshot(full) {
      const tab = activeTab(get());
      if (!tab || !isLive(tab) || tab.error) {
        set({ toast: tx('Görüntüsü alınacak bir sayfa açık değil.') });
        return;
      }
      set(closedOverlays);
      try {
        // Taken while the page is on screen; the editor then hides it.
        await panes.whenShown();
        get().openTool({ kind: 'shot', image: await bridge.paneScreenshot(tab.id, full), name: tab.title });
      } catch (e) {
        fail(e);
      }
    },

    async plainClipboard() {
      set(closedOverlays);
      try {
        const text = await bridge.clipboardRead();
        if (!text) {
          set({ toast: tx('Panoda metin yok.') });
          return;
        }
        await bridge.clipboardWrite(text);
        set({ toast: tx('Panodaki metin biçimsiz hale getirildi.') });
      } catch (e) {
        fail(e);
      }
    },

    addToBasket(values) {
      set((s) => ({ basket: addItems(s.basket, values) }));
    },

    async showQr() {
      const tab = activeTab(get());
      if (!tab?.url) {
        set({ toast: tx('QR kodu için açık bir sayfa gerekli.') });
        return;
      }
      let selected = '';
      if (isLive(tab) && !tab.error) {
        try {
          selected = (await bridge.paneSelection(tab.id)).trim();
        } catch {
          /* no selection to read: use the address */
        }
      }
      get().openTool({ kind: 'qr', text: selected || tab.url, selection: !!selected });
    },

    async rotateIdentity() {
      set({ tool: null });
      try {
        const profile = await bridge.identityRotate();
        panes.invalidate();
        set({ toast: tx('Yeni donanım profili: {0}. Çerezler ve site verileri silindi.', profile.id) });
      } catch (e) {
        fail(e);
      }
    },

    setPins: (pins) => vaultOp(() => bridge.pinsSet(pins)),
    addFeed: (url) => vaultOp(() => bridge.feedAdd(url), tx('Haber akışı eklendi.')),
    removeFeed(url) {
      set({ news: null });
      return vaultOp(() => bridge.feedRemove(url));
    },
    async loadNews() {
      try {
        set({ news: await bridge.feedNews() });
      } catch (e) {
        fail(e);
      }
    },

    flushSession: () => saveSessionNow(),

    addAsleep(pages) {
      const made = pages.map((p) => withDefaults(makeTab({ id: newId(), url: p.url, ...(p.title ? { title: p.title } : {}), asleep: true })));
      set((s) => ({ tabs: pinnedFirst([...s.tabs, ...made]) }));
    },

    async importBookmarks(sources) {
      try {
        const { report, view } = await bridge.importBookmarks(sources);
        set({
          vault: view,
          tool: null,
          toast: tx('{0} yer imi eklendi ({1} zaten vardı, {2} atlandı).', report.added, report.duplicates, report.skipped),
        });
      } catch (e) {
        fail(e);
      }
    },

    async copyText(text, done) {
      try {
        await bridge.clipboardWrite(text);
        set({ toast: done });
      } catch (e) {
        fail(e);
      }
    },

    async toggleGameMode() {
      const { pulse } = get();
      if (pulse.detected && !pulse.manual) {
        set({ toast: tx('Oyun algılandığı için mod açık. Otomatik algılamayı Ayarlar’dan kapatabilirsiniz.') });
        return;
      }
      try {
        get().applyPulse(await bridge.gameSetManual(!pulse.manual));
      } catch (e) {
        fail(e);
      }
    },

    applyPulse(status) {
      const wasActive = get().pulse.active;
      set({ pulse: status });
      if (status.active && !wasActive) void get().sleepBackgroundTabs();
    },

    async sleepBackgroundTabs() {
      let busy: string[];
      try {
        busy = await bridge.panesAudible();
      } catch {
        return; // never discard a page we cannot check
      }
      const s = get();
      if (s.phase !== 'unlocked' || s.ghost) return;
      busy = busy.concat(s.downloads.filter((d) => d.state === 'active').map((d) => d.pane));
      const keep = new Set([...visibleIds(s), ...busy]);
      set({ tabs: s.tabs.map((t) => (isLive(t) && !t.isPrivate && !keep.has(t.id) ? { ...t, asleep: true } : t)) });
    },

    async checkUpdates() {
      try {
        const [filters, app] = await Promise.all([bridge.refreshFilters(), bridge.appUpdateCheck()]);
        set({
          update: app,
          toast: app
            ? tx('Yeni sürüm: {0}', app.version)
            : filters
              ? tx('Filtre listesi güncellendi ({0} kural).', filters.rules)
              : tx('KUZGUN güncel.'),
        });
      } catch (e) {
        fail(e);
      }
    },

    async installUpdate() {
      // The installer would put a copy on this PC; a portable user replaces the folder instead.
      if (get().info?.portable) {
        get().newTab({ url: RELEASES_URL });
        return;
      }
      try {
        await saveSessionNow();
        await bridge.appUpdateInstall();
      } catch (e) {
        fail(e);
      }
    },

    showToast: (msg) => set({ toast: msg }),
    clearError: () => set({ error: null }),
  };
});

useUI.subscribe((s, prev) => {
  if (s.tabs !== prev.tabs && s.phase === 'unlocked' && !s.ghost) {
    scheduleSessionSave();
    syncAudio();
  }
  if ((s.ambient !== prev.ambient || s.sunset !== prev.sunset) && s.phase === 'unlocked') applyAmbient();
  else if (s.ambient !== 'home' || s.sunset) {
    // A frozen page missed the change; give it the light as it wakes.
    for (const t of s.tabs) if (!t.suspended && prev.tabs.find((p) => p.id === t.id)?.suspended) dressPage(t.id);
  }
  // Anything that needs the full window brings it back.
  if (s.mini && (s.phase !== 'unlocked' || s.ghost || s.panel || s.paletteOpen || s.tool || s.activeTabId !== prev.activeTabId)) s.setMini(false);
  // However the OCR window closes, the picture of the page is dropped.
  if (prev.tool?.kind === 'ocr' && s.tool !== prev.tool) void bridge.ocrDiscard()?.catch(() => {});
});

export function resetUIForTests() {
  cancelTimers();
  savedSession = '';
  listening = false;
  playOrder = [];
  sentAudio.clear();
  darkened.clear();
  useUI.setState({ ...initial, summary: emptySummary, split: noSplit });
}
