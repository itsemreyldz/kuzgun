// What the vault holds and what the shell says about it.
import type { PinnedSite, Macro } from './runtime';

import type { ContainerId } from '../containers';
// Mirrors the serde types exposed by desktop-client/src-tauri (and core-vault).

export type DecoyKind = 'news' | 'weather';

export interface Settings {
  auto_update: boolean;
  update_download: boolean;
  update_metered: boolean;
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
  /** The quick launcher opens from anywhere with `launcherKeys(shortcuts)`. */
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
  zoom_memory: boolean;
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
  /** Their order; those not named follow in their own. */
  home_order: string[];
  /** Modules across the whole page. */
  home_wide: string[];
  /** What was built in the snow of a new tab; null unless the user asked to keep it. */
  snow_yard: SnowYard | null;
  /** Looks kept by name, from the Theme Studio. */
  saved_looks: SavedLook[];
  saved_layouts: SavedLayout[];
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
  /** What the command ring offers, clockwise from the top (`ActionId` in the interface). */
  ring: string[];
  /** The buttons at the end of the toolbar, in order. */
  toolbar: string[];
  /** Widest a tab gets, in px. */
  tab_width: number;
  /** Width of the tab rail, in px. */
  rail_width: number;
  /** Width of the side panels, in px. */
  panel_width: number;
  /** Alt and a click open a link as a preview above the page. */
  peek_alt_click: boolean;
  /** Links from other programs open in a small window of their own. */
  mini_links: boolean;
  /** Sites that always open in one work space or account container. */
  site_rules: SiteRule[];
  /** Offer the tab that already shows an address that is being opened. */
  duplicate_hint: boolean;
  /** Ask before the window closes with many tabs open. */
  ask_many_tabs: boolean;
  /** Get the central bank's daily rates for a currency typed in the address field. */
  daily_rates: boolean;
  /** Keep a playing video in a small window when its tab is left. */
  auto_pip: boolean;
  /** Offer to group the tabs that were opened from one another. */
  tab_islands: boolean;
  /** Sites whose tabs are never put to sleep. */
  never_sleep: string[];
  /** Put background tabs to sleep sooner while on battery. */
  battery_saver: boolean;
  /** Say when the page in front keeps the processor busy. */
  heavy_alert: boolean;
}

