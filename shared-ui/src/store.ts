import { create } from 'zustand';
import { bridge, isNativeShell, setNativeTitle, toCmdError } from './lib/bridge';
import { applyTheme } from './lib/theme';
import { panes } from './lib/panes';
import { OPEN_RING_EVENT } from './lib/radial';
import { normalizeInput, titleFor } from './lib/url';
import { DECOY_TITLES, errorText } from './i18n';
import type {
  AppInfo,
  AppUpdate,
  CmdError,
  PageSummary,
  Settings,
  ShieldEvent,
  ShieldStats,
  Tab,
  PaneEvent,
  Theme,
  VaultView,
} from './lib/types';

export type Phase = 'booting' | 'native_required' | 'onboarding' | 'locked' | 'unlocked';
export type SplitOrientation = 'row' | 'col';

export interface SplitState {
  enabled: boolean;
  secondaryId: string | null;
  /** share of the primary pane, 0.2 … 0.8 */
  ratio: number;
  orientation: SplitOrientation;
}

export interface SummaryState {
  status: 'idle' | 'loading' | 'done' | 'error';
  url: string;
  result: PageSummary | null;
  error: string | null;
}

const MAX_EVENTS = 200;
let tabCounter = 0;
const newId = () => `t${Date.now().toString(36)}${(tabCounter++).toString(36)}`;

export interface UIState {
  phase: Phase;
  info: AppInfo | null;
  vault: VaultView | null;
  error: CmdError | null;
  busy: boolean;
  toast: string | null;

  ghost: boolean;
  xray: boolean;
  themeOpen: boolean;

  tabs: Tab[];
  activeTabId: string | null;
  split: SplitState;

  stats: ShieldStats | null;
  events: ShieldEvent[];
  lastSeq: number;
  update: AppUpdate | null;
  summary: SummaryState;

  boot: () => Promise<void>;
  createVault: (password: string, settings: Settings) => Promise<boolean>;
  unlock: (password: string) => Promise<boolean>;
  lock: () => Promise<void>;

  newTab: (opts?: { isPrivate?: boolean; url?: string }) => string;
  closeTab: (id: string) => void;
  selectTab: (id: string) => void;
  navigate: (id: string, input: string) => Promise<void>;
  /** Something happened inside a native page webview (location, title, blocked navigation, …). */
  applyPaneEvent: (ev: PaneEvent) => void;

  toggleXray: () => void;
  setXray: (on: boolean) => void;
  setGhost: (on: boolean) => Promise<void>;
  toggleGhost: () => Promise<void>;
  setThemeOpen: (open: boolean) => void;
  saveTheme: (theme: Theme) => Promise<boolean>;
  saveSettings: (settings: Settings) => Promise<boolean>;
  setSplit: (patch: Partial<SplitState>) => void;
  pollShield: () => Promise<void>;
  summarize: () => Promise<void>;
  closeSummary: () => void;
  addBookmark: (title: string, url: string) => Promise<void>;
  removeBookmark: (id: string) => Promise<void>;
  checkUpdates: () => Promise<void>;
  installUpdate: () => Promise<void>;
  showToast: (msg: string | null) => void;
  clearError: () => void;
}

const emptySummary: SummaryState = { status: 'idle', url: '', result: null, error: null };

const initial = {
  phase: 'booting' as Phase,
  info: null,
  vault: null,
  error: null,
  busy: false,
  toast: null,
  ghost: false,
  xray: false,
  themeOpen: false,
  tabs: [] as Tab[],
  activeTabId: null,
  split: { enabled: false, secondaryId: null, ratio: 0.5, orientation: 'row' as SplitOrientation },
  stats: null,
  events: [] as ShieldEvent[],
  lastSeq: 0,
  update: null,
  summary: emptySummary,
};

