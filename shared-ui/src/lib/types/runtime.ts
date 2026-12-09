// The Shield, downloads, tabs and the things tools read or make.
import type { ContainerId } from '../containers';
import type { VaultView } from './vault';
import type { QrMatrix } from './features';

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

export type DownloadState = 'active' | 'interrupted' | 'ready' | 'saved' | 'failed' | 'cancelled';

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
  /** Connections of a download KUZGUN fetches itself; 0 for the engine's. */
  parts?: number;
}

/** A picture, sound or video the open page points at. */
export interface PageFile {
  kind: 'image' | 'audio' | 'video';
  url: string;
  name: string;
  host: string;
  /** 0 = not known */
  width: number;
  height: number;
}

/** A file the operating system handed to KUZGUN. */
export type Opened = { kind: 'page'; url: string } | { kind: 'package'; path: string };

/** Why a tab shows an error screen instead of its page. */
export interface TabError {
  code: 'dns' | 'connect' | 'timeout' | 'offline' | 'certificate' | 'engine' | 'blocked' | 'lookalike' | 'insecure' | 'focus' | 'tunnel' | 'crashed' | 'frozen';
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
  /** Tunnel of this tab alone; its work space may set one too. */
  tunnel?: string;
  /** One of KUZGUN's own pages (`kuzgun://…`) instead of a site; `url` stays empty. */
  view?: 'settings' | 'canvas' | 'studio' | 'health' | 'history' | 'downloads';
  /** The reading view stands where the page was. */
  reading?: boolean;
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
  /** Mark of its last address that became a download (see the `kept` pane event). */
  kept?: number;
  /** The page's own colour for browser chrome (#RRGGBB), once it has said one. */
  tint?: string | null;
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

/** Split recovery keys: how many parts were made and how many are needed. */
export interface SharesStatus {
  needed: number;
  total: number;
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
