// A link looked at above its page: same account, same tunnel, gone without a trace unless it is kept.
import { tx } from '../../lib/lang';
import type { PaneEvent } from '../../lib/types';
import { titleFor } from '../../lib/url';
import { bridge } from '../../lib/bridge';
import { type Context } from '../context';
import { scheduleVisit } from '../effects';
import { makeTab, newId, pinnedFirst } from '../model';
import { type Peek, type UIState } from '../types';
import { sendElsewhere } from './placing';

/** The preview's own news. True when nothing else needs to hear it. */
export function peekHeard(ctx: Context, ev: PaneEvent): boolean {
  const { get, set } = ctx;
  const peek = get().peek;
  if (!peek || !('id' in ev) || ev.id !== peek.id) return ev.kind === 'escape';
  const change = (next: Partial<Peek>) => set((s) => (s.peek ? { peek: { ...s.peek, ...next } } : {}));
  switch (ev.kind) {
    case 'location':
    case 'kept':
      change({ url: ev.url, title: peek.url === ev.url ? peek.title : titleFor(ev.url), failed: false });
      return true;
    case 'title':
      if (ev.title.trim()) change({ title: ev.title.trim() });
      return true;
    case 'loaded':
    case 'focus':
    case 'tint':
      return true;
    case 'blocked':
      // Something the page asked for; the page itself is still there.
      if (ev.current) return false;
      change({ failed: true });
      return true;
    case 'load_error':
    case 'lookalike':
    case 'insecure':
    case 'focus_held':
      // The tab has the full warning and its choices; the preview only says that there is one.
      change({ url: ev.url, title: titleFor(ev.url), failed: true });
      return true;
    case 'crashed':
      change({ failed: true });
      return true;
    case 'elsewhere': {
      const { from, isPrivate, container, tunnel } = peek;
      get().closePeek();
      sendElsewhere(ctx, { url: ev.url, isPrivate, container, tunnel, from: from ?? undefined, after: from ?? undefined });
      return true;
    }
    case 'open_tab': {
      const { from, isPrivate, container, tunnel } = peek;
      get().closePeek();
      get().newTab({ url: ev.url, isPrivate, container, tunnel, from: from ?? undefined, after: from ?? undefined });
      return true;
    }
    case 'escape':
      get().closePeek();
      return true;
    case 'gesture':
      if (ev.gesture !== 'close') return false;
      get().closePeek();
      return true;
    case 'shortcut':
      if (ev.action !== 'close_tab') return false;
      get().closePeek();
      return true;
    case 'fullscreen':
      // A film has no place in a preview: it goes on in a tab.
      if (ev.on) get().keepPeek();
      return false;
    default:
      return false;
  }
}

export function peekSlice(ctx: Context) {
  const { get, set, withDefaults } = ctx;
  return {
    openPeek(from, url) {
      const s = get();
      if (!/^https?:/i.test(url)) return;
      // From inside a preview the next link replaces it.
      const above = s.peek?.id === from ? s.peek : null;
      const opener = s.tabs.find((t) => t.id === (above ? above.from : from));
      const { isPrivate = false, container, tunnel } = above ?? opener ?? {};
      const back = opener?.id;
      if (above) set({ peek: null });
      if (sendElsewhere(ctx, { url, isPrivate, container, tunnel, from: back, after: back })) return;
      set({ peek: { id: `peek-${newId()}`, from: back ?? null, url, title: titleFor(url), isPrivate, ...(container ? { container } : {}), ...(tunnel ? { tunnel } : {}), failed: false } });
    },

    closePeek() {
      const peek = get().peek;
      if (!peek) return;
      set({ peek: null });
      // The keyboard goes back to the page the link was in.
      if (peek.from && peek.from === get().activeTabId) void bridge.paneFocus(peek.from).catch(() => {});
    },

    keepPeek(split = false) {
      const peek = get().peek;
      if (!peek) return;
      const { id, url, title, isPrivate, container, tunnel, from } = peek;
      // The same id: the shell sees one page that only moved.
      const tab = { ...withDefaults(makeTab({ id, url, title, isPrivate })), ...(container ? { container } : {}), ...(tunnel ? { tunnel } : {}), ...(from ? { from } : {}) };
      set((s) => {
        const tabs = [...s.tabs];
        const after = tabs.findIndex((t) => t.id === from);
        tabs.splice(after >= 0 ? after + 1 : tabs.length, 0, tab);
        return { peek: null, tabs: pinnedFirst(tabs) };
      });
      if (split && from) get().splitWith(id, 'right');
      else get().selectTab(id);
      if (peek.failed) void get().navigate(id, url);
      else scheduleVisit(id);
      get().showToast(split ? tx('Önizleme yan yana açıldı.') : tx('Önizleme sekme oldu.'));
    },
  } satisfies Partial<UIState>;
}