/** Where the pages of a site open (`SiteRule` in core-vault). */
export interface SiteRule {
  host: string;
  subdomains: boolean;
  /** Work space, or '' for whichever is open. */
  space: string;
  /** Account container, or '' for the work space's own profile. */
  container: string;
  /** The host is left out of a wider rule instead. */
  exempt: boolean;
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
  /** Its own looks and picture; none follows the general ones. */
  preset?: ThemePreset | null;
  light_preset?: ThemePreset | null;
  wallpaper?: string | null;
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
  /** The wheel over a playing video changes how loud it is. */
  volume_wheel?: boolean;
  video_quality: string;
  /** How large the user made the page, in percent; 0 is its own size. */
  zoom?: number;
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

/** Palettes of the dark side; the first four are the looks of 2.x. */
export type DarkPreset = 'onyx' | 'frost' | 'emerald' | 'oled' | 'graphite' | 'midnight' | 'ocean' | 'forest' | 'obsidian' | 'titanium' | 'adaptive';
/** Palettes of the light side; 'white' is the one of 2.0.1. */
export type LightPreset = 'white' | 'porcelain' | 'glacier' | 'lavender' | 'champagne' | 'rose_quartz' | 'adaptive';
export type ThemePreset = DarkPreset | LightPreset;

/** Light, dark, or as the system is. */
export type ThemeMode = 'light' | 'obsidian' | 'system';

export type Tone = 'site' | 'wallpaper' | 'space';

export interface Theme {
  preset: DarkPreset;
  light_preset: LightPreset;
  mode: ThemeMode;
  /** Use the accent each palette was drawn with instead of `accent`. */
  accent_auto: boolean;
  accent: string;
  ghost_accent: string;
  glass_opacity: number;
  /** Blur behind glass in px, 0-48. */
  glass_blur: number;
  /** The toolbar takes a faint tone from what `tone` names. */
  site_tint: boolean;
  tone: Tone;
  /** The nearest of the four words that an older KUZGUN knows; `lib/moves.ts` reads both. */
  motion: Motion;
  moves: Moves;
  density: Density;
  corners: Corners;
  /** Percent, 85-130. */
  text_size: number;
  wallpaper: WallpaperChoice;
  atmosphere: AtmosphereChoice;
}

export type AtmosphereId = 'snow' | 'rain' | 'autumn' | 'sakura' | 'fireflies' | 'aurora' | 'ocean' | 'cove' | 'fog' | 'stars' | 'daylight';

/** What moves behind the new tab page: percentages; `wind` from -100 (to the left) to 100. */
export interface AtmosphereChoice {
  /** '' = none, and then nothing of it is loaded. */
  id: AtmosphereId | '';
  density: number;
  speed: number;
  wind: number;
  /** It answers to the pointer. */
  touch: boolean;
  /** Snowballs, and the small discoveries of the other scenes. */
  play: boolean;
  /** Snow: how high it piles up, how fast it melts, how large its flakes are. */
  pile: number;
  melt: number;
  grain: number;
  /** How much of the computer it may take. 'auto' begins full and gets smaller where that is too much. */
  quality: 'auto' | 'low' | 'balanced' | 'high';
}

/** What was built in the snow and is to stay (`features/atmosphere/yard`). Places and sizes are thousandths of the page. */
export interface SnowYard {
  v: 1;
  statues: SnowStatue[];
}
export interface SnowStatue {
  x: number;
  y: number;
  /** From the lowest ball up, two or three. */
  balls: number[];
  extras: string[];
  scarf: string;
}

/** How things move, in percent of the balanced profile (`core-vault/src/migrator/moves.rs`). */
export interface Moves {
  /** Where `motion` has no word for it. */
  profile: '' | 'system' | 'fast' | 'custom';
  speed: number;
  distance: number;
  /** How much something that was dragged swings into its place. */
  spring: number;
  /** The light that follows the pointer over keys. */
  light: number;
  tabs: boolean;
  panels: boolean;
  /** A passing light on the row one came back to. */
  trace: boolean;
  /** How dark it gets behind a window. */
  veil: number;
}

/** An arrangement of the window under a name of the user's own. */
export interface SavedLayout {
  name: string;
  show_status_bar: boolean;
  compact_bar: boolean;
  bookmarks_bar: boolean;
  vertical_tabs: boolean;
  group_tabs: boolean;
  density: Density;
  toolbar: string[];
  tab_width: number;
  rail_width: number;
  panel_width: number;
}

export interface SavedLook {
  name: string;
  theme: Theme;
}

export type Motion = 'off' | 'minimal' | 'balanced' | 'expressive';
export type Density = 'compact' | 'balanced' | 'roomy';
export type Corners = 'crisp' | 'soft' | 'round';

/** The picture behind the new tab page: percentages, except `blur` (px). */
export interface WallpaperChoice {
  /** '' = none, 'own' = the user's picture, else a picture of the package. */
  id: string;
  x: number;
  y: number;
  scale: number;
  brightness: number;
  dim: number;
  saturation: number;
  blur: number;
  /** Measured on the user's own picture: OKLCH hue (null for a grey one) and lightness behind the logo. */
  hue: number | null;
  light: number;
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

/** What the quick bar's window asks the main one to do. */
export interface SpotlightOrder {
  url?: string;
  panel?: 'records';
  action?: string;
}

/** A saved session as a list shows it: time and number of tabs of each version, newest first. */
export interface CapsuleCard {
  id: string;
  /** Empty for one that was kept by itself. */
  name: string;
  automatic: boolean;
  versions: [savedMs: number, tabs: number][];
}

export interface CapsuleVersion {
  saved_ms: number;
  tabs: SessionTab[];
  /** Place of the tab in front. */
  active: number;
  split: { left: number; right: number } | null;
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
  /** Name of the group it is in. */
  group?: string;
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
  /** The user's own new-tab picture; its key stays in the shell. */
  own_wallpaper?: { id: string } | null;
  /** The vault came from 2.x and the note about what is new is still open. */
  whats_new?: boolean;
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
  /** A temporary session apart from the vault. */
  guest?: boolean;
}

/** How the vault is opened on this computer (`usage.rs`). */
export interface UsageStatus {
  mode: 'standard' | 'protected' | 'guest';
  /** Opening without a password is possible here. */
  offered: boolean;
  /** The vault can also be opened with a master password. */
  has_password: boolean;
  has_code: boolean;
}

/** What becomes of running downloads when the vault locks. */
export type AtLock = 'continue' | 'pause' | 'cancel';
