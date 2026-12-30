// Passwords, sync, extensions, pages and their events.
import type { VaultView } from './vault';
import type { TabError, OpenTab } from './runtime';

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
  | { kind: 'duplicates' }
  | { kind: 'qr'; text: string; selection: boolean }
  | { kind: 'clean'; url: string }
  | { kind: 'translate'; tab: string; text: string }
  | { kind: 'ocr'; image: string; lens?: string }
  | { kind: 'share'; quote: string; title: string; url: string }
  | { kind: 'shot'; image: string; name: string; region?: boolean }
  | { kind: 'rotate' }
  | { kind: 'email' }
  | { kind: 'redact' };

export interface PageSummary {
  title: string | null;
  sentences: string[];
  /** Sentences carrying figures and dates. */
  figures?: string[];
  /** Sentences that warn, set a condition or a deadline. */
  critical?: string[];
  word_count: number;
  kind?: 'article' | 'video';
  channel?: string | null;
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
  tunnel?: string;
  /** Work space of an ordinary tab; site rules apply only where it is named. */
  space?: string;
  rect: PaneRect | null;
  /** The latest `kept` mark heard for this tab. */
  kept?: number;
  /** `url` is where the shell said the page went, not where the user wants it. */
  heard?: boolean;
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
  | 'reading'
  | 'read_area'
  | 'qr_code'
  | 'reopen_tab'
  | 'bookmarks_bar'
  | 'calm'
  /** Keyboard mode: the next tab at once, without the switcher. */
  | 'tab_left'
  | 'tab_right';

/** Messages from native page webviews (`kuzgun://pane`). */
export type PaneEvent =
  /** An element of the page went full screen, or left it. */
  | { kind: 'fullscreen'; id: string; on: boolean }
  /** The process that draws this page ended (`frozen: false`) or stopped answering (`frozen: true`). */
  | { kind: 'crashed'; id: string; frozen: boolean; gone?: boolean; form?: boolean }
  | { kind: 'zoom'; id: string; percent: number; chosen?: boolean }
  | { kind: 'location'; id: string; url: string }
  | { kind: 'title'; id: string; title: string }
  /** The shield refused a navigation; `current` is what the pane still shows ('' = nothing). */
  | { kind: 'blocked'; id: string; url: string; current: string }
  /** Right-button hold inside a page; x/y are relative to the pane. */
  | { kind: 'ring'; id: string; x: number; y: number }
  | { kind: 'ghost' }
  | { kind: 'focus'; id: string }
  | { kind: 'shortcut'; id: string; action: ShortcutAction }
  /** `behind`: asked for with the middle button or Ctrl, so the page in front stays there. */
  /** `window`: the page opened a window of its own; the tab with this id becomes it, and the two stay tied. */
  | { kind: 'open_tab'; id: string; url: string; behind?: boolean; window?: string }
  | { kind: 'loaded'; id: string }
  /** The colour the page names for browser chrome (#RRGGBB), or null. */
  | { kind: 'tint'; id: string; color: string | null }
  | { kind: 'resend'; id: string }
  | { kind: 'load_error'; id: string; url: string; code: TabError['code']; form?: boolean }
  | { kind: 'insecure'; id: string; url: string }
  | { kind: 'focus_held'; id: string; url: string }
  /** A site rule wants this address in another place; `current` is what the pane still shows ('' = nothing). */
  | { kind: 'elsewhere'; id: string; url: string; current: string }
  | { kind: 'lookalike'; id: string; url: string; shown: string; imitates: string | null }
  | { kind: 'audio'; id: string; playing: boolean; muted: boolean }
  | { kind: 'refused'; id: string; file_name: string }
  | { kind: 'local_link'; id: string }
  | { kind: 'kept'; id: string; url: string; mark: number }
  /** The page shows a video that can go into the small player. */
  | { kind: 'film'; id: string; url: string }
  /** The way back was pressed in the small player: the video's tab comes forward. */
  | { kind: 'player_home'; id: string }
  | { kind: 'gesture'; id: string; gesture: 'back' | 'forward' | 'close' }
  /** The user wants to know where a link leads; x/y are relative to the pane. */
  | { kind: 'peek'; id: string; url: string; x: number; y: number }
  | { kind: 'word'; id: string; word: string; context: string; x: number; y: number }
  /** A copied payment address was swapped by other software; `held`: it has been put back. */
  | { kind: 'swapped'; id: string; address: string; held: boolean }
  | { kind: 'menu'; id: string; action: 'hide' | 'basket' | 'glance' | 'clean' | 'translate'; value: string }
  /** The page asked for something it has no permission for, and was refused. */
  | { kind: 'asked'; id: string; url: string; what: import('./sites').Want }
  /** Escape was pressed in the preview's page. */
  | { kind: 'escape'; id: string }
  | { kind: 'media'; id: string; url: string };

/** One video or sound element of a page. */
export interface MediaPlayer {
  i: number;
  video: boolean;
  /** Its number for the small player. */
  film: number;
  paused: boolean;
  time: number;
  duration: number;
  /** It is in the small player now. */
  out: boolean;
  /** Protected against copying. */
  locked?: boolean;
  src: string;
}

/** Something a page played that can be saved. */
export interface FoundMedia {
  url: string;
  name: string;
  playlist: boolean;
}

/** One of several videos of a page, to choose from. */
export interface Film {
  film: number;
  paused: boolean;
  time: number;
  duration: number;
}

/** What became of the small player (`player` in core-vault/src/page_scripts/tools.js). */
/** Who vouches for a site; the times are seconds since 1970. */
export interface Certificate {
  name: string;
  issuer: string;
  from: number;
  to: number;
  protocol: string;
  /** The address the engine showed when it answered. */
  page: string;
}

export interface PlayerAnswer {
  state: 'ready' | 'none' | 'on' | 'off' | 'many' | 'refused' | 'embedded' | 'waiting' | 'gone';
  /** Of the page that answered, when it was only asked. */
  url?: string;
  films?: Film[];
}
