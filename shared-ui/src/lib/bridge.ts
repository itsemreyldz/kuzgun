import { tx } from './lang';
// Typed wrappers over the Tauri commands. This is the only module that
// touches `@tauri-apps/api`; components and the store depend on this surface,
// which keeps them testable without a native shell.

import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AppInfo,
  AppUpdate,
  CmdError,
  DecoyKind,
  DownloadItem,
  FilterRefresh,
  HistoryEntry,
  PageSummary,
  ResourceType,
  SessionTab,
  Settings,
  ShieldEvent,
  ShieldStats,
  PaneEvent,
  PaneSpec,
  Theme,
  VaultView,
  Board,
  Workflow,
  Topic,
  Report,
  Verdict,
  HardwareProfile,
  LocalConfig,
  FoundMedia,
  Opened,
  PageFile,
  ImportResult,
  OpenTab,
  UsbDrive,
  Product,
  PhoneOffer,
  PinnedSite,
  News,
  ImportSource,
  PulseStatus,
  QrMatrix,
  Region,
  CaptureOffer,
  Copied,
  CredentialInput,
  CredentialMeta,
  Article,
  DocumentMeta,
  Macro,
  SnapshotMeta,
  WatchChange,
  Watcher,
  WatcherInput,
  WatchTarget,
  HelloStatus,
  SharesStatus,
  OpenedDocument,
  ExportedPackage,
  ExtensionInfo,
  GeneratorOptions,
  InstalledExtensions,
  SecretField,
  Secrets,
  SyncEvent,
  Synced,
  SyncOffer,
  CardInput,
  CardMeta,
  HealthIssue,
  NoteMeta,
  Rates,
  SnoozedTab,
  SitePrefs,
  WallRow,
  PasskeyMeta,
  PasskeyNews,
  RecallHit,
  DiffLine,
} from './types';

export { isNativeShell };

/** Normalise whatever invoke() rejected with into a `CmdError`. */
export function toCmdError(e: unknown): CmdError {
  if (e && typeof e === 'object' && 'code' in e && 'message' in e) {
    const { code, message } = e as CmdError;
    return { code: String(code), message: String(message) };
  }
  return { code: 'internal', message: typeof e === 'string' ? e : tx('Bilinmeyen hata') };
}

export interface HubStatus {
  hardware: { ram_mb: number; vram_mb: number; cores: number };
  recommended: string | null;
  models: { id: string; name: string; license: string; bytes: number; fit: 'good' | 'slow' | 'too_big'; have: number; ready: boolean }[];
  engine_bytes: number;
  fetching: string | null;
  running: string | null;
}

import type { Addons, Flashcard, Holding, LeakReport, MarketData, PriceLook, Source, Tunnel } from '../features/addons/types';
import type { SdkEntry, SdkMeta } from '../features/addons/sdkTypes';
import type { LauncherContext, LauncherHit } from '../features/launcher/types';
import type { Fault, Health } from '../features/health/types';
import type { PopupAnchor, PopupContext, PopupKind } from './popupTypes';
import { isNativeShell } from './nativeShell';

/** Something the other device sent on purpose (KUZGUN Drop), waiting for the user. */
export type DropArrival =
  | { kind: 'tab'; id: number; url: string; title: string }
  | { kind: 'text'; id: number; text: string }
  | { kind: 'file'; id: number; name: string; size: number; state: 'offered' | 'receiving' | 'done' | 'failed'; saved: string | null };

export interface MeshStatus {
  state: 'off' | 'waiting' | 'connected';
  clip: boolean;
  tasks: boolean;
  shared: string[];
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw toCmdError(e);
  }
}

