// Mirrors the serde types exposed by desktop-client/src-tauri (and core-vault).

export type DecoyKind = 'news' | 'weather';

export interface Settings {
  auto_update: boolean;
  shield_enabled: boolean;
  block_third_party_cookies: boolean;
  fingerprint_guard: boolean;
  ghost_decoy: DecoyKind;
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
}

export interface VaultData {
  schema_version: number;
  settings: Settings;
  theme: Theme;
  bookmarks: Bookmark[];
  filter_serial: number;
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

export interface Tab {
  id: string;
  url: string;
  title: string;
  isPrivate: boolean;
}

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

/** One tab as the shell should see it. `rect: null` keeps the page alive but hidden; an empty `url` means "no page". */
export interface PaneSpec {
  id: string;
  url: string;
  private: boolean;
  rect: PaneRect | null;
}

/** Messages from native page webviews (`kuzgun://pane`). */
export type PaneEvent =
  | { kind: 'location'; id: string; url: string }
  | { kind: 'title'; id: string; title: string }
  /** The shield refused a navigation; `current` is what the pane still shows ('' = nothing). */
  | { kind: 'blocked'; id: string; url: string; current: string }
  /** Right-button hold inside a page; x/y are relative to the pane. */
  | { kind: 'ring'; id: string; x: number; y: number }
  | { kind: 'ghost' };