export const useUI = create<UIState>((set, get) => ({
  ...initial,

  async boot() {
    if (!isNativeShell()) {
      set({ phase: 'native_required' });
      return;
    }
    try {
      const [info, snap] = await Promise.all([bridge.appInfo(), bridge.vaultSnapshot()]);
      if (snap) applyTheme(snap.data.theme);
      set({
        info,
        vault: snap,
        phase: snap ? 'unlocked' : info.vault_exists ? 'locked' : 'onboarding',
      });
      if (snap && get().tabs.length === 0) get().newTab();
      void bridge.onUpdateReady((u) => set({ update: u }));
      void bridge.onPaneEvent((e) => get().applyPaneEvent(e));
    } catch (e) {
      set({ error: toCmdError(e), phase: 'locked' });
    }
  },

  async createVault(password, settings) {
    set({ busy: true, error: null });
    try {
      await bridge.vaultCreate(password);
      const view = await bridge.updateSettings(settings);
      applyTheme(view.data.theme);
      set({ vault: view, phase: 'unlocked', busy: false });
      get().newTab();
      return true;
    } catch (e) {
      set({ error: toCmdError(e), busy: false });
      return false;
    }
  },

  async unlock(password) {
    set({ busy: true, error: null });
    try {
      const view = await bridge.vaultUnlock(password);
      applyTheme(view.data.theme);
      set({ vault: view, phase: 'unlocked', busy: false });
      if (get().tabs.length === 0) get().newTab();
      return true;
    } catch (e) {
      set({ error: toCmdError(e), busy: false });
      return false;
    }
  },

  async lock() {
    await bridge.vaultLock();
    set({ vault: null, phase: 'locked', tabs: [], activeTabId: null, events: [], lastSeq: 0, xray: false, summary: emptySummary });
  },

  newTab(opts = {}) {
    const id = newId();
    const url = opts.url ?? '';
    const tab: Tab = { id, url, title: url ? titleFor(url) : 'Yeni Sekme', isPrivate: !!opts.isPrivate };
    set((s) => ({ tabs: [...s.tabs, tab], activeTabId: id }));
    return id;
  },

  closeTab(id) {
    set((s) => {
      const tabs = s.tabs.filter((t) => t.id !== id);
      const active = s.activeTabId === id ? (tabs[tabs.length - 1]?.id ?? null) : s.activeTabId;
      const secondaryGone = s.split.secondaryId === id;
      return {
        tabs,
        activeTabId: active,
        split: secondaryGone ? { ...s.split, enabled: false, secondaryId: null } : s.split,
      };
    });
    if (get().tabs.length === 0) get().newTab();
  },

  selectTab(id) {
    if (get().tabs.some((t) => t.id === id)) set({ activeTabId: id });
  },

  async navigate(id, input) {
    const url = normalizeInput(input);
    if (!url) {
      set({ toast: 'Geçerli bir adres veya arama terimi girin.' });
      return;
    }
    try {
      const verdict = await bridge.shieldCheck(url, null, 'document');
      if (verdict.action === 'block') {
        set({ toast: `Kalkan engelledi (${verdict.category}): ${titleFor(url)}` });
        return;
      }
    } catch (e) {
      set({ toast: toCmdError(e).message });
      return;
    }
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, url, title: titleFor(url) } : t)) }));
  },

  applyPaneEvent(ev) {
    const patch = (id: string, f: (t: Tab) => Tab) =>
      set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? f(t) : t)) }));
    switch (ev.kind) {
      case 'location':
        // The page moved on its own (link, redirect, script): follow it without re-navigating.
        patch(ev.id, (t) => (t.url === ev.url ? t : { ...t, url: ev.url, title: titleFor(ev.url) }));
        break;
      case 'title': {
        const title = ev.title.trim();
        if (title) patch(ev.id, (t) => (t.title === title ? t : { ...t, title }));
        break;
      }
      case 'blocked':
        set({ toast: `Kalkan engelledi: ${titleFor(ev.url)}` });
        patch(ev.id, (t) => ({ ...t, url: ev.current, title: ev.current ? titleFor(ev.current) : 'Yeni Sekme' }));
        break;
      case 'ring': {
        // Page coordinates → window coordinates, then open the ring there.
        const r = panes.rectOf(ev.id);
        window.dispatchEvent(new CustomEvent(OPEN_RING_EVENT, { detail: { x: (r?.x ?? 0) + ev.x, y: (r?.y ?? 0) + ev.y } }));
        break;
      }
      case 'ghost':
        void get().toggleGhost();
        break;
    }
  },

  toggleXray: () => set((s) => ({ xray: !s.xray })),
  setXray: (on) => set({ xray: on }),

  async setGhost(on) {
    if (get().ghost === on) return;
    // Flip the UI first so the morph starts within the same frame…
    set({ ghost: on });
    if (on) {
      const title = DECOY_TITLES[get().vault?.data.settings.ghost_decoy ?? 'news'];
      void setNativeTitle(title);
      set((s) => {
        const tabs = s.tabs.filter((t) => !t.isPrivate);
        return {
          tabs,
          activeTabId: tabs.some((t) => t.id === s.activeTabId) ? s.activeTabId : (tabs[0]?.id ?? null),
          xray: false,
          events: [],
          lastSeq: 0,
          stats: null,
          themeOpen: false,
          summary: emptySummary,
          split: { ...s.split, enabled: false, secondaryId: null },
        };
      });
      // …then burn the native side (telemetry, cookies, caches).
      try {
        await bridge.ghostBurn(false);
      } catch (e) {
        set({ toast: toCmdError(e).message });
      }
      if (get().tabs.length === 0) get().newTab();
    } else {
      void setNativeTitle('KUZGUN');
    }
  },

  toggleGhost: () => get().setGhost(!get().ghost),

  setThemeOpen: (open) => set({ themeOpen: open }),

  async saveTheme(theme) {
    try {
      const view = await bridge.updateTheme(theme);
      applyTheme(view.data.theme);
      set({ vault: view, error: null });
      return true;
    } catch (e) {
      set({ error: toCmdError(e) });
      return false;
    }
  },

  async saveSettings(settings) {
    try {
      const view = await bridge.updateSettings(settings);
      set({ vault: view, error: null });
      return true;
    } catch (e) {
      set({ error: toCmdError(e) });
      return false;
    }
  },

  setSplit(patch) {
    set((s) => {
      const next = { ...s.split, ...patch };
      next.ratio = Math.min(0.8, Math.max(0.2, next.ratio));
      if (next.enabled) {
        const others = s.tabs.filter((t) => t.id !== s.activeTabId);
        if (!next.secondaryId || !others.some((t) => t.id === next.secondaryId)) {
          next.secondaryId = others[0]?.id ?? null;
        }
        if (!next.secondaryId) next.enabled = false; // nothing to show in the second pane
      }
      return { split: next };
    });
  },

  async pollShield() {
    if (get().ghost) return;
    try {
      const [stats, fresh] = await Promise.all([bridge.shieldStats(), bridge.shieldEventsSince(get().lastSeq)]);
      set((s) => ({
        stats,
        events: fresh.length ? [...s.events, ...fresh].slice(-MAX_EVENTS) : s.events,
        lastSeq: fresh.length ? Math.max(s.lastSeq, ...fresh.map((e) => e.seq)) : s.lastSeq,
      }));
    } catch {
      /* polling is best-effort */
    }
  },

  async summarize() {
    const tab = get().tabs.find((t) => t.id === get().activeTabId);
    if (!tab || !tab.url) {
      set({ summary: { status: 'error', url: '', result: null, error: 'Özetlenecek bir sayfa açık değil.' } });
      return;
    }
    set({ summary: { status: 'loading', url: tab.url, result: null, error: null } });
    try {
      const result = await bridge.pageSummary(tab.url);
      set({ summary: { status: 'done', url: tab.url, result, error: null } });
    } catch (e) {
      const err = toCmdError(e);
      set({ summary: { status: 'error', url: tab.url, result: null, error: errorText(err.code, err.message) } });
    }
  },

  closeSummary: () => set({ summary: emptySummary }),

  async addBookmark(title, url) {
    try {
      set({ vault: await bridge.addBookmark(title, url), toast: 'Yer imi eklendi.' });
    } catch (e) {
      set({ toast: toCmdError(e).message });
    }
  },

  async removeBookmark(id) {
    try {
      set({ vault: await bridge.removeBookmark(id) });
    } catch (e) {
      set({ toast: toCmdError(e).message });
    }
  },

  async checkUpdates() {
    try {
      const [filters, app] = await Promise.all([bridge.refreshFilters(), bridge.appUpdateCheck()]);
      set({
        update: app,
        toast: app
          ? `Yeni sürüm: ${app.version}`
          : filters
            ? `Filtre listesi güncellendi (${filters.rules} kural).`
            : 'KUZGUN güncel.',
      });
    } catch (e) {
      set({ toast: toCmdError(e).message });
    }
  },

  async installUpdate() {
    try {
      await bridge.appUpdateInstall();
    } catch (e) {
      set({ toast: toCmdError(e).message });
    }
  },

  showToast: (msg) => set({ toast: msg }),
  clearError: () => set({ error: null }),
}));

export function resetUIForTests() {
  useUI.setState({ ...initial, summary: emptySummary });
}