export const bridge = {
  appInfo: () => call<AppInfo>('app_info'),
  langSet: (lang: string) => call<void>('lang_set', { lang }),
  /** The look on screen: the shell keeps the choice for the next start and recolours its window. */
  shellTheme: (mode: string, light: boolean) => call<void>('shell_theme', { mode, light }),

  vaultCreate: (password: string) => call<VaultView>('vault_create', { password }),
  vaultUnlock: (password: string) => call<VaultView>('vault_unlock', { password }),
  vaultLock: () => call<void>('vault_lock'),
  vaultSnapshot: () => call<VaultView | null>('vault_snapshot'),
  vaultChangePassword: (newPassword: string) => call<VaultView>('vault_change_password', { newPassword }),
  updateSettings: (settings: Settings) => call<VaultView>('vault_update_settings', { settings }),
  updateTheme: (theme: Theme) => call<VaultView>('vault_update_theme', { theme }),
  setGhostDecoy: (decoy: DecoyKind) => call<VaultView>('vault_set_ghost_decoy', { decoy }),
  addBookmark: (title: string, url: string, folder = '') => call<VaultView>('vault_add_bookmark', { title, url, folder }),
  describeBookmark: (id: string, note: string, cover: string) => call<VaultView>('vault_describe_bookmark', { id, note, cover }),
  dockAdd: (title: string, url: string) => call<VaultView>('dock_add', { title, url }),
  dockRemove: (url: string) => call<VaultView>('dock_remove', { url }),
  /** Requests blocked in the last seven days. */
  insecureAllow: (url: string) => call<void>('insecure_allow', { url }),
  networkOpen: () => call<boolean>('network_open'),
  onNetwork: (cb: (open: boolean) => void): Promise<UnlistenFn> => listen<boolean>('kuzgun://network', (e) => cb(e.payload)),
  /** Windows is running low on memory. */
  onPressure: (cb: () => void): Promise<UnlistenFn> => listen('kuzgun://pressure', () => cb()),
  /** A tray menu entry the interface has to carry out. */
  onTray: (cb: (action: string) => void): Promise<UnlistenFn> => listen<string>('kuzgun://tray', (e) => cb(e.payload)),
  healthSnapshot: () => call<Health>('health_snapshot'),
  healthStop: (agent: string) => call<void>('health_stop', { agent }),
  healthReport: (faults: Fault[]) => call<string>('health_report', { faults }),
  healthReportSave: (faults: Fault[]) => call<string | null>('health_report_save', { faults }),
  launcherStatus: () => call<{ listening: boolean }>('launcher_status'),
  spotlightContext: () => call<LauncherContext>('spotlight_context'),
  spotlightSearch: (query: string) => call<LauncherHit[]>('spotlight_search', { query }),
  spotlightOpen: (url: string) => call<void>('spotlight_open', { url }),
  spotlightNotes: () => call<void>('spotlight_notes'),
  spotlightCopy: (id: string) => call<number>('spotlight_copy', { id }),
  spotlightAi: (translate: boolean, text: string) => call<string>('spotlight_ai', { translate, text }),
  spotlightClose: () => call<void>('spotlight_close'),
  /** The serial of the popup that opened, or null when the click only closed the previous one. */
  popupOpen: (kind: PopupKind, anchor: PopupAnchor, payload: unknown) => call<number | null>('popup_open', { kind, anchor, payload }),
  popupNotify: (action: unknown) => call<void>('popup_notify', { action }),
  popupClose: () => call<void>('popup_close'),
  popupFit: (height: number) => call<void>('popup_fit', { height }),
  popupContext: () => call<PopupContext>('popup_context'),
  popupAction: (action: unknown) => call<void>('popup_action', { action }),
  onPopupAction: (cb: (action: unknown) => void): Promise<UnlistenFn> => listen<unknown>('kuzgun://popup-action', (e) => cb(e.payload)),
  onPopupClosed: (cb: (serial: number) => void): Promise<UnlistenFn> => listen<number>('kuzgun://popup-closed', (e) => cb(e.payload)),
  onSpotlight: (cb: (to: { url?: string; panel?: 'records' }) => void): Promise<UnlistenFn> => listen<{ url?: string; panel?: 'records' }>('spotlight-open', (e) => cb(e.payload)),
  /** Files handed over by the operating system, taken once. */
  takeOpened: () => call<Opened[]>('take_opened'),
  onOpened: (cb: () => void): Promise<UnlistenFn> => listen('kuzgun://opened', () => cb()),
  /** The KUZGUN window was returned to, whichever of its views took the keyboard. */
  onAppFocus: (cb: () => void): Promise<UnlistenFn> => listen('tauri://focus', () => cb()),
  comparePages: (ids: string[]) => call<(Product | null)[]>('compare_pages', { ids }),
  phonePick: () => call<PhoneOffer | null>('phone_pick'),
  /** A dropped file travels as raw bytes; its name goes in a header. */
  phoneDrop: (name: string, bytes: Uint8Array) => invoke<PhoneOffer>('phone_drop', bytes, { headers: { 'x-file-name': encodeURIComponent(name) } }),
  phoneText: (text: string) => call<PhoneOffer>('phone_text', { text }),
  phoneStop: () => call<void>('phone_stop'),
  onPhone: (cb: (state: 'sent' | 'expired') => void): Promise<UnlistenFn> => listen<'sent' | 'expired'>('kuzgun://phone', (e) => cb(e.payload)),
  usbDrives: () => call<UsbDrive[]>('usb_drives'),
  usbKeyStatus: () => call<{ name: string; present: boolean } | null>('usb_key_status'),
  usbKeySet: (serial: number | null) => call<void>('usb_key_set', { serial }),
  onUsbKey: (cb: (present: boolean) => void): Promise<UnlistenFn> => listen<boolean>('kuzgun://usb-key', (e) => cb(e.payload)),
  privacySummary: () => call<{ today: number; week: number }>('privacy_summary'),
  pinsSet: (pins: PinnedSite[]) => call<VaultView>('pins_set', { pins }),
  feedAdd: (url: string) => call<VaultView>('feed_add', { url }),
  feedRemove: (url: string) => call<VaultView>('feed_remove', { url }),
  feedNews: () => call<News>('feed_news'),
  /** Freeze a hidden tab's page; `false` if the engine would not. */
  paneSuspend: (id: string) => call<boolean>('pane_suspend', { id }),
  /** The page's icon as a `data:` PNG, from the engine; null when it has none. */
  paneFavicon: (id: string) => call<string | null>('pane_favicon', { id }),
  /** Bytes of memory a tab's page uses. */
  paneMemory: (id: string) => call<number | null>('pane_memory', { id }),
  /** Is the Ctrl key physically down right now? */
  controlHeld: () => call<boolean>('control_held'),
  /** Hold back desktop notifications. */
  noticesQuiet: (on: boolean) => call<void>('notices_quiet', { on }),
  /** Shrink the window to the corner strip, or bring it back. */
  miniMode: (on: boolean, onTop: boolean) => call<void>('mini_mode', { on, onTop }),
  updateBookmark: (id: string, title: string, url: string, folder: string) =>
    call<VaultView>('vault_update_bookmark', { id, title, url, folder }),
  removeBookmark: (id: string) => call<VaultView>('vault_remove_bookmark', { id }),
  createFolder: (name: string) => call<VaultView>('vault_create_folder', { name }),
  renameFolder: (from: string, to: string) => call<VaultView>('vault_rename_folder', { from, to }),
  removeFolder: (name: string) => call<VaultView>('vault_remove_folder', { name }),

  historyRecord: (url: string, title: string) => call<HistoryEntry | null>('history_record', { url, title }),
  historyRemove: (url: string) => call<VaultView>('history_remove', { url }),
  historyClear: () => call<VaultView>('history_clear'),
  sessionSave: (tabs: SessionTab[]) => call<void>('session_save', { tabs }),
  /** "Oturumu Temizle": cookies, caches, telemetry, downloads and the saved session. */
  sessionClear: (clearHistory: boolean) => call<VaultView>('session_clear', { clearHistory }),

  downloadsList: () => call<DownloadItem[]>('downloads_list'),
  downloadCancel: (id: number) => call<void>('download_cancel', { id }),
  downloadResume: (id: number) => call<void>('download_resume', { id }),
  downloadHash: (id: number) => call<string>('download_hash', { id }),
  downloadUrl: (url: string) => call<number>('download_url', { url }),
  downloadSplit: (id: number) => call<number>('download_split', { id }),
  pageFiles: (id: string) => call<PageFile[]>('page_files', { id }),
  pageFilesSave: (id: string, urls: string[]) => call<{ saved: number; failed: number } | null>('page_files_save', { id, urls }),
  downloadRemove: (id: number) => call<void>('download_remove', { id }),
  downloadSave: (id: number) => call<string>('download_save', { id }),
  downloadReveal: (id: number) => call<void>('download_reveal', { id }),
  onDownloadsChanged: (cb: () => void): Promise<UnlistenFn> => listen('kuzgun://downloads', () => cb()),

  /** Resolve a host ahead of navigation (DNS warm-up). */
  netPrefetch: (url: string) => call<boolean>('net_prefetch', { url }),

  shieldCheck: (url: string, sourceUrl: string | null, resourceType: ResourceType = 'document') =>
    call<Verdict>('shield_check', { url, sourceUrl, resourceType }),
  shieldStats: () => call<ShieldStats>('shield_stats'),
  shieldEventsSince: (after: number) => call<ShieldEvent[]>('shield_events_since', { after }),
  shieldRecentEvents: (limit: number) => call<ShieldEvent[]>('shield_recent_events', { limit }),
  shieldSetEnabled: (enabled: boolean) => call<void>('shield_set_enabled', { enabled }),
  shieldSetSite: (url: string, enabled: boolean) => call<VaultView>('shield_set_site', { url, enabled }),
  wallRequests: (tab: string) => call<WallRow[]>('wall_requests', { tab }),
  wallBlock: (url: string, host: string, on: boolean) => call<VaultView>('wall_block', { url, host, on }),
  aliasAddressSet: (address: string) => call<VaultView>('alias_address_set', { address }),
  aliasFill: (pane: string) => call<{ address: string; deliverable: boolean; with_password: boolean }>('alias_fill', { pane }),
  passkeyArm: (pane: string) => call<{ keys: number }>('passkey_arm', { pane }),
  passkeyDisarm: () => call<void>('passkey_disarm'),
  passkeysList: () => call<PasskeyMeta[]>('passkeys_list'),
  passkeysRemove: (credentialId: string) => call<void>('passkeys_remove', { credentialId }),
  onPasskey: (cb: (news: PasskeyNews) => void): Promise<UnlistenFn> => listen('kuzgun://passkey', (e) => cb(e.payload as PasskeyNews)),
  recallKeep: (pane: string) => call<boolean>('recall_keep', { pane }),
  recallSearch: (text: string, utcOffsetMin: number) => call<{ hits: RecallHit[]; semantic: boolean }>('recall_search', { text, utcOffsetMin }),
  recallCount: () => call<number>('recall_count'),
  recallForget: (url: string) => call<void>('recall_forget', { url }),
  recallClear: () => call<number>('recall_clear'),
  bagCompare: (pane: string, id: string) => call<DiffLine[]>('bag_compare', { pane, id }),
  siteShredSet: (url: string, on: boolean) => call<VaultView>('site_shred_set', { url, on }),
  siteShred: (tab: string, visited: string[], open: string[], container: string) => call<void>('site_shred', { tab, visited, open, container }),
  onShieldChanged: (cb: () => void): Promise<UnlistenFn> => listen('kuzgun://shield', () => cb()),

  pageSummary: (url: string, id?: string) => call<PageSummary>('page_summary', { url, id: id ?? null }),

  ghostBurn: (lockVault: boolean) => call<void>('ghost_burn', { lockVault }),

  /** Make the native page webviews match `panes` (create / move / show / hide / navigate / close). Idempotent. */
  panesSync: (panes: PaneSpec[]) => call<void>('panes_sync', { panes }),
  onPaneEvent: (cb: (e: PaneEvent) => void): Promise<UnlistenFn> => listen<PaneEvent>('kuzgun://pane', (e) => cb(e.payload)),
  /** Back / forward / reload inside one page webview. */
  paneHistory: (id: string, action: 'back' | 'forward' | 'reload') => call<void>('pane_history', { id, action }),
  panesAudible: () => call<string[]>('panes_audible'),
  /** Move the keyboard from a page webview back to the browser UI. */
  shellFocus: () => call<void>('shell_focus'),
  paneFocus: (id: string) => call<void>('pane_focus', { id }),

  /** Browsers on this PC that have bookmarks (only their bookmark files are read). */
  importSources: () => call<ImportSource[]>('import_sources'),
  importBookmarks: (sources: string[]) => call<ImportResult>('import_bookmarks', { sources }),
  importTabs: (sources: string[]) => call<OpenTab[]>('import_tabs', { sources }),
  /** Pick a password CSV export; `null` if the window was closed. */
  importPasswordsCsv: () => call<ImportResult | null>('import_passwords_csv'),
  importDeleteCsv: () => call<boolean>('import_delete_csv'),
  qrCode: (text: string) => call<QrMatrix>('qr_code', { text }),
  clipboardWrite: (text: string) => call<void>('clipboard_write', { text }),
  paneSelection: (id: string) => call<string>('pane_selection', { id }),
  paneForceDark: (id: string, on: boolean) => call<'on' | 'off' | 'dark'>('pane_force_dark', { id, on }),
  /** Picture of the page as a data URL; the shell keeps it until read or discarded. */
  ocrCapture: (id: string) => call<string>('ocr_capture', { id }),
  ocrRead: (region: Region, copy = true) => call<string>('ocr_read', { region, copy }),
  ocrDiscard: () => call<void>('ocr_discard'),
  identityGet: () => call<HardwareProfile>('identity_get'),
  identityRotate: () => call<HardwareProfile>('identity_rotate'),
  /** Close native pages (all when `ids` is null); the next sync recreates them. */
  panesReset: (ids: string[] | null) => call<void>('panes_reset', { ids }),

  gameStatus: () => call<PulseStatus>('game_status'),
  gameSetManual: (on: boolean) => call<PulseStatus>('game_set_manual', { on }),
  onGameChanged: (cb: (s: PulseStatus) => void): Promise<UnlistenFn> =>
    listen<PulseStatus>('kuzgun://game', (e) => cb(e.payload)),

  /** Whether this run sends page traffic through the DoH / fragmentation proxy. */
  dpiRunning: () => call<boolean>('dpi_running'),
  appRelaunch: () => call<void>('app_relaunch'),

  passwordsList: (query: string) => call<CredentialMeta[]>('passwords_list', { query }),
  passwordsForUrl: (url: string) => call<CredentialMeta[]>('passwords_for_url', { url }),
  passwordsAdd: (input: CredentialInput) => call<string>('passwords_add', { input }),
  passwordsUpdate: (id: string, input: CredentialInput) => call<void>('passwords_update', { id, input }),
  passwordsRemove: (id: string) => call<void>('passwords_remove', { id }),
  /** The secrets of one entry, to show or edit it. */
  passwordsReveal: (id: string) => call<Secrets>('passwords_reveal', { id }),
  /** Copied by the shell and cleared again after a while. */
  passwordsCopy: (id: string, field: SecretField) => call<Copied>('passwords_copy', { id, field }),
  passwordsCopyText: (text: string) => call<number>('passwords_copy_text', { text }),
  passwordsGenerate: (options: GeneratorOptions) => call<string>('passwords_generate', { options }),
  passwordsFill: (pane: string, id: string) => call<'ok' | 'user_only'>('passwords_fill', { pane, id }),
  /** Write the current one-time code into the page's code box. */
  passwordsFillCode: (pane: string, id: string) => call<void>('passwords_fill_code', { pane, id }),
  /** A made-up person for sign-up forms; the same one per site. */
  personaFill: (pane: string) => call<number>('persona_fill', { pane }),
  accountClosingPage: (url: string) => call<string | null>('account_closing_page', { url }),
  helloStatus: () => call<HelloStatus>('hello_status'),
  helloEnable: (password: string) => call<void>('hello_enable', { password }),
  helloDisable: () => call<void>('hello_disable'),
  helloUnlock: () => call<VaultView>('hello_unlock'),
  /** Open a vault that was left as a session, without the password. */
  sessionUnlock: () => call<VaultView>('session_unlock'),
  sessionEnable: (password: string) => call<void>('session_enable', { password }),
  sharesStatus: () => call<SharesStatus | null>('shares_status'),
  sharesCreate: (password: string, needed: number, total: number) => call<string[]>('shares_create', { password, needed, total }),
  sharesRemove: () => call<void>('shares_remove'),
  sharesRecover: (parts: string[], newPassword: string) => call<VaultView>('shares_recover', { parts, newPassword }),
  recoverySave: (password: string) => call<string | null>('recovery_save', { password }),
  recoveryHide: (password: string, picture: string) => call<string | null>('recovery_hide', { password, picture }),
  recoveryPick: () => call<string | null>('recovery_pick'),
  recoveryRestore: (path: string, password: string) => call<VaultView>('recovery_restore', { path, password }),
  bagSave: (pane: string) => call<void>('bag_save', { pane }),
  bagList: () => call<SnapshotMeta[]>('bag_list'),
  bagRead: (id: string) => call<Article>('bag_read', { id }),
  bagRemove: (id: string) => call<void>('bag_remove', { id }),
  /** The value selected on the page, if it can be watched. */
  watchTarget: (pane: string) => call<WatchTarget>('watch_target', { pane }),
  watchersList: () => call<Watcher[]>('watchers_list'),
  watchersAdd: (input: WatcherInput) => call<void>('watchers_add', { input }),
  watchersRemove: (id: string) => call<void>('watchers_remove', { id }),
  watchersCheck: (id: string) => call<Watcher[]>('watchers_check', { id }),
  onWatch: (cb: (c: WatchChange) => void): Promise<UnlistenFn> => listen<WatchChange>('kuzgun://watch', (e) => cb(e.payload)),
  onResearch: (cb: (topic: string) => void): Promise<UnlistenFn> => listen<string>('kuzgun://research', (e) => cb(e.payload)),
  macroSave: (value: Macro) => call<VaultView>('macro_save', { value }),
  macroRemove: (name: string) => call<VaultView>('macro_remove', { name }),
  windowPlace: (screen: string) => call<void>('window_place', { screen }),
  windowScreens: () => call<number>('window_screens'),
  documentsList: () => call<DocumentMeta[]>('documents_list'),
  documentsAdd: (name: string, mime: string, data: string) => call<string>('documents_add', { name, mime, data }),
  documentsOpen: (id: string, page: number) => call<OpenedDocument>('documents_open', { id, page }),
  documentsExport: (id: string) => call<string | null>('documents_export', { id }),
  documentsRemove: (id: string) => call<void>('documents_remove', { id }),
  passwordsCapture: (pane: string) => call<CaptureOffer>('passwords_capture', { pane }),
  passwordsCaptureSave: () => call<void>('passwords_capture_save'),
  passwordsCaptureDiscard: () => call<void>('passwords_capture_discard'),

  syncHostStart: () => call<SyncOffer>('sync_host_start'),
  syncHostStop: () => call<void>('sync_host_stop'),
  syncDiscover: () => call<{ name: string; address: string }[]>('sync_discover'),
  syncConnect: (target: string, code: string) => call<Synced>('sync_connect', { target, code }),
  syncExport: (changesOnly: boolean) => call<ExportedPackage | null>('sync_export', { changesOnly }),
  syncPickPackage: () => call<string | null>('sync_pick_package'),
  syncImport: (path: string, code: string) => call<Synced>('sync_import', { path, code }),
  onSync: (cb: (e: SyncEvent) => void): Promise<UnlistenFn> => listen<SyncEvent>('kuzgun://sync', (e) => cb(e.payload)),

  extensionsList: () => call<InstalledExtensions>('extensions_list'),
  /** Choose a folder or archive; nothing is installed until confirmed. */
  extensionsPick: (kind: 'folder' | 'archive') => call<ExtensionInfo | null>('extensions_pick', { kind }),
  extensionsInstall: (id: string) => call<InstalledExtensions>('extensions_install', { id }),
  extensionsDiscard: () => call<void>('extensions_discard'),
  extensionsSetEnabled: (id: string, enabled: boolean) => call<InstalledExtensions>('extensions_set_enabled', { id, enabled }),
  extensionsRemove: (id: string) => call<InstalledExtensions>('extensions_remove', { id }),
  extensionsOpen: (id: string, page: 'popup' | 'options') => call<void>('extensions_open', { id, page }),
  /** A link followed inside an extension window. */
  onOpenUrl: (cb: (url: string) => void): Promise<UnlistenFn> => listen<string>('kuzgun://open-url', (e) => cb(e.payload)),

  paneSetAudio: (id: string, muted: boolean, volume: number) => call<void>('pane_set_audio', { id, muted, volume }),
  /** Visit an address despite the imitation warning (until restart). */
  lookalikeAllow: (url: string) => call<void>('lookalike_allow', { url }),
  windowCaptureGuard: (on: boolean) => call<void>('window_capture_guard', { on }),
  /** The window follows a page that went full screen. */
  windowFullscreen: (on: boolean) => call<void>('window_fullscreen', { on }),
  /** Ask a page to leave full screen. */
  paneExitFullscreen: (id: string) => call<void>('pane_exit_fullscreen', { id }),
  /** End the process that draws a page which stopped answering (the other tabs are untouched). */
  paneEndRenderer: (id: string) => call<void>('pane_end_renderer', { id }),
  clipboardRead: () => call<string>('clipboard_read'),
  exchangeRates: () => call<Rates>('exchange_rates'),
  decoyStatus: () => call<boolean>('decoy_status'),
  decoySet: (password: string) => call<void>('decoy_set', { password }),
  decoyRemove: () => call<void>('decoy_remove'),
  passwordsHealth: () => call<HealthIssue[]>('passwords_health'),
  notesList: () => call<NoteMeta[]>('notes_list'),
  notesGet: (id: string) => call<string>('notes_get', { id }),
  notesSave: (id: string | null, title: string, body: string) => call<string>('notes_save', { id, title, body }),
  notesRemove: (id: string) => call<void>('notes_remove', { id }),
  cardsList: () => call<CardMeta[]>('cards_list'),
  cardsAdd: (input: CardInput) => call<string>('cards_add', { input }),
  cardsRemove: (id: string) => call<void>('cards_remove', { id }),
  cardsCopy: (id: string) => call<number>('cards_copy', { id }),
  cardsFill: (pane: string, id: string) => call<void>('cards_fill', { pane, id }),
  snoozeTab: (url: string, title: string, wakeMs: number) => call<VaultView>('snooze_tab', { url, title, wakeMs }),
  snoozeWakeDue: () => call<{ tabs: SnoozedTab[]; view: VaultView }>('snooze_wake_due'),
  snoozeRemove: (id: string) => call<VaultView>('snooze_remove', { id }),

  /** Run one of the in-page tools (see `pagetools.rs` for the list). */
  localConfigSet: (config: LocalConfig) => call<VaultView>('local_config_set', { config }),
  aiModels: () => call<string[]>('ai_models'),
  aiChat: (messages: { role: string; content: string }[]) => call<string>('ai_chat', { messages }),
  aiTranscribe: (audio: string, fileName: string, mime: string, format: 'json' | 'srt') =>
    call<string>('ai_transcribe', { audio, fileName, mime, format }),
  /** Pick a recording or video and save its subtitles; null if the user closed a window. */
  subtitleFile: () => call<{ path: string; srt: string } | null>('subtitle_file'),
  notesAddPage: (url: string, title: string, body: string) => call<string>('notes_add_page', { url, title, body }),
  cleanLink: (url: string) => call<string>('clean_link', { url }),
  /** A picture made here, kept temporarily on the download shelf. */
  shelfAdd: (name: string, data: string) => call<number>('shelf_add', { name, data }),
  /** Hand a downloaded file to the upload box of the open page. */
  shelfUpload: (pane: string, id: number) => call<void>('shelf_upload', { pane, id }),
  /** A real drag of the file; call while the mouse button is down. */
  shelfDrag: (id: number) => call<void>('shelf_drag', { id }),
  saveImage: (name: string, data: string) => call<string | null>('save_image', { name, data }),
  paneScreenshot: (id: string, full: boolean) => call<string>('pane_screenshot', { id, full }),
  mediaStreams: (id: string, page: string) => call<FoundMedia[]>('media_streams', { id, page }),
  mediaDownload: (id: string, page: string, url: string, format: string) =>
    call<string | null>('media_download', { id, page, url, format }),
  ffmpegReady: () => call<boolean>('ffmpeg_ready'),
  ffmpegPick: () => call<boolean>('ffmpeg_pick'),
  convertMedia: (format: string) => call<string | null>('convert_media', { format }),
  pdfPages: (file: string) => call<number>('pdf_pages', { file }),
  pdfMerge: (files: string[]) => call<string | null>('pdf_merge', { files }),
  pdfExtract: (file: string, ranges: string, name: string) => call<string | null>('pdf_extract', { file, ranges, name }),
  paneTool: <T = unknown>(id: string, name: string, args: unknown[] = []) => call<T>('pane_tool', { id, name, args }),
  paneFormRestore: (id: string, url: string) => call<number>('pane_form_restore', { id, url }),
  /** Answers the file written, or null if the user closed the window. */
  paneSavePdf: (id: string, name: string) => call<string | null>('pane_save_pdf', { id, name }),
  pageChanges: (id: string, url: string) => call<number>('page_changes', { id, url }),
  linkPreview: (id: string, url: string, x: number, y: number) => call<void>('link_preview', { id, url, x, y }),
  sitePrefs: (url: string) => call<SitePrefs>('site_prefs', { url }),
  sitePrefsSet: (url: string, prefs: SitePrefs) => call<VaultView>('site_prefs_set', { url, prefs }),
  focusReady: (url: string) => call<boolean>('focus_ready', { url }),
  agentPage: <T,>(pane: string, op: string, args: object) => call<T>('agent_page', { pane, op, args }),
  studioPage: (file: string, page: number) => call<{ png: string; pages: number; width: number; height: number }>('studio_page', { file, page }),
  studioScan: (file: string, page: number) => call<{ kind: string; text: string; x: number; y: number; w: number; h: number }[]>('studio_scan', { file, page }),
  studioAnnotate: (file: string, marks: object[], name: string) => call<string | null>('studio_annotate', { file, marks, name }),
  studioFlatten: (pages: { jpeg: string; width: number; height: number }[], name: string) => call<string | null>('studio_flatten', { pages, name }),
  studioSqlite: (file: string, table: string | null) => call<{ tables: string[]; rows: string[][]; total: number }>('studio_sqlite', { file, table }),
  studioRequest: (request: { method: string; url: string; headers: [string, string][]; body: string }) => call<{ status: number; headers: [string, string][]; body: string; millis: number; truncated: boolean }>('studio_request', { request }),
  textSave: (name: string, content: string) => call<string | null>('studio_save_text', { name, content }),
  studioReadPicture: (png: string, region: { x: number; y: number; w: number; h: number }) => call<string>('studio_read_picture', { png, region }),
  recordingSave: async (bytes: Uint8Array) => {
    try {
      return await invoke<string | null>('studio_save_recording', bytes);
    } catch (e) {
      throw toCmdError(e);
    }
  },
  aiLook: (png: string, question: string) => call<string>('ai_look', { png, question }),
  studioProof: (id: string) => call<string | null>('studio_proof', { id }),
  studioProofCheck: (file: string) => call<{ url: string; title: string; taken_ms: number; fingerprint: string; ours: boolean }>('studio_proof_check', { file }),
  hubStatus: () => call<HubStatus>('hub_status'),
  hubDownload: (id: string) => call<HubStatus>('hub_download', { id }),
  hubCancel: () => call<void>('hub_cancel'),
  hubDelete: (id: string) => call<HubStatus>('hub_delete', { id }),
  hubStart: (id: string) => call<HubStatus>('hub_start', { id }),
  hubStop: () => call<HubStatus>('hub_stop'),
  onHub: (cb: (p: { id: string; done: number; total: number }) => void): Promise<UnlistenFn> => listen<{ id: string; done: number; total: number }>('kuzgun://hub', (e) => cb(e.payload)),
  sdkList: () => call<SdkMeta[]>('sdk_list'),
  sdkCheck: (text: string) => call<SdkMeta>('sdk_check', { text }),
  sdkInstall: (text: string) => call<VaultView>('sdk_install', { text }),
  sdkRemove: (id: string) => call<VaultView>('sdk_remove', { id }),
  sdkTheme: (id: string) => call<VaultView>('sdk_theme', { id }),
  sdkRun: (id: string, values: Record<string, string>, tab: string | null) => call<string>('sdk_run', { id, values, tab }),
  sdkStore: () => call<SdkEntry[]>('sdk_store'),
  sdkStoreGet: (id: string) => call<string>('sdk_store_get', { id }),
  addonsGet: () => call<Addons>('addons_get'),
  addonsSet: (id: string, on: boolean) => call<Addons>('addons_set', { id, on }),
  addonRead: (tab: string, id: string) => call<unknown>('addon_read', { tab, id }),
  addonHoldingsSet: (holdings: Holding[], strip: boolean) => call<Addons>('addon_holdings_set', { holdings, strip }),
  addonMarket: () => call<MarketData>('addon_market'),
  addonLeaks: () => call<LeakReport>('addon_leaks'),
  addonTunnelsSet: (tunnels: Tunnel[]) => call<Addons>('addon_tunnels_set', { tunnels }),
  addonTunnelSpace: (space: string, tunnel: string) => call<VaultView>('addon_tunnel_space', { space, tunnel }),
  addonFeedRead: (urls: string[]) => call<Addons>('addon_feed_read', { urls }),
  addonFocusSites: (sites: string[]) => call<Addons>('addon_focus_sites', { sites }),
  addonFocusStart: (minutes: number, open: string[]) => call<{ until_ms: number; closed: boolean[] }>('addon_focus_start', { minutes, open }),
  addonFocusStop: () => call<void>('addon_focus_stop'),
  addonPriceLook: (tab: string) => call<PriceLook | null>('addon_price_look', { tab }),
  addonPriceRemove: (url: string) => call<Addons>('addon_price_remove', { url }),
  addonSourceSave: (source: Source) => call<Addons>('addon_source_save', { source }),
  addonSourceRemove: (url: string) => call<Addons>('addon_source_remove', { url }),
  addonCardsAdd: (cards: Flashcard[]) => call<Addons>('addon_cards_add', { cards }),
  addonCardRemove: (front: string, back: string) => call<Addons>('addon_card_remove', { front, back }),
  meshHost: () => call<Omit<SyncOffer, 'name'>>('mesh_host'),
  meshJoin: (target: string, code: string) => call<MeshStatus>('mesh_join', { target, code }),
  meshStatus: () => call<MeshStatus>('mesh_status'),
  meshStop: () => call<MeshStatus>('mesh_stop'),
  meshOptions: (clip: boolean, tasks: boolean) => call<MeshStatus>('mesh_options', { clip, tasks }),
  meshShare: (id: string) => call<MeshStatus>('mesh_share', { id }),
  meshSummarize: (text: string) => call<string>('mesh_summarize', { text }),
  dropInbox: () => call<DropArrival[]>('drop_inbox'),
  dropAccept: (id: number) => call<void>('drop_accept', { id }),
  dropDismiss: (id: number) => call<void>('drop_dismiss', { id }),
  dropSendTab: (url: string, title: string) => call<void>('drop_send_tab', { url, title }),
  dropSendText: (text: string) => call<void>('drop_send_text', { text }),
  dropSendFile: () => call<string | null>('drop_send_file'),
  onMesh: (cb: (e: { kind: 'connected' | 'closed' | 'board' | 'clip' | 'drop'; id: string }) => void): Promise<UnlistenFn> => listen<{ kind: 'connected' | 'closed' | 'board' | 'clip' | 'drop'; id: string }>('kuzgun://mesh', (e) => cb(e.payload)),
  researchList: () => call<{ topics: Topic[]; reports: Report[] }>('research_list'),
  researchSave: (topic: Topic) => call<void>('research_save', { topic }),
  researchRemove: (id: string) => call<void>('research_remove', { id }),
  researchRun: (id: string) => call<void>('research_run', { id }),
  researchSeen: () => call<void>('research_seen'),
  researchReportRemove: (id: string) => call<void>('research_report_remove', { id }),
  workflowsList: () => call<Workflow[]>('workflows_list'),
  workflowSave: (flow: Workflow) => call<void>('workflow_save', { flow }),
  workflowRemove: (id: string) => call<void>('workflow_remove', { id }),
  boardsList: () => call<Board[]>('boards_list'),
  boardSave: (board: Board) => call<void>('board_save', { board }),
  boardRemove: (id: string) => call<void>('board_remove', { id }),

  refreshFilters: () => call<FilterRefresh | null>('updater_refresh_filters'),
  appUpdateCheck: () => call<AppUpdate | null>('app_update_check'),
  appUpdateInstall: () => call<void>('app_update_install'),

  onUpdateReady: (cb: (u: AppUpdate) => void): Promise<UnlistenFn> =>
    listen<AppUpdate>('kuzgun://update-ready', (e) => cb(e.payload)),
  onUpdateProgress: (cb: (received: number, total: number | null) => void): Promise<UnlistenFn> =>
    listen<[number, number | null]>('kuzgun://update-progress', (e) => cb(e.payload[0], e.payload[1])),
  appPreviousVersion: () => call<{ version: string; restores_vault: boolean } | null>('app_previous_version'),
  appRollback: () => call<void>('app_rollback'),
  onFiltersUpdated: (cb: (f: FilterRefresh) => void): Promise<UnlistenFn> =>
    listen<FilterRefresh>('kuzgun://filters-updated', (e) => cb(e.payload)),
};

export type Bridge = typeof bridge;

export { windowControls, requestAttention, setNativeTitle } from './nativeWindow';
