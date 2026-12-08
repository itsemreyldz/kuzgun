import type { ContainerId } from './containers';
// Mirrors the serde types exposed by desktop-client/src-tauri (and core-vault).

export type DecoyKind = 'news' | 'weather';

export interface Settings {
  auto_update: boolean;
  shield_enabled: boolean;
  block_third_party_cookies: boolean;
  fingerprint_guard: boolean;
  ghost_decoy: DecoyKind;
  save_history: boolean;
  memory_saver: boolean;
  sleep_after_minutes: number;
  preconnect: boolean;
  /** Search with Google, dressed as KUZGUN Search (off: DuckDuckGo). */
  search_cockpit: boolean;
  cookie_banners: boolean;
  youtube_cleaner: boolean;
  game_mode_auto: boolean;
  dpi_optimize: boolean;
  /** Load the user's browser extensions (takes effect after a restart). */
  extensions_enabled: boolean;
  show_status_bar: boolean;
  strip_tracking: boolean;
  lookalike_warning: boolean;
  public_wifi_shield: boolean;
  capture_guard: boolean;
  vertical_tabs: boolean;
  group_tabs: boolean;
  auto_duck: boolean;
  link_hints: boolean;
  mouse_gestures: boolean;
  link_preview: boolean;
  link_preview_hover: boolean;
  form_recovery: boolean;
  video_memory: boolean;
  clipboard_guard: boolean;
  dictionary: boolean;
  /** Warm light over pages, in percent (0 = off). */
  warm_filter: number;
  webrtc_guard: boolean;
  auto_dark: boolean;
  change_highlight: boolean;
  /** "HH:MM" when the evening look begins; empty = off. */
  sunset_at: string;
  /** Recognise a copied parcel number on the start page. */
  parcel_card: boolean;
}

/** What the user chose for one site. */
export interface SitePrefs {
  host: string;
  /** CSS selectors kept hidden. */
  hidden: string[];
  /** Percent; 0 leaves the page alone. */
  font_scale: number;
  font: '' | 'serif' | 'sans' | 'mono';
  /** Percent; 0 leaves the player alone. */
  video_speed: number;
  video_quality: string;
}

/** Settings that belong to this computer and are never synced. */
export interface LocalConfig {
  ai_endpoint: string;
  ai_model: string;
  speech_endpoint: string;
  speech_model: string;
  /** Set only by picking the program in a file window. */
  ffmpeg: string;
}

export type ThemePreset = 'onyx' | 'frost' | 'emerald' | 'oled';

export interface Theme {
  preset: ThemePreset;
  accent: string;
  ghost_accent: string;
  glass_opacity: number;
}

export interface Bookmark {
  id: string;
  title: string;
  url: string;
  created_ms: number;
  /** '' = top level */
  folder: string;
  note?: string;
  /** A small `data:image/…` picture for the card view. */
  cover?: string;
}

/** A web app pinned to the left edge. */
export interface DockApp {
  url: string;
  title: string;
}

export interface HistoryEntry {
  url: string;
  title: string;
  last_visit_ms: number;
  visits: number;
}

export interface SessionTab {
  /** Work space id; absent = everyday browsing. */
  space?: string;
  container?: ContainerId;
  url: string;
  title: string;
  pinned: boolean;
  tag: string | null;
}

export interface VaultData {
  schema_version: number;
  settings: Settings;
  theme: Theme;
  bookmarks: Bookmark[];
  folders: string[];
  history: HistoryEntry[];
  session: SessionTab[];
  shield_exceptions: string[];
  filter_serial: number;
  hardware_seed: number;
  snoozed: SnoozedTab[];
  sites: SitePrefs[];
  local: LocalConfig;
  macros: Macro[];
  dock: DockApp[];
  pins?: PinnedSite[];
  feeds?: PinnedSite[];
}

export interface SnoozedTab {
  id: string;
  url: string;
  title: string;
  wake_ms: number;
}

export interface NoteMeta {
  id: string;
  title: string;
  updated_ms: number;
  /** The page the note belongs to; empty for a free note. */
  url: string;
}

