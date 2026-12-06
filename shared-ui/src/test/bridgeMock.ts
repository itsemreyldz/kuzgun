import { vi } from 'vitest';
import type { ShieldStats, VaultView } from '../lib/types';

export const STATS: ShieldStats = {
  enabled: true,
  rules: 120,
  exceptions: 4,
  list_version: '2026.12.07',
  blocked_total: 0,
  ads: 0,
  trackers: 0,
  fingerprints: 0,
  cookies: 0,
  malware: 0,
};

export function makeVault(over: Partial<VaultView['data']> = {}): VaultView {
  return {
    data: {
      schema_version: 2,
      settings: {
        auto_update: true,
        shield_enabled: true,
        block_third_party_cookies: true,
        fingerprint_guard: true,
        ghost_decoy: 'news',
      },
      theme: { accent: '#00FFB4', ghost_accent: '#FF2A5F', glass_opacity: 0.72 },
      bookmarks: [],
      filter_serial: 1,
      ...over,
    },
    generation: 1,
    recovered: false,
    migrated_from: null,
    key_locked: true,
  };
}

const fn = <T extends (...a: never[]) => unknown>() => vi.fn<T>();

/** A fully mocked `bridge` module. Tests reconfigure the vi.fn()s they care about. */
export const bridgeModule = {
  isNativeShell: () => true,
  toCmdError: (e: unknown) =>
    e && typeof e === 'object' && 'code' in e && 'message' in e
      ? { code: String((e as { code: unknown }).code), message: String((e as { message: unknown }).message) }
      : { code: 'internal', message: typeof e === 'string' ? e : 'Bilinmeyen hata' },
  setNativeTitle: vi.fn(async () => {}),
  windowControls: {
    minimize: vi.fn(async () => {}),
    toggleMaximize: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    isMaximized: vi.fn(async () => false),
    onResized: vi.fn(async () => () => {}),
  },
  bridge: {
    paneHistory: fn(),
    appInfo: fn(),
    vaultCreate: fn(),
    vaultUnlock: fn(),
    vaultLock: fn(),
    vaultSnapshot: fn(),
    vaultChangePassword: fn(),
    updateSettings: fn(),
    updateTheme: fn(),
    setGhostDecoy: fn(),
    addBookmark: fn(),
    removeBookmark: fn(),
    shieldCheck: fn(),
    shieldStats: fn(),
    shieldEventsSince: fn(),
    shieldRecentEvents: fn(),
    shieldSetEnabled: fn(),
    pageSummary: fn(),
    ghostBurn: fn(),
    panesSync: fn(),
    onPaneEvent: fn(),
    refreshFilters: fn(),
    appUpdateCheck: fn(),
    appUpdateInstall: fn(),
    onUpdateReady: fn(),
    onFiltersUpdated: fn(),
  },
};

/** Reset every mock to a benign default (allow everything, empty telemetry). */
export function resetBridgeMock() {
  const b = bridgeModule.bridge as Record<string, ReturnType<typeof vi.fn>>;
  for (const f of Object.values(b)) f.mockReset();
  bridgeModule.setNativeTitle.mockReset();
  bridgeModule.setNativeTitle.mockResolvedValue(undefined);
  b.shieldCheck!.mockResolvedValue({ action: 'allow' });
  b.shieldStats!.mockResolvedValue(STATS);
  b.shieldEventsSince!.mockResolvedValue([]);
  b.ghostBurn!.mockResolvedValue(undefined);
  b.panesSync!.mockResolvedValue(undefined);
  b.onPaneEvent!.mockResolvedValue(() => {});
  b.vaultLock!.mockResolvedValue(undefined);
  b.onUpdateReady!.mockResolvedValue(() => {});
  b.onFiltersUpdated!.mockResolvedValue(() => {});
}
