// Shapes of the interface state.
import { tx, type Lang } from '../lib/lang';
import { type Parked, type SpaceId } from '../lib/spaces';
import { type ContainerId } from '../lib/containers';
import { type Ambient } from '../lib/ambient';
import { type BasketItem } from '../lib/basket';
import type { Grant, GrantNews, Want } from '../lib/types/sites';
import { type News, type PasskeyNews, type PinnedSite, type AppInfo, type CmdError, type DownloadItem, type Film, type PageSummary, type PaneEvent, type PulseStatus, type Region, type SessionTab, type Settings, type ShieldEvent, type ShieldStats, type ShortcutAction, type Tab, type Theme, type ToolDialog, type UpdateStatus, type UsageStatus, type VaultView } from '../lib/types';

export type Phase = 'booting' | 'native_required' | 'onboarding' | 'locked' | 'unlocked';
export type SplitOrientation = 'row' | 'col';
export type Panel = 'bookmarks' | 'passwords' | 'records' | 'sync' | 'extensions' | 'page' | 'ai' | 'media' | 'station' | 'basket' | 'sessions' | 'bag' | 'auto' | 'memory' | 'agent' | 'summary' | 'addons';

/** Reading aids that are on inside a tab's page; gone when the page changes. */
export type PageMode = 'ruler' | 'cinema' | 'contents' | 'radar';
export type PageModes = Partial<Record<PageMode, boolean>>;
export const MODE_TOOL: Record<PageMode, string> = { ruler: 'ruler', cinema: 'cinema', contents: 'toc', radar: 'radar' };
export const MODE_MISSING: Record<PageMode, string> = {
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
export const MAX_CLOSED_TABS = 25;

export interface ClosedTab {
  url: string;
  title: string;
  tag: string | null;
  container?: ContainerId;
  tunnel?: string;
  group?: string;
  /** Id of the tab it sat after. */
  after: string | undefined;
}

/** Share of its chosen volume a playing tab keeps while a newer one plays. */
export const DUCK_FACTOR = 0.2;

export interface Peek {
  id: string;
  /** The tab the link was in. */
  from: string | null;
  url: string;
  title: string;
  isPrivate: boolean;
  container?: ContainerId;
  tunnel?: string;
  /** It was refused or did not load. */
  failed: boolean;
}

/** The page of another program's link, in the small window. */
export interface Small {
  id: string;
  url: string;
  title: string;
  failed: boolean;
}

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

export const MAX_EVENTS = 200;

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
  /** What can be done about the notice that says `text`; it goes with that notice. */
  offer: { text: string; label: string; run: () => void } | null;

  ghost: boolean;
  xray: boolean;
  themeOpen: boolean;
  /** The grid of every open tab. */
  overviewOpen: boolean;
  panel: Panel | null;
  /** A package file waiting for the import panel. */
  syncFile: string | null;
  paletteOpen: boolean;
  /** The tab whose page is full screen: the interface steps aside and the window follows. */
  fullscreen: string | null;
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
  /** The tools are put away (see `setCalm`). */
  calm: boolean;
  /** The page shown above the one on screen. */
  peek: Peek | null;
  small: Small | null;
  /** Open a link of another program in the small window, or where its rule sends it. */
  openSmall: (url: string) => Promise<void>;
  /** The page becomes a tab; `quiet`: without being shown, because another link takes its place. */
  keepSmall: (quiet?: boolean) => Promise<void>;
  closeSmall: () => void;
  fromSmall: (news: { action: 'keep' | 'close' | 'reload'; page: string }) => void;

  stats: ShieldStats | null;
  events: ShieldEvent[];
  lastSeq: number;
  /** Where an update stands, as the shell tells it. */
  updater: UpdateStatus;
  /** The section the settings page is asked to show. */
  settingsSection: string | null;
  /** And the row in it that is to be shown. */
  settingsRow: string | null;
  closeWhatsNew: () => Promise<boolean>;
  /** "Remind me later": the card stays away until then. */
  updateHiddenUntil: number;
  summary: SummaryState;
  downloads: DownloadItem[];
  /** Tabs from the previous session, offered until restored or dismissed. */
  restore: SessionTab[] | null;
  /** The last run was cut off: how many in a row, and the offered tab that was in front. */
  cutOff: { times: number; suspect: number | null } | null;

  boot: () => Promise<void>;
  /** How the vault opens here; null until the shell has said. */
  usage: UsageStatus | null;
  refreshUsage: () => Promise<void>;
  /** Standart: open with this computer's own key. */
  openWithoutPassword: () => Promise<void>;
  /** With `newPassword` the vault asks for it from then on; without, it opens by itself here. */
  recoverWithCode: (code: string, newPassword: string | null) => Promise<void>;
  /** A password of null makes a vault that opens by itself. */
  createVault: (password: string | null, settings: Settings, theme?: Theme, hello?: boolean) => Promise<boolean>;
  /** The last step of the first run is on screen: the vault is open, the browser not yet shown. */
  welcome: boolean;
  /** Something the first run could not do, said on its last step. */
  welcomeNote: string | null;
  finishWelcome: () => void;
  /** Put the reading view over the page of this tab (the front one), or take it away. */
  toggleReading: (id?: string) => void;
  /** An entry of the tray menu. */
  fromTray: (action: string) => void;
  /** Open what the operating system handed to KUZGUN. */
  openHanded: () => Promise<void>;
  unlock: (password: string) => Promise<boolean>;
  unlockWithDevice: () => Promise<void>;
  recoverWithShares: (parts: string[], newPassword: string) => Promise<void>;
  restoreVault: (path: string, password: string) => Promise<void>;
  fillPersona: () => Promise<void>;
  /** Fill the sign-up form on screen with an alias and a new password. */
  fillAlias: () => Promise<void>;
  setAliasAddress: (address: string) => Promise<void>;
  /** A page has been offered the vault's passkeys and has not used them yet. */
  passkeyWaiting: boolean;
  fromPasskey: (news: PasskeyNews) => void;
  lock: () => Promise<void>;

  newTab: (opts?: { isPrivate?: boolean; url?: string; after?: string; tag?: string | null; from?: string; container?: ContainerId; tunnel?: string; view?: Tab['view']; here?: boolean; group?: string; title?: string; behind?: 'awake' | 'asleep'; popup?: string }) => string;
  /** Show an address in this tab although a site rule sends it elsewhere. */
  stayHere: (id: string, url: string) => Promise<void>;
  /** Put tabs in a group of this name (a new one without it). */
  groupThem: (ids: string[], name?: string) => void;
  ungroup: (ids: string[]) => void;
  /** Keep a group among the saved sessions under its name and close its tabs. */
  archiveGroup: (name: string) => Promise<void>;
  renameGroup: (from: string, to: string) => void;
  /** Only the page and a slim bar that says where it is. */
  setCalm: (on: boolean) => void;
  /** Show `kuzgun://settings`: the tab that already has it, or this blank one, or a new one. */
  openSettings: (section?: string, row?: string) => void;
  /** The same for `kuzgun://canvas`. */
  openCanvas: () => void;
  /** The same for `kuzgun://studio`. */
  openStudio: () => void;
  /** The same for `kuzgun://health`. */
  openHealth: () => void;
  /** The same for `kuzgun://history`. */
  openHistory: () => void;
  /** The same for `kuzgun://downloads`; the list is refreshed. */
  openDownloads: () => void;
  /** Open the page, or close its tab when it is the one in view (the shortcut and the toolbar button). */
  toggleView: (view: 'history' | 'downloads') => void;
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
  /** Pages of the web cards on the open board. */
  canvasPages: { id: string; url: string }[];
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
  /** Close these together (pinned ones stay), with one way back. */
  closeTabs: (ids: string[]) => void;
  selectTab: (id: string) => void;
  cycleTab: (step: 1 | -1) => void;
  togglePin: (id: string) => void;
  setTag: (id: string, tag: string | null) => void;
  sleepTab: (id: string) => void;
  /** Close the page and show the start page in this tab. */
  goHome: (id: string) => void;
  toggleMute: (id: string) => void;
  /** Mute what plays in the other tabs, or give back the sound of just those. */
  hushOthers: () => void;
  /** Go to the next tab that plays something. */
  findSound: () => void;
  /** The picture the watched video stands at, in the drawing editor. */
  takeFrame: () => Promise<void>;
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
  /** From a notice in place of a page that a form led to, back to where the form is. */
  backToForm: (id: string) => Promise<void>;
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
  setOverviewOpen: (open: boolean) => void;
  setPanel: (panel: Panel | null) => void;
  setPalette: (open: boolean) => void;
  setShieldOpen: (open: boolean) => void;
  setClearOpen: (open: boolean) => void;
  /** Store the user's own new-tab picture (base64 JPEG), or remove it. */
  keepPicture: (data: string | null) => Promise<boolean>;
  saveTheme: (theme: Theme) => Promise<boolean>;
  saveSettings: (settings: Settings) => Promise<boolean>;
  setSplit: (patch: Partial<SplitState>) => void;
  toggleSplit: () => void;
  runMacro: (index: number) => void;
  pollShield: () => Promise<void>;
  setSiteShield: (url: string, enabled: boolean) => Promise<void>;
  setSiteShred: (url: string, on: boolean) => Promise<void>;
  setHostBlocked: (url: string, host: string, on: boolean) => Promise<void>;
  summarize: () => Promise<void>;
  closeSummary: () => void;

  bookmarkCurrent: () => Promise<void>;
  /** Show or hide the bookmarks bar: for this workspace when it has its own say, otherwise for all. */
  toggleBookmarksBar: () => void;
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
  downloadAction: (id: number, action: 'cancel' | 'save' | 'remove' | 'reveal' | 'open' | 'resume' | 'pause') => Promise<void>;
  clearSession: (clearHistory: boolean) => Promise<void>;
  /** Open what is on offer, or only these places of it. */
  restoreSession: (places?: number[]) => void;
  /** Put saved tabs beside the ones that are open; `active` and `split` are places in the list. */
  openSaved: (tabs: SessionTab[], active: number, split: { left: number; right: number } | null) => void;
  dismissRestore: () => void;

  openTool: (tool: ToolDialog | null) => void;
  toggleForceDark: () => Promise<void>;
  /** `lens`: translate the marked part instead of copying it. */
  readArea: (lens?: boolean) => Promise<void>;
  /** Recognise the selected part of the captured page; the text goes to the clipboard. */
  finishRead: (region: Region) => Promise<void>;
  shareSelection: () => Promise<void>;
  /** What is on screen, a part of it to be chosen, or the whole page. */
  screenshot: (what: 'screen' | 'region' | 'page') => Promise<void>;
  /** Rewrite the clipboard as plain text, dropping fonts and colours. */
  /** Copy an address (or the page on screen) without its tracking identifiers. */
  copyClean: (url?: string) => Promise<void>;
  /** Translate what is marked on the page with the user's own model. */
  translateSelection: () => Promise<void>;
  /** Show a link above the page it is on. */
  openPeek: (from: string, url: string) => void;
  closePeek: () => void;
  /** The preview becomes a tab, as it is: the page is not loaded again. */
  keepPeek: (split?: boolean) => void;
  plainClipboard: () => Promise<void>;
  /** Show the web address on the clipboard, to be opened. */
  openCopied: () => Promise<void>;
  basket: BasketItem[];
  addToBasket: (values: string[]) => void;
  /** Addresses of each tab that played something savable. */
  mediaPages: Record<string, string[]>;
  /** By tab: the address at which its page showed a video for the small player. */
  films: Record<string, string>;
  /** Several videos in the page in front: which one goes into the small player. */
  filmChoice: { id: string; url: string; films: Film[] } | null;
  /** Ask the page in front whether it shows a video. */
  lookForFilm: (id: string) => Promise<void>;
  /** The video of a tab into the small player, or back; `film` is one of several. */
  pressPlayer: (id?: string, film?: number) => Promise<void>;
  setFilmChoice: (choice: UIState['filmChoice']) => void;
  /** Permissions in force; they live in the shell's memory only. */
  grants: Grant[];
  /** Tab id → what its page asked for and was refused. */
  asked: Record<string, { origin: string; what: Want }[]>;
  /** Site → until when the Shield is off there (Unix milliseconds). */
  shieldPauses: Record<string, number>;
  /** `minutes` null: until the vault locks. */
  grantSite: (tabId: string, what: Want, minutes: number | null) => Promise<void>;
  endGrant: (id: number) => Promise<void>;
  hearGrants: (news: GrantNews) => void;
  /** 0 minutes puts the Shield back at once. */
  pauseShield: (url: string, minutes: number) => Promise<void>;
  /** Erase what the site of a tab keeps in that tab's account. */
  wipeSite: (tabId: string) => Promise<void>;
  showQr: () => Promise<void>;
  rotateIdentity: () => Promise<void>;
  /** Import the chosen rows of a preview, with the pages that were open if wanted. */
  bringBookmarks: (turn: number, rows: number[], tabs: boolean) => Promise<boolean>;
  /** Take the last import back. */
  unbringBookmarks: () => Promise<void>;
  /** Add tabs brought from another browser, not yet loaded. */
  addAsleep: (pages: { url: string; title: string }[]) => void;
  /** Write the open tabs into the vault now (before they are sent to another device). */
  flushSession: () => Promise<void>;
  /** The network in use has no password. */
  openWifi: boolean;
  /** Open an unencrypted page held back on an open network. */
  proceedInsecure: (id: string) => Promise<void>;
  /** Go on waiting for a page that stopped answering: the notice goes, the page stays as it is. */
  keepWaiting: (id: string) => void;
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
  /** Windows is short of memory: let go of what is not on screen, and say so. */
  easeMemory: () => Promise<void>;
  /** Other tabs came on screen: a playing video goes along in its own window, and back with its tab. */
  followVideo: (prev: Pick<UIState, 'split' | 'activeTabId' | 'ghost'>) => void;
  /** Running on battery: background pages rest sooner. */
  onBattery: boolean;
  /** Windows says that memory is short. */
  strained: boolean;
  /** A copied web address that is offered to be opened. */
  copied: string | null;
  setOnBattery: (on: boolean) => void;
  /** Look once whether a page in the background uses unusually much, and say so. */
  lookForHeavy: () => Promise<void>;
  /** Keep a site's tabs awake, or no longer. */
  toggleNeverSleep: (host: string) => void;

  /** The page's own search bar, its print preview and its size. */
  findInPage: () => Promise<void>;
  printPage: () => Promise<void>;
  zoomPage: (step: 'in' | 'out' | 'reset') => Promise<void>;
  /** What closing the window now would lose, while that is being asked. */
  closing: string[] | null;
  askClosing: (downloads: number) => void;
  stayOpen: () => void;
  closeAnyway: () => void;
  /** Move the finished downloads out of the temporary folder, then close. */
  keepAndClose: () => Promise<void>;

  checkUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installUpdate: (version: string) => Promise<void>;
  seenUpdate: () => Promise<void>;
  openReleases: () => void;
  /** Put the version that ran before back; the app restarts itself. */
  rollback: (version: string) => Promise<void>;
  showToast: (msg: string | null, action?: { label: string; run: () => void }) => void;
  clearError: () => void;
}
