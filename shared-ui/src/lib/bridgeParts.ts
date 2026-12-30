// The commands about one site and about the small window; `bridge` holds them with the others.
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { call } from './ipc';
import type { Certificate, PlayerAnswer, Theme } from './types';
import type { GrantNews, SiteKept, Want } from './types/sites';

export interface SmallView {
  url: string;
  title: string;
  failed: boolean;
}

export type SmallAct = 'keep' | 'close' | 'reload' | 'drag' | 'minimize';

export const siteCalls = {
  siteGrant: (tab: string, origin: string, what: Want, minutes: number | null) => call<void>('site_grant', { tab, origin, what, minutes }),
  siteGrantEnd: (id: number) => call<void>('site_grant_end', { id }),
  shieldPause: (url: string, minutes: number) => call<number | null>('shield_pause', { url, minutes }),
  siteKept: (tab: string) => call<SiteKept>('site_kept', { tab }),
  siteWipe: (tab: string) => call<string[]>('site_wipe', { tab }),
  onGrants: (cb: (news: GrantNews) => void): Promise<UnlistenFn> => listen('kuzgun://grants', (e) => cb(e.payload as GrantNews)),
};

export const everydayCalls = {
  paneFind: (id: string) => call<void>('pane_find', { id }),
  panePrint: (id: string) => call<void>('pane_print', { id }),
  paneZoom: (id: string, step: 'in' | 'out' | 'reset') => call<number>('pane_zoom', { id, step }),
  /** The small player of a page: only look, press (out or back), or one video by its number. */
  panePlayer: (id: string, film: number | null, look = false) => call<PlayerAnswer>('pane_player', { id, film, look }),
  /** Who vouches for the page's site; null when the page has no certificate. */
  paneCertificate: (id: string) => call<Certificate | null>('pane_certificate', { id }),
  /** Whether the small player stays above other windows. */
  /** The whole page; `cut` when it is taller than one picture may be. */
  paneShotPage: (id: string) => call<{ image: string; cut: boolean }>('pane_shot_page', { id }),
  /** No tab was opened for the window a page asked for: that page need not wait. */
  windowUnwanted: (window: string) => call<void>('window_unwanted', { window }),
  otherBrowsers: () => call<string[]>('other_browsers'),
  openElsewhere: (url: string, browser: string) => call<void>('open_elsewhere', { url, browser }),
  playerPlace: () => call<{ on_top: boolean }>('player_place'),
  playerSize: (percent: number) => call<boolean>('player_size', { percent }),
  playerOnTop: (on: boolean) => call<void>('player_on_top', { on }),
  closeHolds: (on: boolean) => call<void>('close_holds', { on }),
  closeStay: () => call<void>('close_stay'),
  closeAnyway: () => call<void>('close_anyway'),
  /** The window was about to close; how many downloads that would delete. */
  onClosing: (cb: (downloads: number) => void): Promise<UnlistenFn> => listen<number>('kuzgun://closing', (e) => cb(e.payload)),
};

export const smallCalls = {
  smallWindowOpen: (page: string, view: SmallView) => call<void>('small_window_open', { page, view }),
  smallWindowShow: (page: string, view: SmallView) => call<void>('small_window_show', { page, view }),
  smallWindowClose: () => call<void>('small_window_close'),
  /** Hand the living page to the main window; `stay` when another page takes its place there. */
  smallWindowHome: (page: string, stay: boolean) => call<void>('small_window_home', { page, stay }),
  mainWindowForward: () => call<void>('main_window_forward'),
  onSmall: (cb: (news: { action: 'keep' | 'close' | 'reload'; page: string }) => void): Promise<UnlistenFn> =>
    listen('kuzgun://small', (e) => cb(e.payload as { action: 'keep' | 'close' | 'reload'; page: string })),
  // The only two the small window itself may call.
  smallContext: () => call<{ view: SmallView | null; lang: string; theme: Theme | null }>('small_context'),
  smallAct: (action: SmallAct) => call<void>('small_act', { action }),
};
