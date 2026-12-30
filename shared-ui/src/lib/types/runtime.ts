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

/** A release that was installed here, kept from its signed manifest. */
export interface InstalledRelease {
  version: string;
  date: string;
  notes: string;
  at_ms: number;
}

/** Where an update stands (`updates/center.rs`). What is not known is null. */
export interface UpdateStatus {
  stage: 'idle' | 'checking' | 'current' | 'found' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'offline' | 'failed';
  reason: 'signature' | 'integrity' | 'disk' | 'network' | 'installer' | 'manifest' | null;
  version: string | null;
  date: string | null;
  notes: string | null;
  size: number | null;
  received: number;
  metered: boolean;
  checked_ms: number;
  installed: InstalledRelease | null;
  news: boolean;
}

/** Error shape thrown by every command (see CmdError in main.rs). */
export interface CmdError {
  code: string;
  message: string;
}

export type DownloadState = 'active' | 'paused' | 'interrupted' | 'ready' | 'saved' | 'failed' | 'cancelled';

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
  /** Of a failed one, when it is known. */
  why?: 'full' | 'disk' | 'changed' | 'cut' | 'server' | null;
  /** Connections of a download KUZGUN fetches itself; 0 for the engine's. */
  parts?: number;
  /** Whether the server lets it go on where it stopped; absent while not known. */
  resumable?: boolean | null;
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
export type Opened = { kind: 'page' | 'link'; url: string } | { kind: 'package'; path: string };

/** Why a tab shows an error screen instead of its page. */
export interface TabError {
  code: 'dns' | 'connect' | 'timeout' | 'offline' | 'certificate' | 'engine' | 'blocked' | 'lookalike' | 'insecure' | 'focus' | 'tunnel' | 'crashed' | 'frozen' | 'resend';
  url: string;
  /** The tab's own engine ended: its webview is given up, and trying again makes another one. */
  gone?: true;
  /** A form led here: loading it again sends the form again, so only the user may. */
  form?: true;
  /** How often this page has ended in a short while, counted from the second time. */
  times?: number;
  /** Imitation warning: the address as it reads, and the site it imitates. */
  shown?: string;
  imitates?: string | null;
}

/** One page a tab came through, as its engine keeps it (`trail.rs`). */
export interface TrailStep {
  entry: number;
  title: string;
  url: string;
  /** Steps from the page in front: below zero is back. */
  away: number;
}

export interface Tab {
  id: string;
  /** The tab whose link opened this one. */
  from?: string;
  /** A window its page opened, most often a sign-in: closed, it goes back to that page. */
  popup?: boolean;
  /** The window this page opened and may still hear from: it is not put to sleep meanwhile. */
  opened?: string;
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
  /** Name of the group the user (or an accepted suggestion) put it in. */
  group?: string;
  /** The page was discarded to free memory; it reloads when selected. */
  asleep: boolean;
  /** When the tab was last on screen (ms). */
  lastActive: number;
  error: TabError | null;
  /** When the page of this site ended by itself lately (ms). */
  falls?: { site: string; at: number[] };
  /** Forced dark mode is on for this tab. */
  dark: boolean;
  /** Its video plays in a small window of its own while the tab is away. */
  floating?: boolean;
  /** It held text the user had not sent when it was frozen. */
  draft?: boolean;
  /** The page is making sound right now. */
  playing: boolean;
  muted: boolean;
  /** Muted by “mute the others”, which gives back the sound of just these. */
  hushed?: true;
  /** Loudness the user chose, 0–100. */
  volume: number;
  /** When this tab's countdown ends (ms), if one is running. */
  alarmAt: number | null;
  /** Mark of its last address that became a download (see the `kept` pane event). */
  kept?: number;
  /** The page's own colour for browser chrome (#RRGGBB), once it has said one. */
  tint?: string | null;
  /** How large the page is drawn, in percent, once that was changed. */
  zoom?: number;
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
}

/** How the run before this one ended. */
export interface LastRun {
  /** Runs in a row that were cut off; 0 after an ordinary end. */
  cut_off: number;
  /** Place in the saved session of the tab that was in front. */
  front: number | null;
}

/** One entry of what was read, and what importing it would do. */
export interface ImportRow {
  title: string;
  url: string;
  folder: string;
  fate: 'new' | 'have' | 'twice' | 'unusable';
  /** Title of the bookmark that has this address already. */
  existing: string | null;
}

export interface ImportPreview {
  turn: number;
  rows: ImportRow[];
  /** Pages the browser has open. */
  tabs: number;
  /** How many more bookmarks fit. */
  room: number;
}

/** A site pinned to the new-tab page, or a news feed. */
export interface PinnedSite {
  url: string;
  title: string;
  /** The only work space that shows this pin; none = every one. */
  space?: string;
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

/** A page kept in the offline bag; `bytes`: the room it takes. */
export interface SnapshotMeta {
  id: string;
  url: string;
  title: string;
  saved_ms: number;
  excerpt: string;
  bytes: number;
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

/** How this computer draws pages (drawing.rs). */
export type DrawingChoice = 'auto' | 'optimized' | 'compatible';
export interface Drawing {
  choice: DrawingChoice;
  /** What this run uses, and what the next start would. */
  optimized: boolean;
  next: boolean;
  /** A screen reader or a similar tool is running. */
  assisted: boolean;
  /** Windows knows a pen on this computer. */
  pen: boolean;
}