export interface CardMeta {
  id: string;
  label: string;
  holder: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
}

export interface CardInput {
  label: string;
  holder: string;
  number: string;
  exp_month: number;
  exp_year: number;
}

export interface HealthIssue {
  id: string;
  title: string;
  username: string;
  weak: boolean;
  reused_with: number;
}

export interface Rates {
  date: string;
  lira_per: Record<string, number>;
}

export interface VaultView {
  data: VaultData;
  generation: number;
  recovered: boolean;
  migrated_from: number | null;
  key_locked: boolean;
}

export interface AppInfo {
  name: string;
  version: string;
  portable: boolean;
  data_dir: string;
  target: string;
  vault_exists: boolean;
  unlocked: boolean;
  lang: string;
}

export type Category = 'ad' | 'tracker' | 'fingerprint' | 'cookie' | 'malware';

export type ResourceType =
  | 'document'
  | 'subdocument'
  | 'script'
  | 'image'
  | 'stylesheet'
  | 'font'
  | 'media'
  | 'xhr'
  | 'websocket'
  | 'ping'
  | 'other';

export type Verdict = { action: 'allow' } | { action: 'block'; category: Category; rule: string };

export interface ShieldEvent {
  seq: number;
  ts_ms: number;
  kind: Category;
  target: string;
  source: string | null;
  rule: string;
}

export interface ShieldStats {
  enabled: boolean;
  rules: number;
  exceptions: number;
  list_version: string | null;
  blocked_total: number;
  ads: number;
  trackers: number;
  fingerprints: number;
  cookies: number;
  malware: number;
}

export interface FilterRefresh {
  serial: number;
  version: string | null;
  rules: number;
  exceptions: number;
  skipped: number;
}

export interface AppUpdate {
  version: string;
  current_version: string;
  notes: string | null;
  date: string | null;
  downloaded: boolean;
}

/** Error shape thrown by every command (see CmdError in main.rs). */
export interface CmdError {
  code: string;
  message: string;
}

export type DownloadState = 'active' | 'ready' | 'saved' | 'failed' | 'cancelled';

export interface DownloadItem {
  id: number;
  /** Tab that started it. */
  pane: string;
  file_name: string;
  host: string;
  received: number;
  /** 0 = unknown size */
  total: number;
  state: DownloadState;
}

/** Why a tab shows an error screen instead of its page. */
export interface TabError {
  code: 'dns' | 'connect' | 'timeout' | 'offline' | 'certificate' | 'engine' | 'blocked' | 'lookalike' | 'insecure';
  url: string;
  /** Imitation warning: the address as it reads, and the site it imitates. */
  shown?: string;
  imitates?: string | null;
}

export interface Tab {
  id: string;
  /** The tab whose link opened this one. */
  from?: string;
  /** The page is frozen by the engine; it wakes when shown. */
  suspended?: boolean;
  /** Account container or temporary profile (see `lib/containers`). */
  container?: ContainerId;
  url: string;
  title: string;
  isPrivate: boolean;
  pinned: boolean;
  /** Workspace label id (see lib/tags.ts). */
  tag: string | null;
  /** The page was discarded to free memory; it reloads when selected. */
  asleep: boolean;
  /** When the tab was last on screen (ms). */
  lastActive: number;
  error: TabError | null;
  /** Forced dark mode is on for this tab. */
  dark: boolean;
  /** The page is making sound right now. */
  playing: boolean;
  muted: boolean;
  /** Loudness the user chose, 0–100. */
  volume: number;
  /** When this tab's countdown ends (ms), if one is running. */
  alarmAt: number | null;
}

/** Game mode ("Gamer Pulse"): on by the switch, or because a full-screen game runs. */
export interface PulseStatus {
  active: boolean;
  manual: boolean;
  detected: boolean;
}

export interface ImportSource {
  id: 'chrome' | 'edge' | 'brave' | 'firefox';
  name: string;
  bookmarks: number;
  /** Pages the browser has open. */
  tabs: number;
}

/** A site pinned to the new-tab page, or a news feed. */
export interface PinnedSite {
  url: string;
  title: string;
}

