// What every slice of the store works with.
import { tx } from '../lib/lang';
import { bridge, toCmdError } from '../lib/bridge';
import { applyVaultTheme } from '../lib/theme';
import { savedSpace } from '../lib/spaces';
import { errorText } from '../i18n';
import { type SessionTab, type Tab, type VaultView } from '../lib/types';
import { type UIState } from './types';
import { newId, makeTab, pinnedFirst } from './model';
import { memo } from './memo';
import { type StoreApi } from 'zustand';

export type Set = StoreApi<UIState>['setState'];
export type Get = StoreApi<UIState>['getState'];
export type Context = ReturnType<typeof makeContext>;

export function makeContext(set: Set, get: Get) {
  const patchTab = (id: string, f: (t: Tab) => Tab) =>
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? f(t) : t)) }));

  const fail = (e: unknown) => {
    const err = toCmdError(e);
    set({ toast: errorText(err.code, err.message) });
  };

  /** Run a vault command that returns the new view; `false` (and a toast) on failure. */
  const vaultOp = async (op: () => Promise<VaultView>, done?: string): Promise<boolean> => {
    try {
      const vault = await op();
      set(done ? { vault, toast: done } : { vault });
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };

  /** A tab starts in the dark when every page does. */
  const withDefaults = (t: Tab): Tab => (get().vault?.data.settings.auto_dark ? { ...t, dark: true } : t);
  const forgetModes = (id: string) => {
    if (get().pageModes[id]) set((s) => ({ pageModes: Object.fromEntries(Object.entries(s.pageModes).filter(([k]) => k !== id)) }));
  };
  /** What a freshly loaded page gets back: half-written text and new-paragraph marks. */
  const settle = (id: string) => {
    const tab = get().tabs.find((t) => t.id === id);
    const settings = get().vault?.data.settings;
    if (!tab?.url || tab.isPrivate || !settings) return;
    if (settings.form_recovery) {
      void bridge.paneFormRestore(id, tab.url).then((n) => n > 0 && set({ toast: tx('Yarım kalan yazınız geri getirildi.') }), () => {});
    }
    if (settings.change_highlight && settings.save_history) {
      void bridge.pageChanges(id, tab.url).then(
        (n) => n > 0 && set({ toast: tx('Son ziyaretinizden beri eklenen {0} bölüm işaretlendi.', n) }),
        () => {},
      );
    }
  };

  /** Put saved tabs back into their work spaces, asleep until looked at. */
  const placeSaved = (saved: SessionTab[]): Tab[] => {
    const made = saved.map(({ space, ...t }) => ({ space: savedSpace({ ...t, space }), tab: withDefaults(makeTab({ ...t, id: newId(), asleep: true })) }));
    set((s) => {
      const parked = { ...s.parked };
      for (const { space, tab } of made) {
        if (space === s.space) continue;
        const there = parked[space] ?? { tabs: [], active: null };
        parked[space] = { ...there, tabs: pinnedFirst([...there.tabs, tab]) };
      }
      return { parked, tabs: pinnedFirst([...s.tabs, ...made.filter((m) => m.space === s.space).map((m) => m.tab)]) };
    });
    return made.filter((m) => m.space === get().space).map((m) => m.tab);
  };

  /** Fresh browser after unlocking: pinned tabs come back, the rest is offered. */
  const enterBrowser = (vault: VaultView) => {
    applyVaultTheme(vault.data);
    const session = vault.data.session;
    memo.savedSession = JSON.stringify(session);
    const offered = session.filter((t) => !t.pinned);
    set({ vault, phase: 'unlocked', busy: false, restore: offered.length ? offered : null, tabs: [], activeTabId: null, space: 'daily', parked: {} });
    placeSaved(session.filter((t) => t.pinned));
    get().newTab();
    if (vault.data.settings.restore_session) get().restoreSession();
    void bridge.gameStatus().then((s) => get().applyPulse(s), () => {});
    // A report written while the user was away is put in front of them.
    void bridge.researchList().then((desk) => {
      if (desk?.reports.some((r) => r.unread)) get().setPanel('agent');
    }, () => {});
  };

  const subscribe = () => {
    if (memo.listening) return;
    memo.listening = true;
    void bridge.onUpdateReady((u) => set({ update: u, updateProgress: null }));
    void bridge.onUpdateProgress((received, total) => set({ updateProgress: total !== null && received >= total ? null : { received, total } }));
    void bridge.onPaneEvent((e) => get().applyPaneEvent(e));
    void bridge.onShieldChanged(() => void get().pollShield());
    void bridge.onDownloadsChanged(() => void get().refreshDownloads());
    void bridge.onFiltersUpdated(() => void get().pollShield());
    void bridge.onWatch((c) => get().showToast(`${c.label}: ${c.before} → ${c.after}`));
    void bridge.onGameChanged((s) => get().applyPulse(s));
    void bridge.onResearch((name) => get().showToast(tx('Yeni araştırma raporu: {0}', name)));
    void bridge.onNetwork((open) => set({ openWifi: open }));
    void bridge.onTray((action) => get().fromTray(action));
    void bridge.onOpened(() => void get().openHanded());
    // The launcher window hands over what was chosen there.
    void bridge.onSpotlight(({ url, panel }) => {
      if (get().phase !== 'unlocked') return;
      if (url) get().newTab({ url });
      else if (panel) get().setPanel(panel);
    });
    void bridge.onPasskey((news) => get().fromPasskey(news));
    void bridge.onPressure(() => void get().easeMemory());
    void bridge.networkOpen().then((open) => set({ openWifi: open === true }), () => {});
    // The key was pulled out: lock, whatever is on screen.
    void bridge.onUsbKey((present) => {
      if (!present && get().phase === 'unlocked') void get().lock();
    });
    void bridge.onOpenUrl((url) => {
      if (get().phase === 'unlocked' && !get().ghost) get().newTab({ url });
    });
  };

  return { set, get, patchTab, fail, vaultOp, withDefaults, forgetModes, settle, placeSaved, enterBrowser, subscribe };
}
