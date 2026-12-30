// Groups of tabs: made by hand or from an accepted suggestion; both can be taken back.
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { freshName, gathered, groupNames, MAX_GROUP_NAME, relatedTo, RELATED } from '../../lib/groups';
import { type Tab } from '../../lib/types';
import { type Context } from '../context';
import { memo } from '../memo';
import { pinnedFirst, sessionOf } from '../model';
import { type UIState } from '../types';

const settle = (tabs: Tab[]) => gathered(pinnedFirst(tabs));

/** After a link opened a tab: offer a group once for each tab that leads to others. */
export function offerGroup(ctx: Context, id: string): void {
  const s = ctx.get();
  const tab = s.tabs.find((t) => t.id === id);
  if (!s.vault?.data.settings.tab_islands || !tab?.from || tab.group || s.offer) return;
  const key = tab.from;
  const kin = relatedTo(s.tabs, tab);
  if (kin.length < RELATED || memo.suggested.has(key)) return;
  memo.suggested.add(key);
  s.showToast(tx('{0} ilgili sekme açık.', kin.length), { label: tx('Grupla'), run: () => ctx.get().groupThem(kin.map((t) => t.id)) });
}

export function groupsSlice(ctx: Context) {
  const { get, set, fail, holding } = ctx;
  return {
    groupThem(ids, name) {
      const before = get().tabs;
      const chosen = before.filter((t) => ids.includes(t.id) && !t.pinned);
      if (!chosen.length) return;
      const group = name ?? freshName(before, chosen[0]);
      set({ tabs: settle(before.map((t) => (chosen.includes(t) ? { ...t, group } : t))) });
      if (chosen.length < 2) return;
      const was = new Map(chosen.map((t) => [t.id, t.group]));
      get().showToast(tx('{0} sekme gruplandı: {1}', chosen.length, group), {
        label: tx('Geri al'),
        run: () => set((s) => ({ tabs: settle(s.tabs.map((t) => (was.has(t.id) && t.group === group ? { ...t, group: was.get(t.id) } : t))) })),
      });
    },

    ungroup(ids) {
      const was = new Map(get().tabs.filter((t) => ids.includes(t.id) && t.group).map((t) => [t.id, t.group]));
      set((s) => ({ tabs: settle(s.tabs.map((t) => (ids.includes(t.id) ? { ...t, group: undefined } : t))) }));
      if (was.size < 2) return;
      get().showToast(tx('{0} sekme gruptan çıkarıldı.', was.size), {
        label: tx('Geri al'),
        run: () => set((s) => ({ tabs: settle(s.tabs.map((t) => (was.has(t.id) && !t.group ? { ...t, group: was.get(t.id) } : t))) })),
      });
    },

    async archiveGroup(name) {
      const mine = (t: Tab) => t.group === name && !t.pinned && !t.isPrivate && !!t.url;
      const tabs = get().tabs.filter(mine);
      if (!tabs.length) return get().showToast(tx('Bu grupta saklanacak bir sekme yok.'));
      const held = holding();
      try {
        await bridge.capsuleSave(name, { saved_ms: 0, tabs: sessionOf(tabs), active: Math.max(0, tabs.findIndex((t) => t.id === get().activeTabId)), split: null });
      } catch (e) {
        return fail(e);
      }
      if (!held()) return;
      // Only what was kept is closed: a page opened meanwhile stays.
      get().closeTabs(tabs.map((t) => t.id));
      const back = get().offer;
      if (back) get().showToast(tx('“{0}” grubu Kayıtlı oturumlar’da; {1} sekme kapandı.', name, tabs.length), back);
    },

    renameGroup(from, to) {
      const name = to.trim().slice(0, MAX_GROUP_NAME);
      if (!name || name === from) return;
      if (groupNames(get().tabs).includes(name)) return get().showToast(tx('Bu adda bir grup zaten var.'));
      set((s) => ({ tabs: s.tabs.map((t) => (t.group === from ? { ...t, group: name } : t)) }));
    },
  } satisfies Partial<UIState>;
}
