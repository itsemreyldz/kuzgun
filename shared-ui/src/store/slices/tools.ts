// Page tools, clipboard, feeds and updates.
import { add as addItems } from '../../lib/basket';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { thumbs } from '../../lib/thumbs';
import { copiedLink } from '../../lib/copied';
import { cutOut, frameNow } from '../../lib/moments';
import { panes } from '../../lib/panes';
import { clockOf } from '../../lib/telemetry';
import { type UIState } from '../types';
import { RELEASES_URL, newId, makeTab, emptySummary, noSplit, closedOverlays, activeTab, isLive, pinnedFirst } from '../model';
import { cancelTimers, darkened, sentAudio, saveSessionNow, scheduleSessionSave } from '../effects';
import { type Context } from '../context';
import { memo } from '../memo';

export function toolsSlice(ctx: Context) {
  const { set, get, patchTab, fail, vaultOp, holding, withDefaults, placeSaved } = ctx;
  return {
    async clearSession(clearHistory) {
      ctx.pendingNavigation.clear();
      cancelTimers();
      thumbs.clear();
      sentAudio.clear();
      darkened.clear();
      // Close every page first so nothing is written back after the wipe.
      set({ ...closedOverlays, tabs: [], activeTabId: null, split: noSplit, summary: emptySummary, restore: null, dockOpen: null, dockLive: [], canvasPages: [], space: 'daily', parked: {}, news: null });
      const ok = await vaultOp(() => bridge.sessionClear(clearHistory), tx('Oturum temizlendi: çerezler, önbellek ve indirmeler silindi.'));
      memo.savedSession = '';
      set({ events: [], lastSeq: 0, downloads: [] });
      get().newTab();
      if (ok) void get().pollShield();
    },

    restoreSession(places) {
      const { restore, cutOff } = get();
      if (!restore) return;
      const offered = places ? restore.filter((_, i) => places.includes(i)) : restore;
      const suspect = cutOff?.suspect != null ? restore[cutOff.suspect] : undefined;
      const blank = get().tabs.filter((t) => !t.url && !t.view && !t.pinned && !t.isPrivate).map((t) => t.id);
      // After one crash upon another nothing loads by itself: every tab waits asleep.
      const looping = !!cutOff && cutOff.times > 1;
      set((s) => ({ restore: null, cutOff: null, tabs: looping ? s.tabs : s.tabs.filter((t) => !blank.includes(t.id)) }));
      const made = placeSaved(offered);
      if (looping) return;
      const here = made.filter((m) => m.space === get().space);
      // What was in front when it happened is not the first to load again.
      const first = here.find((m) => m.saved !== suspect) ?? (suspect ? undefined : here[0]);
      if (first) get().selectTab(first.tab.id);
      // Everything saved belonged to other spaces.
      else if (get().tabs.length === 0) get().newTab();
    },

    openSaved(saved, active, split) {
      const made = placeSaved(saved);
      const front = made[active] ?? made[0];
      if (!front) return;
      if (front.space !== get().space) get().switchSpace(front.space);
      const left = split && made[split.left];
      const right = split && made[split.right];
      if (left && right && left.space === front.space && right.space === front.space) {
        const [other, side] = front === right ? [left, 'right' as const] : [right, 'left' as const];
        get().selectTab(other.tab.id);
        get().splitWith(front === right ? right.tab.id : left.tab.id, side);
      } else get().selectTab(front.tab.id);
    },

    dismissRestore() {
      set({ restore: null, cutOff: null });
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
      const held = holding();
      try {
        // Taken while the page is on screen (a menu may just have closed); the selection window hides it.
        await panes.whenShown();
        const image = await bridge.ocrCapture(tab.id);
        if (held()) get().openTool({ kind: 'ocr', image, ...(lens ? { lens: tab.id } : {}) });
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
      const held = holding();
      if (isLive(tab) && !tab.error) {
        try {
          quote = (await bridge.paneSelection(tab.id)).trim();
        } catch {
          /* nothing selected: share the link alone */
        }
      }
      try {
        const [clean] = await bridge.cleanLink(tab.url);
        if (held()) get().openTool({ kind: 'share', quote, title: tab.title, url: clean });
      } catch (e) {
        fail(e);
      }
    },

    async screenshot(what) {
      const tab = activeTab(get());
      if (!tab || !isLive(tab) || tab.error) {
        set({ toast: tx('Görüntüsü alınacak bir sayfa açık değil.') });
        return;
      }
      set(closedOverlays);
      const held = holding();
      try {
        // Taken while the page is on screen; the editor then hides it.
        await panes.whenShown();
        const { image, cut } = what === 'page' ? await bridge.paneShotPage(tab.id) : { image: await bridge.paneScreenshot(tab.id, false), cut: false };
        if (!held()) return;
        get().openTool({ kind: 'shot', image, name: tab.title, region: what === 'region' });
        if (cut) set({ toast: tx('Sayfa çok uzun: baştan 16.000 piksellik bölümü alındı.') });
      } catch (e) {
        fail(e);
      }
    },

    async takeFrame() {
      const tab = activeTab(get());
      if (!tab || !isLive(tab) || tab.error) return set({ toast: tx('Bu sayfada video yok.') });
      set(closedOverlays);
      const held = holding();
      try {
        await panes.whenShown();
        const frame = await frameNow(tab.id);
        const image = frame.state === 'taken' ? frame.image : frame.state === 'seen' ? await cutOut(await bridge.paneScreenshot(tab.id, false), frame.box, frame.view) : null;
        if (!held()) return;
        if (image && 'time' in frame) return get().openTool({ kind: 'shot', image, name: `${tab.title} ${clockOf(frame.time).replaceAll(':', '-')}` });
        const why = { locked: tx('Bu video korumalı; karesi alınamaz.'), waiting: tx('Video henüz yüklenmedi. Başlatıp yeniden deneyin.'), gone: tx('Bu sayfada video yok.'), seen: tx('Videonun tamamını görünür yapıp yeniden deneyin.'), taken: tx('Görsel açılamadı.') };
        set({ toast: why[frame.state] });
      } catch (e) {
        fail(e);
      }
    },

    async copyClean(url) {
      const link = url ?? activeTab(get())?.url;
      if (!link) return set({ toast: tx('Önce bir web sayfası açın.') });
      try {
        const [clean, state] = await bridge.cleanLink(link);
        // What would go is shown first; a quick look stays open under it.
        if (state === 'cleaned') return set({ tool: { kind: 'clean', url: link } });
        await bridge.clipboardWrite(clean);
        set({ toast: state === 'plain' ? tx('Bağlantı kopyalandı; takip eki yoktu.') : tx('Bağlantı olduğu gibi kopyalandı: eki çıkarmak bu adresi bozabilir.') });
      } catch (e) {
        fail(e);
      }
    },

    async translateSelection() {
      const tab = activeTab(get());
      if (!tab || !isLive(tab) || tab.error) return set({ toast: tx('Önce bir web sayfası açın.') });
      const held = holding();
      const text = await bridge.paneSelection(tab.id).then((t) => t.trim(), () => '');
      if (!held() || get().activeTabId !== tab.id) return;
      if (text) get().openTool({ kind: 'translate', tab: tab.id, text });
      else set({ toast: tx('Önce sayfada çevrilecek metni seçin.') });
    },

    async openCopied() {
      set(closedOverlays);
      const held = holding();
      const link = copiedLink((await bridge.clipboardRead().catch(() => '')) ?? '');
      if (!held()) return;
      if (link) set({ copied: link });
      else set({ toast: tx('Panoda açılacak bir web adresi yok.') });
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
      const held = holding();
      if (isLive(tab) && !tab.error) {
        try {
          selected = (await bridge.paneSelection(tab.id)).trim();
        } catch {
          /* no selection to read: use the address */
        }
      }
      if (held()) get().openTool({ kind: 'qr', text: selected || tab.url, selection: !!selected });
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

    closeWhatsNew: () => vaultOp(() => bridge.whatsNewClose()),
    setPins: (pins) => vaultOp(() => bridge.pinsSet(pins)),
    addFeed: (url) => vaultOp(() => bridge.feedAdd(url), tx('Haber akışı eklendi.')),
    removeFeed(url) {
      set({ news: null });
      return vaultOp(() => bridge.feedRemove(url));
    },
    async loadNews() {
      const held = holding();
      try {
        const news = await bridge.feedNews();
        if (held()) set({ news });
      } catch (e) {
        fail(e);
      }
    },

    flushSession: () => saveSessionNow(),

    addAsleep(pages) {
      const made = pages.map((p) => withDefaults(makeTab({ id: newId(), url: p.url, ...(p.title ? { title: p.title } : {}), asleep: true })));
      set((s) => ({ tabs: pinnedFirst([...s.tabs, ...made]) }));
    },

    async bringBookmarks(turn, rows, tabs) {
      const held = holding(true);
      try {
        const { report, view, tabs: open } = await bridge.importApply(turn, rows, tabs);
        if (!held()) return false;
        set({ vault: view, tool: null });
        if (open.length) get().addAsleep(open);
        if (!report.added) get().showToast(tx('{0} açık sekme eklendi.', open.length));
        else get().showToast(tx('{0} yer imi eklendi.', report.added), { label: tx('Geri al'), run: () => void get().unbringBookmarks() });
        return true;
      } catch (e) {
        fail(e);
        return false;
      }
    },

    async unbringBookmarks() {
      const held = holding(true);
      try {
        const { removed, view } = await bridge.importUndo();
        if (held()) set({ vault: view, toast: tx('Aktarım geri alındı: {0} yer imi çıkarıldı.', removed) });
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

    /** Ask now, for the program and the filter list; what is found is told by `updater`. */
    async checkUpdates() {
      try {
        const filters = bridge.refreshFilters().catch(() => null);
        set({ updater: await bridge.updateCheck() });
        const fresh = await filters;
        if (fresh) get().showToast(tx('Filtre listesi güncellendi ({0} kural).', fresh.rules));
      } catch (e) {
        fail(e);
      }
    },

    async downloadUpdate() {
      try {
        set({ updater: await bridge.updateDownload() });
      } catch (e) {
        fail(e);
      }
    },

    async installUpdate(version) {
      if (get().updater.stage === 'installing') return;
      try {
        await saveSessionNow();
        await bridge.updateInstall(version);
      } catch (e) {
        // The screen says why; the old version goes on running.
        if ((e as { code?: string }).code !== 'installer') fail(e);
      }
    },

    async seenUpdate() {
      await bridge.updateNewsSeen().catch(fail);
    },

    openReleases() {
      get().newTab({ url: RELEASES_URL });
    },

    async rollback(version: string) {
      try {
        await saveSessionNow();
        await bridge.appRollback(version);
      } catch (e) {
        fail(e);
        // The shell locks the vault before it swaps it: follow if it got that far.
        if (!(await bridge.vaultSnapshot().catch(() => null))) await get().lock();
      }
    },

    showToast: (msg, action) => set({ toast: msg, offer: msg && action ? { text: msg, ...action } : null }),
    clearError: () => set({ error: null }),
  } satisfies Partial<UIState>;
}