export interface News {
  items: { feed: string; title: string; url: string; published: string }[];
  /** Names of the feeds that could not be read. */
  failed: string[];
}

/** What a product page says about itself. */
export interface Product {
  title: string;
  price: string;
  currency: string;
  rating: string;
  features: [string, string][];
}

/** One thing waiting for the phone. */
export interface PhoneOffer {
  url: string;
  name: string;
  size: number;
  qr: QrMatrix;
  expires_in: number;
}

/** A removable drive that can serve as a key. */
export interface UsbDrive {
  serial: number;
  letter: string;
  name: string;
}

/** A page another browser has open. */
export interface OpenTab {
  url: string;
  title: string;
}

export interface ImportResult {
  report: { added: number; duplicates: number; skipped: number };
  view: VaultView;
}

/** A saved login without its secrets. */
export interface DocumentMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
  added_ms: number;
}

export interface OpenedDocument {
  name: string;
  mime: string;
  /** Base64: the file, or one page of a PDF as a picture. */
  data: string;
  pages: number;
}

export interface HelloStatus {
  supported: boolean;
  enabled: boolean;
}

export interface Macro {
  name: string;
  urls: string[];
  split: boolean;
  /** `""` leaves the window, `"all"` spans every screen, else a screen number. */
  screen: string;
}

export interface SnapshotMeta {
  id: string;
  url: string;
  title: string;
  saved_ms: number;
  excerpt: string;
}

export interface Article {
  url: string;
  title: string;
  saved_ms: number;
  blocks: { tag: string; text: string }[];
}

export interface WatchTarget {
  url: string;
  title: string;
  selector: string;
  value: string;
}

export interface WatcherInput {
  url: string;
  label: string;
  selector: string;
  value: string;
  every_min: number;
  only_drop: boolean;
  webhook: string;
}

export interface Watcher extends WatcherInput {
  id: string;
  previous: string;
  checked_ms: number;
  changed_ms: number;
}

export interface WatchChange {
  label: string;
  url: string;
  before: string;
  after: string;
}

export interface CredentialMeta {
  id: string;
  title: string;
  url: string;
  origin: string;
  username: string;
  has_totp: boolean;
  has_notes: boolean;
  created_at: number;
  updated_at: number;
}

export interface CredentialInput {
  title: string;
  url: string;
  username: string;
  password: string;
  totp_secret: string | null;
  notes: string;
}

export interface Secrets {
  password: string;
  totp_secret: string | null;
  notes: string;
}

export type SecretField = 'username' | 'password' | 'totp';

export interface Copied {
  /** Seconds until the shell takes it off the clipboard. */
  clears_in: number;
  /** One-time codes: seconds the code stays valid. */
  valid_for: number | null;
}

export interface GeneratorOptions {
  length: number;
  lowercase: boolean;
  uppercase: boolean;
  digits: boolean;
  symbols: boolean;
  exclude_ambiguous: boolean;
}

/** A login read from the open page; the password stays in the shell. */
export interface CaptureOffer {
  origin: string;
  username: string;
  updates: CredentialMeta | null;
}

export interface SyncReport {
  bookmarks_added: number;
  bookmarks_updated: number;
  bookmarks_removed: number;
  passwords_added: number;
  passwords_updated: number;
  passwords_removed: number;
  folders_changed: boolean;
  exceptions_changed: boolean;
  settings_changed: boolean;
  theme_changed: boolean;
  /** Pages open on the other device that are not open here. */
  tabs: OpenTab[];
}

export interface SyncOffer {
  /** What other devices see while searching. */
  name: string;
  address: string;
  code: string;
  link: string;
  qr: QrMatrix;
  expires_in: number;
}

export interface SyncEvent {
  state: 'done' | 'expired' | 'failed';
  report: SyncReport | null;
}

export interface Synced {
  report: SyncReport;
  view: VaultView;
}

export interface ExportedPackage {
  path: string;
  code: string;
}

