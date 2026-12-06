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
  FilterRefresh,
  PageSummary,
  ResourceType,
  Settings,
  ShieldEvent,
  ShieldStats,
  PaneEvent,
  PaneSpec,
  Theme,
  VaultView,
  Verdict,
} from './types';

/** True when running inside the KUZGUN desktop shell. */
export function isNativeShell(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Normalise whatever invoke() rejected with into a `CmdError`. */
export function toCmdError(e: unknown): CmdError {
  if (e && typeof e === 'object' && 'code' in e && 'message' in e) {
    const { code, message } = e as CmdError;
    return { code: String(code), message: String(message) };
  }
  return { code: 'internal', message: typeof e === 'string' ? e : 'Bilinmeyen hata' };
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

  vaultCreate: (password: string) => call<VaultView>('vault_create', { password }),
  vaultUnlock: (password: string) => call<VaultView>('vault_unlock', { password }),
  vaultLock: () => call<void>('vault_lock'),
  vaultSnapshot: () => call<VaultView | null>('vault_snapshot'),
  vaultChangePassword: (newPassword: string) => call<VaultView>('vault_change_password', { newPassword }),
  updateSettings: (settings: Settings) => call<VaultView>('vault_update_settings', { settings }),
  updateTheme: (theme: Theme) => call<VaultView>('vault_update_theme', { theme }),
  setGhostDecoy: (decoy: DecoyKind) => call<VaultView>('vault_set_ghost_decoy', { decoy }),
  addBookmark: (title: string, url: string) => call<VaultView>('vault_add_bookmark', { title, url }),
  removeBookmark: (id: string) => call<VaultView>('vault_remove_bookmark', { id }),

  shieldCheck: (url: string, sourceUrl: string | null, resourceType: ResourceType = 'document') =>
    call<Verdict>('shield_check', { url, sourceUrl, resourceType }),
  shieldStats: () => call<ShieldStats>('shield_stats'),
  shieldEventsSince: (after: number) => call<ShieldEvent[]>('shield_events_since', { after }),
  shieldRecentEvents: (limit: number) => call<ShieldEvent[]>('shield_recent_events', { limit }),
  shieldSetEnabled: (enabled: boolean) => call<void>('shield_set_enabled', { enabled }),

  pageSummary: (url: string) => call<PageSummary>('page_summary', { url }),

  ghostBurn: (lockVault: boolean) => call<void>('ghost_burn', { lockVault }),

  /** Make the native page webviews match `panes` (create / move / show / hide / navigate / close). Idempotent. */
  panesSync: (panes: PaneSpec[]) => call<void>('panes_sync', { panes }),
  onPaneEvent: (cb: (e: PaneEvent) => void): Promise<UnlistenFn> => listen<PaneEvent>('kuzgun://pane', (e) => cb(e.payload)),
  /** Back / forward / reload inside one page webview. */
  paneHistory: (id: string, action: 'back' | 'forward' | 'reload') => call<void>('pane_history', { id, action }),

  refreshFilters: () => call<FilterRefresh | null>('updater_refresh_filters'),
  appUpdateCheck: () => call<AppUpdate | null>('app_update_check'),
  appUpdateInstall: () => call<void>('app_update_install'),

  onUpdateReady: (cb: (u: AppUpdate) => void): Promise<UnlistenFn> =>
    listen<AppUpdate>('kuzgun://update-ready', (e) => cb(e.payload)),
  onFiltersUpdated: (cb: (f: FilterRefresh) => void): Promise<UnlistenFn> =>
    listen<FilterRefresh>('kuzgun://filters-updated', (e) => cb(e.payload)),
};

export type Bridge = typeof bridge;

/**
 * Controls for the frameless window (the cockpit draws its own — / □ / ×).
 * Every call is a no-op in a plain browser; failures are cosmetic and swallowed.
 */
export const windowControls = {
  async minimize(): Promise<void> {
    if (!isNativeShell()) return;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().minimize();
    } catch {
      /* nothing to do */
    }
  },
  async toggleMaximize(): Promise<void> {
    if (!isNativeShell()) return;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().toggleMaximize();
    } catch {
      /* nothing to do */
    }
  },
  async close(): Promise<void> {
    if (!isNativeShell()) return;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().close();
    } catch {
      /* nothing to do */
    }
  },
  async isMaximized(): Promise<boolean> {
    if (!isNativeShell()) return false;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      return await getCurrentWindow().isMaximized();
    } catch {
      return false;
    }
  },
  /** Calls `cb` after every resize (maximize / restore included). Returns the unsubscribe function. */
  async onResized(cb: () => void): Promise<UnlistenFn> {
    if (!isNativeShell()) return () => {};
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      return await getCurrentWindow().onResized(cb);
    } catch {
      return () => {};
    }
  },
};

/** Window title for the native shell (no-op in a plain browser). */
export async function setNativeTitle(title: string): Promise<void> {
  document.title = title;
  if (!isNativeShell()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setTitle(title);
  } catch {
    /* title is cosmetic */
  }
}
