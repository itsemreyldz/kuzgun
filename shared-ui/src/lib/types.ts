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
}

export interface Theme {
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
}

export interface HistoryEntry {
  url: string;
  title: string;
  last_visit_ms: number;
  visits: number;
}

export interface SessionTab {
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
  code: 'dns' | 'connect' | 'timeout' | 'offline' | 'certificate' | 'engine' | 'blocked';
  url: string;
}

export interface Tab {
  id: string;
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
}

/** Game mode ("Gamer Pulse"): on by the switch, or because a full-screen game runs. */
export interface PulseStatus {
  active: boolean;
  manual: boolean;
  detected: boolean;
}

export interface ImportSource {
  id: 'chrome' | 'edge' | 'brave';
  name: string;
  bookmarks: number;
}

export interface ImportResult {
  report: { added: number; duplicates: number; skipped: number };
  view: VaultView;
}

/** A saved login without its secrets. */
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
}

export interface SyncOffer {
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
  | { kind: 'qr'; text: string; selection: boolean }
  | { kind: 'ocr'; image: string }
  | { kind: 'rotate' }
  | { kind: 'email' };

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
  rect: PaneRect | null;
}

/** Same names as `Shortcut` in src-tauri/src/shortcuts.rs. */
export type ShortcutAction =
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
  | 'qr_code';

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
  | { kind: 'load_error'; id: string; url: string; code: TabError['code'] };
