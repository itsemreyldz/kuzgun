// Page tools, clipboard, feeds and updates.
import { add as addItems } from '../../lib/basket';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { thumbs } from '../../lib/thumbs';
import { panes } from '../../lib/panes';
import { type UIState } from '../types';
import { RELEASES_URL, newId, makeTab, emptySummary, noSplit, closedOverlays, visibleIds, activeTab, isLive, pinnedFirst } from '../model';
import { cancelTimers, saveSessionNow, scheduleSessionSave } from '../effects';
import { type Context } from '../context';
import { memo } from '../memo';

export function toolsSlice(ctx: Context) {
  const { set, get, patchTab, fail, vaultOp, withDefaults, placeSaved } = ctx;
  return {
    async clearSession(clearHistory) {
      cancelTimers();
      thumbs.clear();
      // Close every page first so nothing is written back after the wipe.
      set({ ...closedOverlays, tabs: [], activeTabId: null, split: noSplit, summary: emptySummary, restore: null, dockOpen: null, dockLive: [], canvasPages: [], space: 'daily', parked: {}, news: null });
      const ok = await vaultOp(() => bridge.sessionClear(clearHistory), tx('Oturum temizlendi: çerezler, önbellek ve indirmeler silindi.'));
      memo.savedSession = '';
      set({ events: [], lastSeq: 0, downloads: [] });
      get().newTab();
      if (ok) void get().pollShield();
    },

    restoreSession() {
      const offered = get().restore;
      if (!offered) return;
      const blank = get().tabs.filter((t) => !t.url && !t.view && !t.pinned && !t.isPrivate).map((t) => t.id);
      set((s) => ({ restore: null, tabs: s.tabs.filter((t) => !blank.includes(t.id)) }));
      const here = placeSaved(offered);
      if (here[0]) get().selectTab(here[0].id);
      // Everything saved belonged to other spaces.
      else if (get().tabs.length === 0) get().newTab();
    },

    dismissRestore() {
      set({ restore: null });
      scheduleSessionSave();
    },

    openTool: (tool) => set(tool ? { ...closedOverlays, tool } : { tool: null }),

    async toggleForceDark() {
      const tab = activeTab(get());
      if (!tab?.url || tab.error) {
        set({ toast: tx('Gece modu için açık bir sayfa gerekli.') });
        return;
      }
      const on = !tab.dark;
      try {
        const result = await bridge.paneForceDark(tab.id, on);
        patchTab(tab.id, (t) => ({ ...t, dark: on }));
        set({
          toast:
            result === 'dark'
              ? tx('Bu sayfa zaten koyu; gece modu sonraki sayfalarda uygulanacak.')
              : on ? tx('Gece modu açıldı.') : tx('Gece modu kapatıldı.'),
        });
      } catch (e) {
        fail(e);
      }
    },

    async readArea(lens = false) {
      const tab = activeTab(get());
      if (!tab || !isLive(tab) || tab.error) {
        set({ toast: tx('Metin okunacak bir sayfa açık değil.') });
        return;
      }
      set(closedOverlays);
      try {
        // Taken while the page is on screen (a menu may just have closed); the selection window hides it.
        await panes.whenShown();
        const image = await bridge.ocrCapture(tab.id);
        get().openTool({ kind: 'ocr', image, ...(lens ? { lens: tab.id } : {}) });
      } catch (e) {
        fail(e);
      }
    },

    async finishRead(region) {
      try {
        const text = await bridge.ocrRead(region);
        set({
          tool: null,
          toast: text.trim() ? tx('Metin panoya kopyalandı ({0} karakter).', text.length) : tx('Seçilen alanda metin bulunamadı.'),
        });
      } catch (e) {
        set({ tool: null });
        fail(e);
      }
    },

    async shareSelection() {
      const tab = activeTab(get());
      if (!tab?.url || !/^https?:/.test(tab.url)) {
        set({ toast: tx('Paylaşmak için açık bir web sayfası gerekli.') });
        return;
      }
      let quote = '';
      if (isLive(tab) && !tab.error) {
        try {
          quote = (await bridge.paneSelection(tab.id)).trim();
        } catch {
          /* nothing selected: share the link alone */
        }
      }
      try {
        set(closedOverlays);
        get().openTool({ kind: 'share', quote, title: tab.title, url: await bridge.cleanLink(tab.url) });
      } catch (e) {
        fail(e);
      }
    },

    async screenshot(full) {
      const tab = activeTab(get());
      if (!tab || !isLive(tab) || tab.error) {
        set({ toast: tx('Görüntüsü alınacak bir sayfa açık değil.') });
        return;
      }
      set(closedOverlays);
      try {
        // Taken while the page is on screen; the editor then hides it.
        await panes.whenShown();
        get().openTool({ kind: 'shot', image: await bridge.paneScreenshot(tab.id, full), name: tab.title });
      } catch (e) {
        fail(e);
      }
    },

    async plainClipboard() {
      set(closedOverlays);
      try {
        const text = await bridge.clipboardRead();
        if (!text) {
          set({ toast: tx('Panoda metin yok.') });
          return;
        }
        await bridge.clipboardWrite(text);
        set({ toast: tx('Panodaki metin biçimsiz hale getirildi.') });
      } catch (e) {
        fail(e);
      }
    },

    addToBasket(values) {
      set((s) => ({ basket: addItems(s.basket, values) }));
    },

    async showQr() {
      const tab = activeTab(get());
      if (!tab?.url) {
        set({ toast: tx('QR kodu için açık bir sayfa gerekli.') });
        return;
      }
      let selected = '';
      if (isLive(tab) && !tab.error) {
        try {
          selected = (await bridge.paneSelection(tab.id)).trim();
        } catch {
          /* no selection to read: use the address */
        }
      }
      get().openTool({ kind: 'qr', text: selected || tab.url, selection: !!selected });
    },

    async rotateIdentity() {
      set({ tool: null });
      try {
        const profile = await bridge.identityRotate();
        panes.invalidate();
        set({ toast: tx('Yeni donanım profili: {0}. Çerezler ve site verileri silindi.', profile.id) });
      } catch (e) {
        fail(e);
      }
    },

    setPins: (pins) => vaultOp(() => bridge.pinsSet(pins)),
    addFeed: (url) => vaultOp(() => bridge.feedAdd(url), tx('Haber akışı eklendi.')),
    removeFeed(url) {
      set({ news: null });
      return vaultOp(() => bridge.feedRemove(url));
    },
    async loadNews() {
      try {
        set({ news: await bridge.feedNews() });
      } catch (e) {
        fail(e);
      }
    },

    flushSession: () => saveSessionNow(),

    addAsleep(pages) {
      const made = pages.map((p) => withDefaults(makeTab({ id: newId(), url: p.url, ...(p.title ? { title: p.title } : {}), asleep: true })));
      set((s) => ({ tabs: pinnedFirst([...s.tabs, ...made]) }));
    },

    async importBookmarks(sources) {
      try {
        const { report, view } = await bridge.importBookmarks(sources);
        set({
          vault: view,
          tool: null,
          toast: tx('{0} yer imi eklendi ({1} zaten vardı, {2} atlandı).', report.added, report.duplicates, report.skipped),
        });
      } catch (e) {
        fail(e);
      }
    },

    async copyText(text, done) {
      try {
        await bridge.clipboardWrite(text);
        set({ toast: done });
      } catch (e) {
        fail(e);
      }
    },

    async toggleGameMode() {
      const { pulse } = get();
      if (pulse.detected && !pulse.manual) {
        set({ toast: tx('Oyun algılandığı için mod açık. Otomatik algılamayı Ayarlar’dan kapatabilirsiniz.') });
        return;
      }
      try {
        get().applyPulse(await bridge.gameSetManual(!pulse.manual));
      } catch (e) {
        fail(e);
      }
    },

    applyPulse(status) {
      const wasActive = get().pulse.active;
      set({ pulse: status });
      if (status.active && !wasActive) void get().sleepBackgroundTabs();
    },

    async sleepBackgroundTabs() {
      let busy: string[];
      try {
        busy = await bridge.panesAudible();
      } catch {
        return; // never discard a page we cannot check
      }
      const s = get();
      if (s.phase !== 'unlocked' || s.ghost) return;
      busy = busy.concat(s.downloads.filter((d) => d.state === 'active' || d.state === 'interrupted').map((d) => d.pane));
      const keep = new Set([...visibleIds(s), ...busy]);
      set({ tabs: s.tabs.map((t) => (isLive(t) && !t.isPrivate && !keep.has(t.id) ? { ...t, asleep: true } : t)) });
    },

    async easeMemory() {
      const asleep = () => get().tabs.filter((t) => t.asleep).length;
      const before = asleep();
      await get().sleepBackgroundTabs();
      if (asleep() > before) set({ toast: tx('Bellek azaldı: arka plan sekmeleri uyutuldu.') });
    },

    async checkUpdates() {
      try {
        const [filters, app] = await Promise.all([bridge.refreshFilters(), bridge.appUpdateCheck()]);
        set({
          update: app,
          toast: app
            ? tx('Yeni sürüm: {0}', app.version)
            : filters
              ? tx('Filtre listesi güncellendi ({0} kural).', filters.rules)
              : tx('KUZGUN güncel.'),
        });
      } catch (e) {
        fail(e);
      }
    },

    async installUpdate() {
      // The installer would put a copy on this PC; a portable user replaces the folder instead.
      if (get().info?.portable) {
        get().newTab({ url: RELEASES_URL });
        return;
      }
      try {
        await saveSessionNow();
        await bridge.appUpdateInstall();
      } catch (e) {
        fail(e);
      }
    },

    async rollback() {
      try {
        await saveSessionNow();
        await bridge.appRollback();
      } catch (e) {
        fail(e);
        // The shell locks the vault before it swaps it: follow if it got that far.
        if (!(await bridge.vaultSnapshot().catch(() => null))) await get().lock();
      }
    },

    showToast: (msg) => set({ toast: msg }),
    clearError: () => set({ error: null }),
  } satisfies Partial<UIState>;
}
