// Settings, the Shield, bookmarks, history and downloads.
import { loadLanguage, tx } from '../../lib/lang';
import { bridge, setNativeTitle, toCmdError } from '../../lib/bridge';
import { applyVaultTheme } from '../../lib/theme';
import { thumbs } from '../../lib/thumbs';
import { panes } from '../../lib/panes';
import { siteOf } from '../../lib/site';
import { hostOf } from '../../lib/url';
import { DECOY_TITLES, errorText } from '../../i18n';
import { type Settings } from '../../lib/types';
import { MAX_EVENTS, type UIState } from '../types';
import { newTabTitle, emptySummary, noSplit, closedOverlays, activeTab, isLive } from '../model';
import { warmthNow, cancelTimers } from '../effects';
import { type Context } from '../context';
import { memo } from '../memo';

export function librarySlice(ctx: Context) {
  const { set, get, fail, vaultOp } = ctx;
  return {
    async setGhost(on) {
      if (get().ghost === on) return;
      if (on) {
        cancelTimers();
        memo.closed = [];
        set({ basket: [] });
      }
      // Flip the UI first so the morph starts within the same frame…
      if (on) thumbs.clear();
      set(on ? { ghost: on, dockOpen: null, dockLive: [], canvasPages: [], sweeping: null, switcher: null } : { ghost: on });
      if (on) {
        const title = DECOY_TITLES[get().vault?.data.settings.ghost_decoy ?? 'news'];
        void setNativeTitle(title);
        set((s) => {
          const tabs = s.tabs.filter((t) => !t.isPrivate);
          return {
            ...closedOverlays,
            tabs,
            activeTabId: tabs.some((t) => t.id === s.activeTabId) ? s.activeTabId : (tabs[0]?.id ?? null),
            events: [],
            lastSeq: 0,
            stats: null,
            downloads: [],
            summary: emptySummary,
            split: noSplit,
          };
        });
        // …then burn the native side (telemetry, cookies, caches, downloads).
        try {
          await bridge.ghostBurn(false);
        } catch (e) {
          fail(e);
        }
        if (get().tabs.length === 0) get().newTab();
      } else {
        void setNativeTitle('KUZGUN');
      }
    },

    toggleGhost: () => get().setGhost(!get().ghost),

    async setLanguage(lang) {
      await loadLanguage(lang);
      // Empty tabs carry a translated title.
      set((s) => ({ lang, tabs: s.tabs.map((t) => (t.url ? t : { ...t, title: t.view ? tx('Ayarlar') : newTabTitle() })) }));
      await bridge.langSet(lang).catch(fail);
    },

    setOverviewOpen: (open) => set(open ? { ...closedOverlays, overviewOpen: true } : { overviewOpen: false }),
    setThemeOpen: (open) => set(open ? { ...closedOverlays, themeOpen: true } : { themeOpen: false }),
    adoptVault: (vault) => {
      if (get().phase !== 'unlocked') return;
      applyVaultTheme(vault.data);
      set({ vault });
    },
    setPanel: (panel) => {
      set(panel ? { ...closedOverlays, panel } : { panel: null, editingBookmark: null });
    },
    setPalette: (open) => set(open ? { ...closedOverlays, paletteOpen: true } : { paletteOpen: false }),
    setShieldOpen: (open) => {
      set(open ? { ...closedOverlays, shieldOpen: true } : { shieldOpen: false });
      if (open) void get().pollShield();
    },
    setClearOpen: (open) => set(open ? { ...closedOverlays, clearOpen: true } : { clearOpen: false }),

    async saveTheme(theme) {
      try {
        const view = await bridge.updateTheme(theme);
        applyVaultTheme(view.data);
        set({ vault: view, error: null });
        return true;
      } catch (e) {
        set({ error: toCmdError(e) });
        fail(e);
        return false;
      }
    },

    async saveSettings(settings) {
      const before = get().vault?.data.settings;
      const warmth = before?.warm_filter;
      const turn = ++memo.settingsTurn;
      const show = (next: Settings) => set((s) => (s.vault ? { vault: { ...s.vault, data: { ...s.vault.data, settings: next } } } : {}));
      // Shown at once: callers build the next change on what is on screen, so it cannot undo this one.
      show(settings);
      const ok = await vaultOp(async () => {
        const view = await bridge.updateSettings(settings);
        // An older answer must not put back what a newer change has replaced.
        const newer = turn !== memo.settingsTurn ? get().vault?.data.settings : undefined;
        return newer ? { ...view, data: { ...view.data, settings: newer } } : view;
      });
      if (!ok && before && turn === memo.settingsTurn) show(before);
      if (ok) void get().pollShield();
      if (ok && settings.warm_filter !== warmth) {
        // The light changes at once, also on pages that are already open.
        for (const t of get().tabs) {
          if (t.url && !t.asleep && !t.error) void bridge.paneTool(t.id, 'warm', [warmthNow(get())]).catch(() => {});
        }
      }
      return ok;
    },

    async pollShield() {
      if (get().ghost || get().phase !== 'unlocked') return;
      try {
        const [stats, fresh] = await Promise.all([bridge.shieldStats(), bridge.shieldEventsSince(get().lastSeq)]);
        set((s) => {
          const unseen = fresh.filter((e) => e.seq > s.lastSeq);
          return {
            stats,
            events: unseen.length ? [...s.events, ...unseen].slice(-MAX_EVENTS) : s.events,
            lastSeq: unseen.length ? Math.max(s.lastSeq, ...unseen.map((e) => e.seq)) : s.lastSeq,
          };
        });
      } catch {
        /* telemetry is best-effort */
      }
    },

    async setHostBlocked(url, host, on) {
      await vaultOp(() => bridge.wallBlock(url, host, on), on ? tx('{0} bu sitede engellendi.', host) : tx('{0} için engel kaldırıldı.', host));
    },

    async setSiteShred(url, on) {
      const host = hostOf(url);
      await vaultOp(() => bridge.siteShredSet(url, on), on ? tx('{0}: sekme kapanınca verileri silinecek.', host) : tx('{0}: verileri artık saklanacak.', host));
    },

    async setSiteShield(url, enabled) {
      const site = siteOf(url);
      if (!site) return;
      if (await vaultOp(() => bridge.shieldSetSite(url, enabled), enabled ? tx('{0}: kalkan açıldı.', site) : tx('{0}: kalkan kapatıldı.', site))) {
        // Page scripts are fixed when a page is created, so reopen this site's pages.
        const ids = get().tabs.filter((t) => isLive(t) && siteOf(t.url) === site).map((t) => t.id);
        if (ids.length === 0) return;
        try {
          await bridge.panesReset(ids);
          panes.invalidate();
        } catch (e) {
          fail(e);
        }
      }
    },

    async summarize() {
      const tab = activeTab(get());
      // A side panel: the page stays visible beside its summary.
      set({ ...closedOverlays, panel: 'summary' });
      if (!tab || !tab.url) {
        set({ summary: { status: 'error', url: '', result: null, error: tx('Özetlenecek bir sayfa açık değil.') } });
        return;
      }
      set({ summary: { status: 'loading', url: tab.url, result: null, error: null } });
      try {
        const result = await bridge.pageSummary(tab.url, isLive(tab) && !tab.suspended ? tab.id : undefined);
        set({ summary: { status: 'done', url: tab.url, result, error: null } });
      } catch (e) {
        const err = toCmdError(e);
        set({ summary: { status: 'error', url: tab.url, result: null, error: errorText(err.code, err.message) } });
      }
    },

    closeSummary: () => set((s) => ({ summary: emptySummary, panel: s.panel === 'summary' ? null : s.panel })),

    toggleBookmarksBar() {
      const settings = get().vault?.data.settings;
      if (!settings) return;
      const own = settings.workspaces[get().space];
      void get().saveSettings(
        own && own.bookmarks_bar !== null
          ? { ...settings, workspaces: { ...settings.workspaces, [get().space]: { ...own, bookmarks_bar: !own.bookmarks_bar } } }
          : { ...settings, bookmarks_bar: !settings.bookmarks_bar },
      );
    },

    async bookmarkCurrent() {
      const tab = activeTab(get());
      if (!tab?.url) {
        set({ toast: tx('Yer imi eklenecek bir sayfa yok.') });
        return;
      }
      const existing = get().vault?.data.bookmarks.find((b) => b.url === tab.url);
      if (existing) {
        // Already saved: show it for editing rather than silently removing it.
        get().setPanel('bookmarks');
        set({ editingBookmark: existing.id });
        return;
      }
      await get().addBookmark(tab.title, tab.url);
    },

    addBookmark: (title, url, folder = '') => vaultOp(() => bridge.addBookmark(title, url, folder), tx('Yer imi kaydedildi.')),
    updateBookmark: (id, title, url, folder) => vaultOp(() => bridge.updateBookmark(id, title, url, folder)),
    async removeBookmark(id) {
      await vaultOp(() => bridge.removeBookmark(id), tx('Yer imi silindi.'));
    },
    createFolder: (name) => vaultOp(() => bridge.createFolder(name)),
    renameFolder: (from, to) => vaultOp(() => bridge.renameFolder(from, to)),
    async removeFolder(name) {
      await vaultOp(() => bridge.removeFolder(name));
    },
    setEditingBookmark: (id) => set({ editingBookmark: id }),

    async removeHistory(url) {
      await vaultOp(() => bridge.historyRemove(url));
    },
    async clearHistory() {
      await vaultOp(() => bridge.historyClear(), tx('Gezinme geçmişi temizlendi.'));
    },

    async refreshDownloads() {
      if (get().ghost || get().phase !== 'unlocked') return;
      try {
        set({ downloads: await bridge.downloadsList() });
      } catch {
        /* the list refreshes on the next change */
      }
    },

    async downloadAction(id, action) {
      try {
        if (action === 'save') set({ toast: tx('Kaydedildi: {0}', await bridge.downloadSave(id)) });
        else if (action === 'cancel') await bridge.downloadCancel(id);
        else if (action === 'remove') await bridge.downloadRemove(id);
        else if (action === 'resume') await bridge.downloadResume(id);
        else await bridge.downloadReveal(id);
      } catch (e) {
        fail(e);
      }
      await get().refreshDownloads();
    },
  } satisfies Partial<UIState>;
}
