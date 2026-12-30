// Split view, addresses, shortcuts and macros.
import { gathered } from '../../lib/groups';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { panes } from '../../lib/panes';
import { normalizeInput, searchBase, titleFor } from '../../lib/url';
import { type Panel, SPLIT_MIN, SPLIT_MAX, type UIState } from '../types';
import { closedOverlays, activeTab, isLive, pinnedFirst } from '../model';
import { scheduleVisit } from '../effects';
import { type Tab } from '../../lib/types';
import { type Context } from '../context';
import { offerOpen, sendElsewhere } from './placing';

export function navigationSlice(ctx: Context) {
  const { set, get, patchTab, fail, pendingNavigation } = ctx;
  return {
    splitWith(id, side) {
      const s = get();
      const mine = s.tabs.find((t) => t.id === id);
      if (!mine) return;
      // A private page is never set beside an ordinary one.
      const fits = (t: Tab | undefined) => t?.isPrivate === mine.isPrivate;
      const shown = s.split.enabled ? (side === 'left' ? s.split.right : s.split.left) : s.activeTabId;
      // Otherwise the page used most recently, not just the first tab in the list.
      const recent = s.tabs
        .filter((t) => t.id !== id && fits(t))
        .sort((a, b) => Number(!!b.url) - Number(!!a.url) || b.lastActive - a.lastActive)[0];
      let other = shown && shown !== id && fits(s.tabs.find((t) => t.id === shown)) ? shown : recent?.id;
      if (!other) {
        other = get().newTab({ isPrivate: mine.isPrivate });
      }
      const [left, right] = side === 'left' ? [id, other] : [other, id];
      set((now) => ({
        split: { ...now.split, enabled: true, left, right, orientation: 'row' },
        activeTabId: id,
        tabs: now.tabs.map((t) => (t.id === left || t.id === right ? { ...t, asleep: false, suspended: false, lastActive: Date.now() } : t)),
      }));
    },

    setDragTab(id) {
      set({ dragTab: id });
    },

    moveTab(id, target) {
      if (id === target) return;
      set((s) => {
        const moving = s.tabs.find((t) => t.id === id);
        const from = s.tabs.findIndex((t) => t.id === id);
        const to = s.tabs.findIndex((t) => t.id === target);
        if (!moving || to < 0) return s;
        const rest = s.tabs.filter((t) => t.id !== id);
        // Moving right lands after the target, moving left before it.
        rest.splice(rest.findIndex((t) => t.id === target) + (from < to ? 1 : 0), 0, moving);
        // Dropped on a tab of a group it joins; dropped on any other it leaves its own.
        rest[rest.indexOf(moving)] = { ...moving, group: moving.pinned ? undefined : s.tabs[to]!.group };
        return { tabs: gathered(pinnedFirst(rest)) };
      });
    },

    async navigate(id, input) {
      pendingNavigation.delete(id);
      if (/^kuzgun:\/\/settings\/?$/i.test(input.trim())) return get().openSettings();
      if (/^kuzgun:\/\/canvas\/?$/i.test(input.trim())) return get().openCanvas();
      if (/^kuzgun:\/\/studio\/?$/i.test(input.trim())) return get().openStudio();
      if (/^kuzgun:\/\/history\/?$/i.test(input.trim())) return get().openHistory();
      if (/^kuzgun:\/\/downloads\/?$/i.test(input.trim())) return get().openDownloads();
      const url = normalizeInput(input, searchBase(get().vault?.data.settings.search_cockpit ?? true));
      if (!url) {
        set({ toast: tx('Geçerli bir adres veya arama terimi girin.') });
        return;
      }
      const request = Symbol();
      pendingNavigation.set(id, request);
      const current = () => pendingNavigation.get(id) === request && !get().ghost && get().tabs.some((t) => t.id === id);
      try {
        const verdict = await bridge.shieldCheck(url, null, 'document');
        if (!current()) return;
        if (verdict.action === 'block') {
          set({ toast: tx('Kalkan engelledi: {0}', titleFor(url)) });
          // With no page to keep showing, explain what happened in the tab itself.
          patchTab(id, (t) => (t.url && !t.error ? t : { ...t, url, title: titleFor(url), error: { code: 'blocked', url } }));
          void get().pollShield();
          return;
        }
      } catch (e) {
        if (current()) fail(e);
        return;
      } finally {
        if (pendingNavigation.get(id) === request) pendingNavigation.delete(id);
      }
      // Entering the address the page already shows means "load it again": the shell only
      // navigates when the address changes, so ask it to reload and keep the title.
      const before = get().tabs.find((t) => t.id === id);
      const again = before?.url === url && isLive(before);
      if (before && !again && sendElsewhere(ctx, { ...before, url, back: id })) return;
      panes.wish(id, before?.url ?? '', url);
      patchTab(id, (t) => ({ ...t, url, view: undefined, reading: false, title: again ? t.title : titleFor(url), asleep: false, suspended: false, error: null, lastActive: Date.now() }));
      if (!get().tabs.find((t) => t.id === id)?.asleep) scheduleVisit(id);
      if (!again) offerOpen(ctx, id, url, !before?.url && !before?.view);
      if (again) {
        try {
          await bridge.paneHistory(id, 'reload');
        } catch (e) {
          fail(e);
        }
      }
    },

    toggleReading(id) {
      const tab = get().tabs.find((t) => t.id === (id ?? get().activeTabId));
      if (!tab) return;
      if (!tab.reading && (!/^https?:/.test(tab.url) || tab.error)) return set({ toast: tx('Açık bir web sayfası yok.') });
      set(closedOverlays);
      patchTab(tab.id, (t) => ({ ...t, reading: !t.reading, asleep: false, suspended: false, lastActive: Date.now() }));
    },

    async pageAction(action) {
      const tab = activeTab(get());
      // The notice said what loading again means, and the user pressed its button.
      const sure = action === 'reload' && !!tab?.error?.form;
      if (tab) pendingNavigation.delete(tab.id);
      if (action === 'reload' && panes.retryFailed()) return;
      if (!tab?.url) return;
      if (tab.error) {
        if (action === 'reload' && tab.error.code !== 'lookalike') {
          const failed = tab.error;
          patchTab(tab.id, (t) => ({ ...t, error: null }));
          if (failed.code === 'blocked') return get().navigate(tab.id, failed.url);
          // Its webview is made anew with the address: there is none yet that could reload.
          if (failed.gone) return;
        } else {
          if (action === 'back' && tab.error.form) await get().backToForm(tab.id);
          return;
        }
      }
      try {
        await bridge.paneHistory(tab.id, sure ? 'resend' : action);
      } catch (e) {
        fail(e);
      }
    },

    async backToForm(id) {
      try {
        // The engine is asked, not the page: a page whose process has ended cannot go anywhere by itself.
        const before = (await bridge.paneTrail(id)).find((s) => s.away === -1);
        if (!before) return set({ toast: tx('Bu sekmede geri dönülecek sayfa yok.') });
        await bridge.paneTrailGo(id, before.entry);
        // The notice stays until the page has moved: taken away now, the shell would be asked for this tab's address,
        // which still is the one that failed, and that would overtake the way back. A form that is sent to its own
        // address never tells of a new one.
        patchTab(id, (t) => (t.url === before.url ? { ...t, error: null } : t));
      } catch (e) {
        fail(e);
      }
    },

    runShortcut(action) {
      const s = get();
      if (s.phase !== 'unlocked') return;
      if (action === 'ghost') return void s.toggleGhost();
      if (s.ghost) return;
      if (action.startsWith('macro')) return s.runMacro(Number(action.slice(5)) - 1);
      const toggle = (panel: Panel) => s.setPanel(s.panel === panel ? null : panel);
      switch (action) {
        case 'new_tab':
        case 'new_private_tab':
          set(closedOverlays);
          s.newTab({ isPrivate: action === 'new_private_tab' });
          break;
        case 'close_tab':
          set(closedOverlays);
          if (s.activeTabId) s.closeTab(s.activeTabId);
          break;
        case 'next_tab':
          s.openSwitcher(1);
          break;
        case 'prev_tab':
          s.openSwitcher(-1);
          break;
        case 'focus_address':
          if (activeTab(s)?.url) s.setCalm(false);
          s.focusAddress();
          break;
        case 'calm':
          s.setCalm(!s.calm);
          break;
        case 'reload':
          void s.pageAction('reload');
          break;
        case 'bookmark':
          void s.bookmarkCurrent();
          break;
        case 'bookmarks':
          toggle('bookmarks');
          break;
        case 'bookmarks_bar':
          s.toggleBookmarksBar();
          break;
        case 'history':
          s.toggleView('history');
          break;
        case 'downloads':
          s.toggleView('downloads');
          break;
        case 'palette':
          s.setPalette(!s.paletteOpen);
          break;
        case 'force_dark':
          void s.toggleForceDark();
          break;
        case 'read_area':
          void s.readArea();
          break;
        case 'qr_code':
          void s.showQr();
          break;
        case 'reading':
          s.toggleReading();
          break;
        case 'tab_left':
        case 'tab_right': {
          s.cycleTab(action === 'tab_right' ? 1 : -1);
          const now = get().tabs.find((t) => t.id === get().activeTabId);
          // The next single key must reach whatever is shown now.
          if (now?.url && !now.view) void panes.whenShown().then(() => bridge.paneFocus(now.id)).catch(() => {});
          else void bridge.shellFocus().catch(() => {});
          break;
        }
        case 'reopen_tab':
          set(closedOverlays);
          s.reopenTab();
          break;
      }
    },

    setCalm: (on) => set(on ? { ...closedOverlays, calm: true } : { calm: false }),

    focusAddress: () => set((s) => ({ ...closedOverlays, addressFocus: s.addressFocus + 1 })),

    toggleXray: () => get().setXray(!get().xray),
    setXray: (on) => set(on ? { ...closedOverlays, xray: true } : { xray: false }),

    setSplit(patch) {
      set((s) => {
        const next = { ...s.split, ...patch };
        next.ratio = Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, next.ratio));
        return { split: next };
      });
    },

    runMacro(index) {
      const macro = get().vault?.data.macros[index];
      if (!macro) return;
      set({ panel: null, split: { ...get().split, enabled: false, left: null, right: null } });
      const ids = macro.urls.map((url) => get().newTab({ url }));
      get().selectTab(ids[0]!);
      if (macro.split && ids[1]) {
        set((s) => ({ split: { ...s.split, enabled: true, left: ids[0]!, right: ids[1]!, orientation: 'row' }, activeTabId: ids[0]! }));
      }
      void bridge.windowPlace(macro.screen).catch(() => get().showToast(tx('Pencere o ekrana taşınamadı.')));
    },

    toggleSplit() {
      const s = get();
      if (s.split.enabled) {
        set({ split: { ...s.split, enabled: false, left: null, right: null } });
        return;
      }
      const left = s.activeTabId;
      if (!left) return;
      let right = s.tabs.find((t) => t.id !== left)?.id;
      if (!right) {
        right = get().newTab();
        set({ activeTabId: left });
      }
      set((now) => ({
        split: { ...now.split, enabled: true, left, right },
        tabs: now.tabs.map((t) => (t.id === right ? { ...t, asleep: false, suspended: false, lastActive: Date.now() } : t)),
      }));
    },
  } satisfies Partial<UIState>;
}
