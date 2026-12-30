// What every slice of the store works with.
import { tx } from '../lib/lang';
import type { SpaceId } from '../lib/spaces';
import { bridge, toCmdError } from '../lib/bridge';
import { comboName, launcherKeys } from '../lib/shortcuts';
import { applyVaultTheme } from '../lib/theme';
import { savedSpace } from '../lib/spaces';
import { errorText } from '../i18n';
import { type SessionTab, type Tab, type VaultView } from '../lib/types';
import { type UIState } from './types';
import { newId, makeTab, pinnedFirst, enforceLiveLimit } from './model';
import { memo } from './memo';
import { type StoreApi } from 'zustand';

export type Set = StoreApi<UIState>['setState'];
export type Get = StoreApi<UIState>['getState'];
export type Context = ReturnType<typeof makeContext>;

export function makeContext(write: Set, get: Get) {
  // A tab can receive another address before its previous check comes back.
  const pendingNavigation = new Map<string, symbol>();
  const set = (update: Partial<UIState> | ((s: UIState) => Partial<UIState>)) =>
    write((s) => enforceLiveLimit(s, typeof update === 'function' ? update(s) : update));
  const patchTab = (id: string, f: (t: Tab) => Tab) => {
    const tabs = get().tabs;
    const index = tabs.findIndex((tab) => tab.id === id);
    if (index < 0) return;
    const current = tabs[index]!;
    const updated = f(current);
    if (updated === current) return;
    const next = tabs.slice();
    next[index] = updated;
    set({ tabs: next });
  };

  const fail = (e: unknown) => {
    const err = toCmdError(e);
    set({ toast: errorText(err.code, err.message) });
  };

  /** Run a vault command that returns the new view; `false` (and a toast) on failure. */
  const vaultOp = async (op: () => Promise<VaultView>, done?: string): Promise<boolean> => {
    const epoch = memo.vaultEpoch;
    try {
      const vault = await op();
      if (epoch !== memo.vaultEpoch) return false;
      set(done ? { vault, toast: done } : { vault });
      return true;
    } catch (e) {
      if (epoch === memo.vaultEpoch) fail(e);
      return false;
    }
  };

  /** Taken before waiting for the shell; tells afterwards whether the same open vault is still in front of the user.
   * What only updates the vault's view (`behind`) goes on behind the panic screen too. */
  const holding = (behind = false) => {
    const epoch = memo.vaultEpoch;
    return () => epoch === memo.vaultEpoch && get().phase === 'unlocked' && (behind || !get().ghost);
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
  const placeSaved = (all: SessionTab[]): { space: SpaceId; tab: Tab; saved: SessionTab }[] => {
    const made = all.map((saved) => ({ saved, t: { ...saved, space: undefined }, space: savedSpace(saved) })).map(({ saved, t, space }) => ({ saved, space, tab: withDefaults(makeTab({ ...t, id: newId(), asleep: true })) }));
    set((s) => {
      const parked = { ...s.parked };
      for (const { space, tab } of made) {
        if (space === s.space) continue;
        const there = parked[space] ?? { tabs: [], active: null };
        parked[space] = { ...there, tabs: pinnedFirst([...there.tabs, tab]) };
      }
      return { parked, tabs: pinnedFirst([...s.tabs, ...made.filter((m) => m.space === s.space).map((m) => m.tab)]) };
    });
    return made;
  };

  /** Fresh browser after unlocking: pinned tabs come back, the rest is offered. */
  const enterBrowser = (vault: VaultView) => {
    memo.vaultEpoch++;
    applyVaultTheme(vault.data);
    const session = vault.data.session;
    memo.savedSession = JSON.stringify(session);
    const offered = session.filter((t) => !t.pinned);
    set({ vault, phase: 'unlocked', busy: false, restore: offered.length ? offered : null, cutOff: null, tabs: [], activeTabId: null, space: 'daily', parked: {} });
    placeSaved(session.filter((t) => t.pinned));
    get().newTab();
    const epoch = memo.vaultEpoch;
    memo.front = null;
    void bridge.runBegin().catch(() => null).then((last) => {
      if (memo.vaultEpoch !== epoch || get().phase !== 'unlocked') return;
      const front = last?.front != null ? session[last.front] : undefined;
      const suspect = front ? offered.indexOf(front) : -1;
      // After a crash the tabs come back only by choice, whatever the setting says.
      if (last?.cut_off && get().restore) set({ cutOff: { times: last.cut_off, suspect: suspect < 0 ? null : suspect } });
      else if (vault.data.settings.restore_session) get().restoreSession();
    });
    void get().refreshUsage();
    void bridge.gameStatus().then((s) => get().applyPulse(s), () => {});
    // Keys another program took since last time would otherwise just do nothing.
    if (vault.data.settings.launcher) {
      void bridge.launcherStatus().then((s) => {
        if (!s.listening) get().showToast(tx('{0} başka bir programda kayıtlı; hızlı çubuk açılmaz. Ayarlar’dan başka bir tuş seçin.', comboName(launcherKeys(vault.data.settings.shortcuts))));
      }, () => {});
    }
    // A report written while the user was away is put in front of them.
    void bridge.researchList().then((desk) => {
      if (desk?.reports.some((r) => r.unread)) get().setPanel('agent');
    }, () => {});
  };

  const subscribe = () => {
    if (memo.listening) return;
    memo.listening = true;
    void bridge.onUpdateStatus((updater) => set({ updater }));
    // What was said before anyone listened.
    void bridge.updateStatus().then((updater) => set({ updater }), () => {});
    void bridge.onPaneEvent((e) => get().applyPaneEvent(e));
    void bridge.onShieldChanged(() => void get().pollShield());
    void bridge.onDownloadsChanged(() => void get().refreshDownloads());
    void bridge.onFiltersUpdated(() => void get().pollShield());
    void bridge.onWatch((c) => get().showToast(`${c.label}: ${c.before} → ${c.after}`));
    void bridge.onGameChanged((s) => get().applyPulse(s));
    void bridge.onResearch((name) => get().showToast(tx('Yeni araştırma raporu: {0}', name)));
    void bridge.onNetwork((open) => set({ openWifi: open }));
    void bridge.onTray((action) => get().fromTray(action));
    void bridge.onClosing((downloads) => get().askClosing(downloads));
    void bridge.onOpened(() => void get().openHanded());
    // The launcher window hands over what was chosen there.
    void bridge.onSpotlight(({ url, panel, action }) => {
      if (get().phase !== 'unlocked' || get().ghost) return;
      if (action) return void import('../features/actions/run').then((m) => m.orderAction(action));
      if (url) get().newTab({ url });
      else if (panel) get().setPanel(panel);
    });
    void bridge.onSmall((news) => get().fromSmall(news));
    void bridge.onGrants((news) => get().hearGrants(news));
    void bridge.onPasskey((news) => get().fromPasskey(news));
    void bridge.onPressure((short) => {
      set({ strained: short });
      if (short) void get().easeMemory();
    });
    void bridge.onDrawing(() => set({ toast: tx('Yardımcı araç açıldı. Tam uyum için KUZGUN’u yeniden başlatın (Ayarlar › Performans).') }));
    void bridge.networkOpen().then((open) => set({ openWifi: open === true }), () => {});
    // The key was pulled out: lock, whatever is on screen.
    void bridge.onUsbKey((present) => {
      if (!present && get().phase === 'unlocked') void get().lock();
    });
    void bridge.onOpenUrl((url) => {
      if (get().phase === 'unlocked' && !get().ghost) get().newTab({ url });
    });
  };

  return { set, get, pendingNavigation, patchTab, fail, vaultOp, holding, withDefaults, forgetModes, settle, placeSaved, enterBrowser, subscribe };
}
