// Opening, closing, ordering, sleeping and snoozing tabs.
import { tx, locale } from '../../lib/lang';
import { bridge, requestAttention } from '../../lib/bridge';
import { type SpaceId } from '../../lib/spaces';
import { thumbs } from '../../lib/thumbs';
import { isDistracting } from '../../lib/ambient';
import { grantsFor } from '../../lib/permits';
import { titleFor } from '../../lib/url';
import { type Tab } from '../../lib/types';
import { MODE_TOOL, MODE_MISSING, MAX_CLOSED_TABS, type UIState } from '../types';
import { newTabTitle, viewTitle, newId, makeTab, noSplit, closedOverlays, visibleIds, activeTab, pinnedFirst, busyPage, sleepPage } from '../model';
import { darkened, hiddenIds, sentAudio, visitTimers, scheduleVisit, shredClosed } from '../effects';
import { type Context } from '../context';
import { forgetAudio } from '../audioDebounce';
import { memo } from '../memo';
import { offerOpen, sendElsewhere } from './placing';
import { offerGroup } from './groups';
import { gathered } from '../../lib/groups';
import { clampVolume } from '../../lib/volume';

export function tabsSlice(ctx: Context) {
  const { set, get, patchTab, fail, vaultOp, holding, withDefaults, forgetModes } = ctx;
   /** One of KUZGUN's own pages: the tab that already has it, or this blank one, or a new one. */
  const showView = (view: NonNullable<Tab['view']>) => {
    set({ ...closedOverlays });
    const open = get().tabs.find((t) => t.view === view);
    if (open) return get().selectTab(open.id);
    const here = activeTab(get());
    if (here && !here.url && !here.view && !here.pinned && !here.isPrivate) {
      patchTab(here.id, (t) => ({ ...t, view, title: viewTitle(view) }));
      return;
    }
    get().newTab({ view, from: here?.id });
  };
 return {
    newTab(opts = {}) {
      // `here`: the place was already decided.
      const sent = opts.url && !opts.here ? sendElsewhere(ctx, { ...opts, url: opts.url }) : null;
      if (sent) return sent;
      const id = opts.popup ?? newId();
      // A temporary tab is also private: no history, not saved, nothing offered later.
      const isPrivate = !!opts.isPrivate || opts.container === 'temp' || get().space === 'ghost' || !!get().info?.guest;
      // Admit the new page only when selectTab has chosen both visible sides.
      const tab = withDefaults(makeTab({ id, url: opts.url ?? '', asleep: !!opts.url, isPrivate, tag: opts.tag ?? null, ...(opts.title ? { title: opts.title } : {}) }));
      if (opts.from) tab.from = opts.from;
      if (opts.popup) tab.popup = true;
      if (opts.container) tab.container = opts.container;
      // An address that came from a tunnelled tab stays in that tunnel.
      const route = opts.tunnel ?? (opts.url ? get().tabs.find((t) => t.id === (opts.from ?? opts.after))?.tunnel : undefined);
      if (route) tab.tunnel = route;
      if (opts.view) {
        tab.view = opts.view;
        tab.title = viewTitle(opts.view);
      }
      const group = opts.group ?? get().tabs.find((t) => t.id === opts.from && !t.pinned)?.group;
      if (group && opts.url) tab.group = group;
      set((s) => {
        const tabs = [...s.tabs];
        let after = opts.after ? tabs.findIndex((t) => t.id === opts.after) : -1;
        // Links opened behind a page stand in the order they were pressed.
        while (opts.behind && after >= 0 && tabs[after + 1]?.from === opts.after) after++;
        // An empty name: it stood first.
        tabs.splice(after >= 0 ? after + 1 : opts.after === '' ? 0 : tabs.length, 0, tab);
        return { tabs: gathered(pinnedFirst(tabs)) };
      });
      if (opts.behind === 'awake') patchTab(id, (t) => ({ ...t, asleep: false }));
      if (!opts.behind) get().selectTab(id);
      if (tab.url) {
        if (!get().tabs.find((t) => t.id === id)?.asleep) scheduleVisit(id);
        if (!opts.here) offerOpen(ctx, id, tab.url, true);
        offerGroup(ctx, id);
      } else if (!tab.view) get().focusAddress();
      return id;
    },

    openSettings(section, row) {
      set({ settingsSection: section ?? null, settingsRow: row ?? null });
      showView('settings');
    },

    openCanvas() {
      showView('canvas');
    },

    openStudio() {
      showView('studio');
    },

    openHealth() {
      showView('health');
    },

    openHistory() {
      showView('history');
    },

    openDownloads() {
      showView('downloads');
      void get().refreshDownloads();
    },

    toggleView(view) {
      const here = activeTab(get());
      if (here?.view === view) return get().closeTab(here.id);
      if (view === 'history') get().openHistory();
      else get().openDownloads();
    },

    closeTab(id) {
      ctx.pendingNavigation.delete(id);
      clearTimeout(visitTimers.get(id));
      visitTimers.delete(id);
      const before = get();
      const index = before.tabs.findIndex((t) => t.id === id);
      if (index < 0) return;
      const gone = before.tabs[index]!;
      if (gone.url && !gone.isPrivate && !gone.popup) {
        memo.closed = [...memo.closed, { url: gone.url, title: gone.title, tag: gone.tag, container: gone.container, tunnel: gone.tunnel, group: gone.group, after: before.tabs[index - 1]?.id ?? '' }].slice(-MAX_CLOSED_TABS);
      }
      forgetModes(id);
      forgetAudio(id);
      thumbs.forget(id);
      shredClosed(before, gone);
      sentAudio.delete(id);
      darkened.delete(id);
      const tabs = before.tabs.filter((t) => t.id !== id).map((t) => (t.opened === id ? { ...t, opened: undefined } : t));
      const inSplit = before.split.enabled && (before.split.left === id || before.split.right === id);
      const partner = before.split.left === id ? before.split.right : before.split.left;
      const { [id]: _media, ...mediaPages } = before.mediaPages;
      const { [id]: _film, ...films } = before.films;
      const { [id]: _asked, ...asked } = before.asked;
      set({ tabs, mediaPages, films, asked, split: inSplit ? { ...before.split, enabled: false, left: null, right: null } : before.split });
      if (before.activeTabId === id) {
        // One of KUZGUN's own pages, and a window a page opened, go back to where they were asked for.
        const back = gone.view || gone.popup ? tabs.find((t) => t.id === gone.from) : undefined;
        const next = (inSplit ? tabs.find((t) => t.id === partner) : undefined) ?? back ?? tabs[Math.min(index, tabs.length - 1)];
        set({ activeTabId: null });
        if (next) get().selectTab(next.id);
      }
      if (get().tabs.length === 0) get().newTab();
    },

    openSweep(keep) {
      const id = keep ?? get().activeTabId;
      if (!id || !get().tabs.find((t) => t.id === id)?.url) {
        set({ toast: tx('Süpürge için önce ana sekmenizde bir sayfa açın.') });
        return;
      }
      set({ ...closedOverlays, sweeping: id });
    },

    closeSweep: () => set({ sweeping: null }),

    runSweep(ids) {
      const keep = get().sweeping;
      set({ sweeping: null });
      if (keep) get().selectTab(keep);
      for (const id of ids) get().closeTab(id);
      set({ toast: tx('{0} sekme süpürüldü.', ids.length) });
    },

    openDock(url) {
      set((s) => ({
        dockOpen: s.dockOpen === url ? null : url,
        dockLive: s.dockLive.includes(url) ? s.dockLive : [...s.dockLive, url],
      }));
    },

    closeDock: () => set({ dockOpen: null }),

    async pinToDock(tabId) {
      const tab = get().tabs.find((t) => t.id === tabId);
      if (!tab?.url || tab.isPrivate) return;
      if ((get().vault?.data.dock.length ?? 0) >= 4 && !get().vault?.data.dock.some((a) => a.url === tab.url)) {
        set({ toast: tx('Hızlı Dok dolu: en çok dört uygulama. Birini sağ tıklayıp çıkarın.') });
        return;
      }
      await vaultOp(() => bridge.dockAdd(tab.title, tab.url), tx('Hızlı Dok’a sabitlendi.'));
    },

    async unpinDock(url) {
      set((s) => ({ dockOpen: s.dockOpen === url ? null : s.dockOpen, dockLive: s.dockLive.filter((u) => u !== url) }));
      await vaultOp(() => bridge.dockRemove(url));
    },

    describeBookmark: (id, note, cover) => vaultOp(() => bridge.describeBookmark(id, note, cover)),

    setMini(on) {
      if (on === get().mini) return;
      set(on ? { ...closedOverlays, mini: true } : { mini: false });
      void bridge.miniMode(on, get().miniOnTop)?.catch(() => set({ mini: false }));
    },

    setMiniOnTop(on) {
      set({ miniOnTop: on });
      if (get().mini) void bridge.miniMode(true, on)?.catch(() => {});
    },

    async mediaToggle(id, play) {
      try {
        const found = (await bridge.paneTool<{ i: number; paused: boolean }[]>(id, 'media')) ?? [];
        // Pause what is playing; resume the first thing that is not.
        for (const m of play ? found.filter((x) => x.paused).slice(0, 1) : found.filter((x) => !x.paused)) {
          await bridge.paneTool(id, 'control', [m.i, play ? 'play' : 'pause']);
        }
      } catch (e) {
        fail(e);
      }
    },

    setAmbient(mode) {
      if (mode === get().ambient) return;
      set({ ambient: mode, revealed: false });
      const s = get();
      // The tab in front is never hidden, so step off a distracting one.
      const front = activeTab(s);
      if (mode !== 'home' && front && isDistracting(front.url)) {
        const calm = [...s.tabs].filter((t) => !isDistracting(t.url)).sort((a, b) => b.lastActive - a.lastActive)[0];
        if (calm) s.selectTab(calm.id);
        else s.newTab();
      }
    },

    setSunset(on) {
      if (on !== get().sunset) set({ sunset: on });
    },

    toggleRevealed: () => set((s) => ({ revealed: !s.revealed })),

    openSwitcher(step, fromPage = false) {
      const { tabs, activeTabId, switcher, ghost } = get();
      if (switcher) return get().moveSwitcher(step);
      const hidden = hiddenIds(get());
      const ids = tabs.map((t) => t.id).filter((id) => !hidden.includes(id));
      if (ghost || ids.length < 2) return;
      const here = Math.max(0, ids.indexOf(activeTabId ?? ''));
      set({ ...closedOverlays, switcher: { ids, index: (here + step + ids.length) % ids.length, fromPage } });
    },

    moveSwitcher(step) {
      set((s) => {
        if (!s.switcher) return {};
        const n = s.switcher.ids.length;
        return { switcher: { ...s.switcher, index: (((s.switcher.index + step) % n) + n) % n } };
      });
    },

    commitSwitcher(id) {
      const { switcher } = get();
      if (!switcher) return;
      set({ switcher: null });
      get().selectTab(id ?? switcher.ids[switcher.index]!);
    },

    cancelSwitcher: () => set({ switcher: null }),

    switchSpace(id) {
      const s = get();
      if (id === s.space || s.ghost || s.phase !== 'unlocked') return;
      ctx.pendingNavigation.clear();
      const parked = { ...s.parked };
      // Leaving the ghost space closes its tabs; any other space keeps them, unloaded.
      if (s.space !== 'ghost') {
        const kept = s.tabs.filter((t) => t.url || t.pinned).map((t) => ({ ...t, asleep: !!t.url, playing: false }));
        if (kept.length) parked[s.space] = { tabs: kept, active: s.activeTabId };
        else delete parked[s.space];
      }
      const next = parked[id];
      delete parked[id];
      for (const t of s.tabs) {
        clearTimeout(visitTimers.get(t.id));
        visitTimers.delete(t.id);
      }
      set({ ...closedOverlays, space: id, parked, tabs: next?.tabs ?? [], activeTabId: null, split: noSplit, pageModes: {} });
      const active = next?.tabs.find((t) => t.id === next.active) ?? next?.tabs[0];
      if (active) get().selectTab(active.id);
      else get().newTab();
    },

    reopenTab() {
      const last = memo.closed.pop();
      if (!last) {
        set({ toast: tx('Geri açılacak bir sekme yok.') });
        return;
      }
      get().newTab({ url: last.url, tag: last.tag, after: last.after, container: last.container, tunnel: last.tunnel ?? '', group: last.group });
    },

    async setPageMode(mode, on, term) {
      const tab = activeTab(get());
      if (!tab?.url || tab.error) return;
      try {
        const found = await bridge.paneTool<boolean | number>(tab.id, MODE_TOOL[mode], mode === 'radar' ? [on, term ?? ''] : [on]);
        if (on && !found) set({ toast: MODE_MISSING[mode] });
        set((s) => ({ pageModes: { ...s.pageModes, [tab.id]: { ...s.pageModes[tab.id], [mode]: on && !!found } } }));
      } catch (e) {
        fail(e);
      }
    },

    async hideElement(id) {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab?.url) return;
      const held = holding(true);
      try {
        const selector = await bridge.paneTool<string>(id, 'hideLast');
        if (!selector) {
          set({ toast: tx('Bu öğe gizlenemiyor.') });
          return;
        }
        // A private tab leaves no trace in the vault.
        if (tab.isPrivate) {
          set({ toast: tx('Öğe gizlendi. Gizli sekmede kalıcı olarak kaydedilmez.') });
          return;
        }
        const prefs = await bridge.sitePrefs(tab.url);
        const vault = await bridge.sitePrefsSet(tab.url, { ...prefs, hidden: [...prefs.hidden, selector] });
        if (held()) set({ vault, toast: tx('Öğe bu sitede artık görünmeyecek. Sayfa araçlarından geri getirebilirsiniz.') });
      } catch (e) {
        fail(e);
      }
    },

    closeOtherTabs(id) {
      // Tabs an ambient mode keeps out of sight are not the "others" the user sees.
      const hidden = hiddenIds(get());
      get().selectTab(id);
      get().closeTabs(get().tabs.filter((t) => t.id !== id && !hidden.includes(t.id)).map((t) => t.id));
    },

    closeTabs(ids) {
      const { tabs, activeTabId } = get();
      const going = tabs.filter((t) => ids.includes(t.id) && !t.pinned);
      // A tab that stays comes to the front first, so none that is about to go is woken.
      const at = tabs.findIndex((t) => t.id === activeTabId);
      if (going.some((t) => t.id === activeTabId)) {
        const stays = (t: Tab) => !going.includes(t);
        const next = tabs.slice(at).find(stays) ?? tabs.slice(0, at).reverse().find(stays);
        if (next) get().selectTab(next.id);
      }
      const before = new Set(memo.closed);
      // The page the user was on is where a step back leads.
      let left: (typeof memo.closed)[number] | undefined;
      for (const t of going) {
        const last = memo.closed.at(-1);
        get().closeTab(t.id);
        if (t.id === activeTabId && memo.closed.at(-1) !== last) left = memo.closed.at(-1);
      }
      const kept = memo.closed.filter((c) => !before.has(c));
      const front = get().activeTabId;
      if (!kept.length) return;
      get().showToast(tx('{0} sekme kapatıldı.', kept.length), {
        label: tx('Geri al'),
        run: () => {
          memo.closed = memo.closed.filter((c) => !kept.includes(c));
          // The last to go comes first, so that each finds the neighbour it had.
          const again = kept.toReversed().map((c) => get().newTab({ url: c.url, tag: c.tag, after: c.after, container: c.container, tunnel: c.tunnel ?? '', group: c.group, here: true, title: c.title, behind: 'asleep' })).reverse();
          const back = left ? again[kept.indexOf(left)] : front;
          if (back) get().selectTab(back);
        },
      });
    },

    selectTab(id) {
      const s = get();
      if (!s.tabs.some((t) => t.id === id)) return;
      const split = { ...s.split };
      if (split.enabled && split.left !== id && split.right !== id) {
        // The chosen tab takes the place of the focused side.
        const stays = s.activeTabId === split.right ? split.left : split.right;
        const isPrivate = (one: string | null) => s.tabs.find((t) => t.id === one)?.isPrivate;
        // An ordinary page and a private one do not stand side by side.
        if (isPrivate(stays) !== isPrivate(id)) Object.assign(split, noSplit, { ratio: split.ratio });
        else if (s.activeTabId === split.right) split.right = id;
        else split.left = id;
      }
      const now = Date.now();
      const leaving = visibleIds(s);
      const entering = visibleIds({ split, activeTabId: id });
      set({
        activeTabId: id,
        split,
        tabs: s.tabs.map((t) => {
          // A page that wakes up is silent until the engine says otherwise.
          if (entering.includes(t.id)) return { ...t, asleep: false, suspended: false, playing: t.asleep ? false : t.playing, lastActive: now };
          return leaving.includes(t.id) ? { ...t, lastActive: now } : t;
        }),
      });
    },

    cycleTab(step) {
      const { tabs, activeTabId } = get();
      const i = tabs.findIndex((t) => t.id === activeTabId);
      const next = tabs[(i + step + tabs.length) % tabs.length];
      if (next) get().selectTab(next.id);
    },

    togglePin(id) {
      set((s) => ({ tabs: pinnedFirst(s.tabs.map((t) => (t.id === id ? { ...t, pinned: !t.pinned, group: undefined } : t))) }));
    },

    setTag(id, tag) {
      patchTab(id, (t) => ({ ...t, tag }));
    },

    sleepTab(id) {
      const s = get();
      if (visibleIds(s).includes(id)) return;
      const tab = s.tabs.find((t) => t.id === id);
      if (!tab?.url || tab.asleep) return;
      if (busyPage(tab, s.downloads)) return set({ toast: tx('Medya veya indirme sürerken bu sekme uyutulamaz.') });
      patchTab(id, sleepPage);
    },

    goHome(id) {
      ctx.pendingNavigation.delete(id);
      clearTimeout(visitTimers.get(id));
      visitTimers.delete(id);
      patchTab(id, (t) => ({ ...t, url: '', view: undefined, title: newTabTitle(), error: null, asleep: false, playing: false, dark: false }));
    },

    toggleMute(id) {
      patchTab(id, (t) => ({ ...t, muted: !t.muted, hushed: undefined }));
    },

    hushOthers() {
      const s = get();
      if (s.tabs.some((t) => t.hushed)) {
        // Only what this command muted: what the user muted stays so.
        return set({ tabs: s.tabs.map((t) => (t.hushed ? { ...t, muted: false, hushed: undefined } : t)) });
      }
      const inCall = (t: Tab) => grantsFor(t, s.grants).some((g) => g.used !== null && (g.what === 'camera' || g.what === 'microphone'));
      const loud = s.tabs.filter((t) => t.id !== s.activeTabId && t.playing && !t.muted && !t.isPrivate && !inCall(t)).map((t) => t.id);
      if (!loud.length) return set({ toast: tx('Başka sekmede ses çalmıyor.') });
      set({ tabs: s.tabs.map((t) => (loud.includes(t.id) ? { ...t, muted: true, hushed: true as const } : t)) });
      get().showToast(tx('{0} sekme susturuldu.', loud.length), { label: tx('Geri al'), run: () => get().tabs.some((t) => t.hushed) && get().hushOthers() });
    },

    findSound() {
      const { tabs, activeTabId } = get();
      const at = tabs.findIndex((t) => t.id === activeTabId);
      const next = [...tabs.slice(at + 1), ...tabs.slice(0, Math.max(0, at))].find((t) => t.playing && !t.muted);
      if (next) get().selectTab(next.id);
      else set({ toast: tx('Başka sekmede ses çalmıyor.') });
    },

    setVolume(id, volume) {
      const next = clampVolume(volume);
      patchTab(id, (t) => ({ ...t, volume: next, muted: next === 0 ? t.muted : false, hushed: undefined }));
    },

    async proceedLookalike(id) {
      const error = get().tabs.find((t) => t.id === id)?.error;
      if (error?.code !== 'lookalike') return;
      try {
        await bridge.lookalikeAllow(error.url);
        patchTab(id, (t) => ({ ...t, url: error.url, title: titleFor(error.url), error: null }));
      } catch (e) {
        fail(e);
      }
    },

    async proceedInsecure(id) {
      const error = get().tabs.find((t) => t.id === id)?.error;
      if (error?.code !== 'insecure') return;
      try {
        await bridge.insecureAllow(error.url);
        patchTab(id, (t) => ({ ...t, url: error.url, title: titleFor(error.url), error: null }));
      } catch (e) {
        fail(e);
      }
    },

    keepWaiting(id) {
      patchTab(id, (t) => (t.error?.code === 'frozen' || t.error?.code === 'resend' ? { ...t, error: null } : t));
    },

    async snooze(id, wakeMs) {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab?.url || tab.isPrivate) {
        set({ toast: tx('Gizli veya boş sekme ertelenemez.') });
        return;
      }
      // A woken tab would open in whatever space is on screen, tunnel or not.
      if (tab.tunnel || get().vault?.data.addons?.space_tunnels?.[get().space]) {
        set({ toast: tx('Tünelli sekme ertelenemez.') });
        return;
      }
      const when = new Date(wakeMs).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      if (await vaultOp(() => bridge.snoozeTab(tab.url, tab.title, wakeMs), tx('Sekme ertelendi: {0} tarihinde açılacak.', when))) {
        get().closeTab(id);
      }
    },

    async wakeSnoozed() {
      if (get().phase !== 'unlocked' || get().ghost) return;
      const held = holding(true);
      try {
        const { tabs, view } = await bridge.snoozeWakeDue();
        if (!held()) return;
        set({ vault: view });
        for (const t of tabs) {
          const woken = withDefaults(makeTab({ id: newId(), url: t.url, title: t.title || titleFor(t.url), asleep: true }));
          set((s) => ({ tabs: pinnedFirst([...s.tabs, woken]) }));
        }
        if (tabs.length) set({ toast: tabs.length === 1 ? tx('Ertelenen sekme geri geldi: {0}', tabs[0]!.title) : tx('{0} ertelenen sekme geri geldi.', tabs.length) });
      } catch (e) {
        fail(e);
      }
    },

    async cancelSnooze(id) {
      await vaultOp(() => bridge.snoozeRemove(id));
    },

    setAlarm(id, minutes) {
      patchTab(id, (t) => ({ ...t, alarmAt: minutes === null ? null : Date.now() + minutes * 60_000 }));
      if (minutes !== null) set({ toast: tx('Geri sayım başladı: {0} dakika.', minutes) });
    },

    fireAlarms() {
      const ring = (t: Tab) => t.alarmAt !== null && t.alarmAt <= Date.now();
      const waiting = Object.entries(get().parked).flatMap(([space, p]) => p.tabs.filter(ring).map((t) => ({ space: space as SpaceId, t })));
      const due = [...get().tabs.filter(ring).map((t) => ({ space: get().space, t })), ...waiting];
      for (const { space, t } of due) {
        // A countdown in another space brings that space forward.
        get().switchSpace(space);
        patchTab(t.id, (x) => ({ ...x, alarmAt: null }));
        get().selectTab(t.id);
        set({ toast: tx('Süre doldu: {0}', t.title) });
      }
      if (due.length) void requestAttention();
    },
  } satisfies Partial<UIState>;
}