export interface ExtensionInfo {
  id: string;
  name: string;
  version: string;
  description: string;
  permissions: string[];
  hosts: string[];
  all_sites: boolean;
  popup: string | null;
  options: string | null;
  enabled: boolean;
  engine_id: string | null;
}

export interface InstalledExtensions {
  /** Whether this run loads extensions. */
  running: boolean;
  items: ExtensionInfo[];
}

export interface QrMatrix {
  size: number;
  /** One string of 0/1 per row. */
  rows: string[];
}

export interface HardwareProfile {
  id: string;
  cores: number;
  memory_gb: number;
  screen_w: number;
  screen_h: number;
  gpu_vendor: string;
  brand: string;
}

/** Selected box as fractions (0–1) of a captured page picture. */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The power tool whose window is open. */
export type ToolDialog =
  | { kind: 'import' }
  | { kind: 'phone' }
  | { kind: 'compare' }
  | { kind: 'qr'; text: string; selection: boolean }
  | { kind: 'ocr'; image: string; lens?: string }
  | { kind: 'share'; quote: string; title: string; url: string }
  | { kind: 'shot'; image: string; name: string }
  | { kind: 'rotate' }
  | { kind: 'email' }
  | { kind: 'redact' };

export interface PageSummary {
  title: string | null;
  sentences: string[];
  word_count: number;
}

/** Content-area box in CSS pixels relative to the window (what a native page webview is placed at). */
export interface PaneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One tab as the shell should see it. `rect: null` keeps the page alive but hidden. */
export interface PaneSpec {
  id: string;
  url: string;
  private: boolean;
  container?: string;
  rect: PaneRect | null;
}

/** Same names as `Shortcut` in src-tauri/src/shortcuts.rs. */
export type ShortcutAction =
  | `macro${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`
  | 'new_tab'
  | 'new_private_tab'
  | 'close_tab'
  | 'next_tab'
  | 'prev_tab'
  | 'focus_address'
  | 'reload'
  | 'bookmark'
  | 'bookmarks'
  | 'history'
  | 'downloads'
  | 'palette'
  | 'ghost'
  | 'force_dark'
  | 'read_area'
  | 'qr_code'
  | 'reopen_tab';

/** Messages from native page webviews (`kuzgun://pane`). */
export type PaneEvent =
  | { kind: 'location'; id: string; url: string }
  | { kind: 'title'; id: string; title: string }
  /** The shield refused a navigation; `current` is what the pane still shows ('' = nothing). */
  | { kind: 'blocked'; id: string; url: string; current: string }
  /** Right-button hold inside a page; x/y are relative to the pane. */
  | { kind: 'ring'; id: string; x: number; y: number }
  | { kind: 'ghost' }
  | { kind: 'focus'; id: string }
  | { kind: 'shortcut'; id: string; action: ShortcutAction }
  | { kind: 'open_tab'; id: string; url: string }
  | { kind: 'loaded'; id: string }
  | { kind: 'load_error'; id: string; url: string; code: TabError['code'] }
  | { kind: 'insecure'; id: string; url: string }
  | { kind: 'lookalike'; id: string; url: string; shown: string; imitates: string | null }
  | { kind: 'audio'; id: string; playing: boolean; muted: boolean }
  | { kind: 'refused'; id: string; file_name: string }
  | { kind: 'gesture'; id: string; gesture: 'back' | 'forward' | 'close' }
  /** The user wants to know where a link leads; x/y are relative to the pane. */
  | { kind: 'peek'; id: string; url: string; x: number; y: number }
  | { kind: 'word'; id: string; word: string; context: string; x: number; y: number }
  /** A copied payment address was swapped by other software and has been put back. */
  | { kind: 'swapped'; id: string; address: string }
  | { kind: 'menu'; id: string; action: 'hide' | 'basket'; value: string }
  | { kind: 'media'; id: string; url: string };

/** One video or sound element of a page. */
export interface MediaPlayer {
  i: number;
  video: boolean;
  paused: boolean;
  time: number;
  duration: number;
  src: string;
}

/** Something a page played that can be saved. */
export interface FoundMedia {
  url: string;
  name: string;
  playlist: boolean;
}
