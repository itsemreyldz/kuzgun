// What the vault holds and what the shell says about it.
import type { PinnedSite, Macro } from './runtime';

import type { ContainerId } from '../containers';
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
  /** Alt+Space opens the quick launcher. */
  launcher: boolean;
  beta_channel: boolean;
  keyboard_mode: boolean;
  single_keys: Record<string, string>;
  shortcuts: Record<string, string>;
  high_contrast: boolean;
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
  /** Reopen the last session's tabs by itself instead of offering them. */
  restore_session: boolean;
  /** New-tab page modules the user has put away. */
  home_hidden: string[];
  /** KiB per second; 0 means no limit. */
  download_limit_kbps: number;
  /** Offer to open an address found on the clipboard. */
  clipboard_links: boolean;
  recall: boolean;
  /** "HH:MM" when the evening look begins; empty = off. */
  sunset_at: string;
  /** Recognise a copied parcel number on the start page. */
  parcel_card: boolean;
  /** One thin row for the address bar instead of two. */
  compact_bar: boolean;
  /** The bookmarks bar under the address bar. */
  bookmarks_bar: boolean;
  /** When the vault locks by itself. */
  auto_lock: AutoLock;
  /** Seconds until a copied secret leaves the clipboard; 0 = it stays. */
  clipboard_clear_secs: ClipboardClear;
  /** What a workspace changes, by workspace id. */
  workspaces: Record<string, WorkspacePrefs>;
}

/** "session" opens without the password, also after a restart. */
export type AutoLock = 'session' | '5m' | '15m' | '30m' | '1h' | 'on_close';
export type ClipboardClear = 0 | 30 | 300 | 3600 | 7200;

/** Unset fields follow the global setting. */
export interface WorkspacePrefs {
  bookmarks_bar: boolean | null;
  accent: string | null;
  /** Its tabs keep their cookies apart from every other workspace. */
  isolated: boolean;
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
  /** Hide feeds and recommendations on sites with a ready rule. */
  focus: boolean;
  dark: boolean;
  /** The user's own style sheet and script for the site. */
  css: string;
  js: string;
}

/** Settings that belong to this computer and are never synced. */
export interface LocalConfig {
  ai_endpoint: string;
  ai_model: string;
  ai_embed_model: string;
  speech_endpoint: string;
  speech_model: string;
  /** Set only by picking the program in a file window. */
  ffmpeg: string;
}

export type ThemePreset = 'onyx' | 'frost' | 'emerald' | 'oled';

/** Pure White, Obsidian, or as the system is. */
export type ThemeMode = 'light' | 'obsidian' | 'system';

export interface Theme {
  preset: ThemePreset;
  mode: ThemeMode;
  accent: string;
  ghost_accent: string;
  glass_opacity: number;
  /** Blur behind glass in px, 0-48. */
  glass_blur: number;
  /** Tint the toolbar with a page's theme-color. */
  site_tint: boolean;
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
  tunnel?: string;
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
  /** Only which built-in add-ons are on; their data stays behind commands. */
  addons?: { on: string[]; strip?: boolean; space_tunnels?: Record<string, string>; look?: { id: string; colors: { accent: string; background: string; surface: string; raised: string } } | null };
  dock: DockApp[];
  pins?: PinnedSite[];
  feeds?: PinnedSite[];
  /** Sites whose data goes when their last tab closes. */
  shred_sites?: string[];
  /** Request hosts refused on a site. */
  blocked_hosts?: { site: string; host: string }[];
  alias_address?: string;
}

/** A host the page of a tab has called. */
export interface WallRow {
  host: string;
  count: number;
  stopped: number;
  /** Blocked by the user on this site. */
  blocked: boolean;
}

export interface PasskeyMeta {
  credential_id: string;
  rp_id: string;
  user_name: string;
  created_ms: number;
  used_ms: number;
}

/** What became of a passkey the user was waiting for. */
export interface PasskeyNews {
  state: 'added' | 'used' | 'expired' | 'left';
  site: string;
}

export interface RecallHit {
  url: string;
  title: string;
  snippet: string;
  seen_ms: number;
}

/** One line of a saved copy beside the page as it is now. */
export interface DiffLine {
  change: 'same' | 'added' | 'removed';
  text: string;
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
  /** Set when the vault had to be rebuilt from a snapshot taken at this moment. */
  restored_from: number | null;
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
