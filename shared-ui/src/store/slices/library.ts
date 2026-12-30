// Settings, the Shield, bookmarks, history and downloads.
import { loadLanguage, tx } from '../../lib/lang';
import { bridge, setNativeTitle, toCmdError } from '../../lib/bridge';
import { applyVaultTheme } from '../../lib/theme';
import { forgetOwnPicture } from '../../lib/ownPicture';
import { seen } from '../../lib/downloadKinds';
import { thumbs } from '../../lib/thumbs';
import { panes } from '../../lib/panes';
import { siteOf } from '../../lib/site';
import { hostOf } from '../../lib/url';
import { DECOY_TITLES, errorText } from '../../i18n';
import type { DownloadItem, Settings, Theme } from '../../lib/types';
import { MAX_EVENTS, type UIState } from '../types';
import { newTabTitle, emptySummary, noSplit, closedOverlays, activeTab, isLive } from '../model';
import { warmthNow, cancelTimers } from '../effects';
import { type Context } from '../context';
import { memo } from '../memo';

/** The end of a long name says what kind of file it is, so the middle goes. */
const shortName = (name: string) => (name.length <= 40 ? name : `${name.slice(0, 24)}…${name.slice(-14)}`);

const BURST_MS = 5000;

export function librarySlice(ctx: Context) {
  const { set, get, fail, vaultOp } = ctx;
  let downloadRequest = 0;
  const told = new Set<number>();
  /** Files that arrived one shortly after the other are told of together. */
  let burst: { ids: number[]; at: number } = { ids: [], at: 0 };
  /** A file that has arrived is only temporary until it is kept: said once, with the way to keep it. */
  const sayFinished = (downloads: DownloadItem[]) => {
    const now = downloads.filter((d) => d.state === 'ready' && !told.has(d.id)).map((d) => d.id);
    if (!now.length) return;
    now.forEach((id) => told.add(id));
    burst = { ids: Date.now() - burst.at < BURST_MS ? [...burst.ids, ...now] : now, at: Date.now() };
    const fresh = downloads.filter((d) => d.state === 'ready' && burst.ids.includes(d.id));
    const [first] = fresh;
    if (!first || activeTab(get())?.view === 'downloads') return;
    if (fresh.length === 1) get().showToast(tx('{0} indi. Kaydetmezseniz kapanışta silinir.', shortName(first.file_name)), { label: tx('Kaydet'), run: () => void get().downloadAction(first.id, 'save') });
    else get().showToast(tx('{0} dosya indi. Kaydetmezseniz kapanışta silinir.', fresh.length), { label: tx('Göster'), run: () => get().openDownloads() });
  };
  return {
    async setGhost(on) {
      if (get().ghost === on) return;
      if (on) {
        // A video in its own window would stay above the decoy.
        for (const t of get().tabs) if (isLive(t) && !t.suspended && t.url) void bridge.paneFloat(t.id, 'end').catch(() => {});
        ctx.pendingNavigation.clear();
        cancelTimers();
        memo.closed = [];
        set({ basket: [] });
      }
      // Flip the UI first so the morph starts within the same frame…
      if (on) {
        thumbs.clear();
        forgetOwnPicture();
      }
      set(on ? { ghost: on, dockOpen: null, dockLive: [], canvasPages: [], sweeping: null, switcher: null } : { ghost: on });
      if (on) {
        const title = DECOY_TITLES[get().vault?.data.settings.ghost_decoy ?? 'news'];
        void setNativeTitle(title);
        set((s) => {
          // The pages fall silent now, and what the engine says meanwhile is not listened to.
          const tabs = s.tabs.filter((t) => !t.isPrivate).map((t) => (t.playing ? { ...t, playing: false } : t));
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
        void setNativeTitle('KUZGUN Lykia');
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

    keepPicture: (data) =>
      vaultOp(async () => {
        const view = await (data === null ? bridge.wallpaperRemove() : bridge.wallpaperSet(data));
        applyVaultTheme(view.data);
        return view;
      }),
    saveTheme(theme) {
      const wear = (next: Theme) => {
        const { vault } = get();
        if (!vault) return;
        const data = { ...vault.data, theme: next };
        applyVaultTheme(data);
        set({ vault: { ...vault, data } });
      };
      let kept = get().vault?.data.theme;
      wear(theme);
      memo.themeNext = theme;
      // Dragging a slider asks many times a second: while one is written, only the newest waits.
      memo.themeWriting ??= (async () => {
        const epoch = memo.vaultEpoch;
        try {
          while (memo.themeNext) {
            const next = memo.themeNext;
            memo.themeNext = null;
            const view = await bridge.updateTheme(next);
            if (epoch !== memo.vaultEpoch) return false;
            kept = view.data.theme;
            // What was asked for meanwhile is on screen already and must stay there.
            const data = { ...view.data, theme: memo.themeNext ?? view.data.theme };
            applyVaultTheme(data);
            set({ vault: { ...view, data }, error: null });
          }
          return true;
        } catch (e) {
          if (epoch === memo.vaultEpoch && kept) wear(kept);
          set({ error: toCmdError(e) });
          fail(e);
          return false;
        } finally {
          memo.themeNext = null;
          memo.themeWriting = null;
        }
      })();
      return memo.themeWriting;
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
      const asked = { status: 'loading' as const, url: tab.url, result: null, error: null };
      set({ summary: asked });
      // Another page may have been asked about since, or the vault locked: then nobody waits for this answer.
      const waiting = () => get().summary === asked;
      try {
        const result = await bridge.pageSummary(tab.url, isLive(tab) && !tab.suspended ? tab.id : undefined);
        if (waiting()) set({ summary: { status: 'done', url: tab.url, result, error: null } });
      } catch (e) {
        const err = toCmdError(e);
        if (waiting()) set({ summary: { status: 'error', url: tab.url, result: null, error: errorText(err.code, err.message) } });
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

    async addBookmark(title, url, folder = '') {
      if (!(await vaultOp(() => bridge.addBookmark(title, url, folder)))) return false;
      const saved = get().vault?.data.bookmarks.find((b) => b.url === url);
      get().showToast(saved?.folder ? tx('Yer imi “{0}” klasörüne kaydedildi.', saved.folder) : tx('Yer imi kaydedildi.'), saved && { label: tx('Geri al'), run: () => void vaultOp(() => bridge.removeBookmark(saved.id)) });
      return true;
    },
    updateBookmark: (id, title, url, folder) => vaultOp(() => bridge.updateBookmark(id, title, url, folder)),
    async removeBookmark(id) {
      const gone = get().vault?.data.bookmarks.find((b) => b.id === id);
      if (!(await vaultOp(() => bridge.removeBookmark(id))) || !gone) return;
      get().showToast(tx('Yer imi silindi.'), {
        label: tx('Geri al'),
        run: () => void vaultOp(async () => {
          const view = await bridge.addBookmark(gone.title, gone.url, gone.folder);
          const back = view.data.bookmarks.find((b) => b.url === gone.url);
          return back && (gone.note || gone.cover) ? bridge.describeBookmark(back.id, gone.note ?? '', gone.cover ?? '') : view;
        }),
      });
    },
    createFolder: (name) => vaultOp(() => bridge.createFolder(name)),
    renameFolder: (from, to) => vaultOp(() => bridge.renameFolder(from, to)),
    async removeFolder(name) {
      const inside = get().vault?.data.bookmarks.filter((b) => b.folder === name) ?? [];
      if (!(await vaultOp(() => bridge.removeFolder(name)))) return;
      get().showToast(tx('Klasör silindi; yer imleri duruyor.'), {
        label: tx('Geri al'),
        run: () => void vaultOp(async () => {
          let view = await bridge.createFolder(name);
          for (const b of inside) {
            // One that was moved or deleted meanwhile stays as the user left it.
            const now = view.data.bookmarks.find((x) => x.id === b.id);
            if (now && !now.folder) view = await bridge.updateBookmark(b.id, now.title, now.url, name);
          }
          return view;
        }),
      });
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
      const request = ++downloadRequest;
      const previous = get().downloads;
      try {
        const downloads = await bridge.downloadsList();
        const s = get();
        // A lock, wipe or newer read invalidates this response.
        if (request === downloadRequest && previous === s.downloads && !s.ghost && s.phase === 'unlocked') {
          set({ downloads });
          sayFinished(downloads);
        }
      } catch {
        /* the list refreshes on the next change */
      }
    },

    async downloadAction(id, action) {
      try {
        if (action === 'save') {
          const at = await bridge.downloadSave(id);
          const name = get().downloads.find((d) => d.id === id)?.file_name ?? '';
          get().showToast(tx('Kaydedildi: {0}', at), seen(name) ? { label: tx('Aç'), run: () => void get().downloadAction(id, 'open') } : { label: tx('Klasörde göster'), run: () => void get().downloadAction(id, 'reveal') });
        } else if (action === 'open') {
          if (!(await bridge.downloadOpen(id))) get().showToast(tx('Bu tür dosya buradan açılmaz; klasöründe gösterildi.'));
        }
        else if (action === 'cancel') await bridge.downloadCancel(id);
        else if (action === 'remove') await bridge.downloadRemove(id);
        else if (action === 'resume') await bridge.downloadResume(id);
        else if (action === 'pause') await bridge.downloadPause(id);
        else await bridge.downloadReveal(id);
      } catch (e) {
        fail(e);
      }
      await get().refreshDownloads();
    },
  } satisfies Partial<UIState>;
}
