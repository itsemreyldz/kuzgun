// What the native pages report back.
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { isDockPane, isSidePane } from '../../lib/dock';
import { panes } from '../../lib/panes';
import { OPEN_RING_EVENT } from '../../lib/radial';
import { originOf } from '../../lib/permits';
import { titleFor } from '../../lib/url';
import { isHexColor } from '../../lib/color';
import { type UIState } from '../types';
import { HELD_BACK, newTabTitle, publicNetwork } from '../model';
import { dressPage, needsDressing, scheduleVisit } from '../effects';
import { type Context } from '../context';
import { sendElsewhere } from './placing';
import { peekHeard } from './peek';
import { smallHeard } from './small';
import { heardPlaying } from '../audioDebounce';

/** Pages whose frozen process the user asked to end: they load again when it is gone. */
const ending = new Set<string>();

/** The user chose to end the frozen page's process. */
export function endFrozenPage(id: string): void {
  ending.add(id);
  void bridge.paneEndRenderer(id)?.catch(() => ending.delete(id));
}

/** Whether two addresses are on the same site, so that what a page told about itself still holds. */
function sameSite(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

export function paneEventsSlice(ctx: Context) {
  const { set, get, patchTab, fail, forgetModes, settle } = ctx;
  return {
    applyPaneEvent(ev) {
      // Address and mark change in one step, whatever is on screen: the shell ignores
      // wishes older than the mark, so the old address must never travel with it.
      if (ev.kind === 'kept') patchTab(ev.id, (t) => ({ ...t, url: ev.url, title: t.url === ev.url ? t.title : titleFor(ev.url), kept: ev.mark }));
      if (get().ghost && ev.kind !== 'ghost') return;
      if (smallHeard(ctx, ev) || peekHeard(ctx, ev)) return;
      switch (ev.kind) {
        case 'kept':
        case 'location':
          if (ev.kind === 'location' && panes.outdated(ev.id, ev.url)) break;
          // The page moved on its own (link, redirect, script): follow it without re-navigating.
          patchTab(ev.id, (t) => (t.url === ev.url ? t : { ...t, url: ev.url, title: titleFor(ev.url), reading: false, error: null, tint: sameSite(t.url, ev.url) ? t.tint : null }));
          forgetModes(ev.id);
          scheduleVisit(ev.id);
          break;
        case 'tint':
          patchTab(ev.id, (t) => ({ ...t, tint: ev.color && isHexColor(ev.color) ? ev.color : null }));
          break;
        case 'zoom':
          patchTab(ev.id, (t) => ({ ...t, zoom: ev.percent === 100 ? undefined : ev.percent }));
          break;
        case 'title': {
          const title = ev.title.trim();
          if (!title) break;
          patchTab(ev.id, (t) => (t.title === title ? t : { ...t, title }));
          scheduleVisit(ev.id);
          break;
        }
        case 'blocked':
          set({ toast: tx('Kalkan engelledi: {0}', titleFor(ev.url)) });
          patchTab(ev.id, (t) =>
            ev.current
              ? { ...t, url: ev.current, title: titleFor(ev.current) }
              : { ...t, url: ev.url, title: titleFor(ev.url), error: { code: 'blocked', url: ev.url } },
          );
          break;
        case 'ring': {
          // Page coordinates → window coordinates, then open the ring there.
          const r = panes.rectOf(ev.id);
          window.dispatchEvent(new CustomEvent(OPEN_RING_EVENT, { detail: { x: (r?.x ?? 0) + ev.x, y: (r?.y ?? 0) + ev.y } }));
          break;
        }
        case 'ghost':
          void get().toggleGhost();
          break;
        case 'focus': {
          const { split, activeTabId } = get();
          if (split.enabled && ev.id !== activeTabId && (ev.id === split.left || ev.id === split.right)) get().selectTab(ev.id);
          break;
        }
        case 'shortcut':
          // Keyboard mode's tab keys move the keyboard from page to page themselves.
          if (ev.action !== 'tab_left' && ev.action !== 'tab_right') void bridge.shellFocus().catch(() => {});
          // Ctrl+W inside a pinned app closes its pane, not the tab behind it.
          if (ev.action === 'close_tab' && isDockPane(ev.id)) get().closeDock();
          else if (ev.action === 'next_tab' || ev.action === 'prev_tab') get().openSwitcher(ev.action === 'next_tab' ? 1 : -1, true);
          else get().runShortcut(ev.action);
          break;
        case 'open_tab': {
          const opener = get().tabs.find((t) => t.id === ev.id);
          // A link stays in its opener's container (a temporary one gets its own, still apart).
          if (opener) get().newTab({ url: ev.url, isPrivate: opener.isPrivate, after: opener.id, tag: opener.tag, from: opener.id, container: opener.container, ...(ev.behind ? { behind: 'awake' as const } : {}) });
          else if (isSidePane(ev.id)) get().newTab({ url: ev.url });
          break;
        }
        case 'loaded':
          // A finished load disproves a load error, never a warning: the page that was
          // typed away from can finish after the next address was already stopped.
          patchTab(ev.id, (t) => (t.error && !HELD_BACK.includes(t.error.code) ? { ...t, error: null } : t));
          forgetModes(ev.id);
          settle(ev.id);
          if (get().activeTabId === ev.id) void get().lookForFilm(ev.id);
          // The shell applies the saved light; a mode or the sunset may ask for more.
          if (needsDressing(ev.id)) dressPage(ev.id);
          // Loaded only for those who switched the price radar on.
          if (get().vault?.data.addons?.on.includes('prices')) void import('../../features/addons/priceLook').then((m) => m.lookAtPrice(ev.id));
          break;
        case 'gesture':
          if (ev.gesture === 'close') {
            if (isDockPane(ev.id)) get().closeDock();
            else if (!isSidePane(ev.id)) get().closeTab(ev.id);
          }
          else void bridge.paneHistory(ev.id, ev.gesture).catch(fail);
          break;
        case 'peek':
          // Nothing is fetched ahead of a click on a network anyone can listen to.
          if (publicNetwork(get())) break;
          // Many links have nothing to preview; that is not worth a message.
          void bridge.linkPreview(ev.id, ev.url, ev.x, ev.y).catch(() => {});
          break;
        case 'swapped':
          set({
            toast: ev.held
              ? tx('Bir program kopyaladığınız ödeme adresini değiştirmeye çalıştı. Doğru adres panoya geri kondu; bilgisayarınızı taratın.')
              : tx('Panodaki ödeme adresi sizin kopyaladığınız değil; bir program sürekli değiştiriyor. Yapıştırmayın, bilgisayarı taratın.'),
          });
          break;
        case 'word':
          if (get().vault?.data.settings.dictionary) void import('../../lib/aiSession').then((ai) => ai.defineWord(ev));
          break;
        case 'menu':
          if (ev.action === 'basket') {
            get().addToBasket([ev.value]);
            set({ toast: tx('Sepete eklendi.') });
          } else if (ev.action === 'glance') get().openPeek(ev.id, ev.value);
          else if (ev.action === 'clean') void get().copyClean(ev.value);
          else {
            void get().hideElement(ev.id);
          }
          break;
        case 'asked': {
          const wish = { origin: originOf(ev.url), what: ev.what };
          set((s) => {
            const known = s.asked[ev.id] ?? [];
            return known.some((k) => k.origin === wish.origin && k.what === wish.what) ? {} : { asked: { ...s.asked, [ev.id]: [...known, wish].slice(-8) } };
          });
          break;
        }
        case 'media':
          set((s) => {
            const known = s.mediaPages[ev.id] ?? [];
            return known.includes(ev.url) ? {} : { mediaPages: { ...s.mediaPages, [ev.id]: [...known, ev.url].slice(-20) } };
          });
          break;
        case 'film': {
          // Kept with the address the page gave: the tab may already be on its way to another one.
          if (get().tabs.some((t) => t.id === ev.id)) set((s) => ({ films: { ...s.films, [ev.id]: ev.url } }));
          break;
        }
        case 'player_home':
          if (!get().tabs.some((t) => t.id === ev.id)) break;
          get().selectTab(ev.id);
          void bridge.mainWindowForward().catch(() => {});
          break;
        case 'crashed': {
          // A page the user chose to end comes back at once; anything else waits for a choice.
          const asked = ending.delete(ev.id);
          if (!get().tabs.some((t) => t.id === ev.id)) break;
          if (asked && !ev.frozen && !ev.gone) {
            patchTab(ev.id, (t) => ({ ...t, error: null }));
            void bridge.paneHistory(ev.id, 'reload').catch(fail);
          } else {
            patchTab(ev.id, (t) => ({ ...t, error: { code: ev.frozen ? 'frozen' : 'crashed', url: t.url, ...(ev.gone ? { gone: true as const } : {}) } }));
          }
          break;
        }
        case 'load_error':
          patchTab(ev.id, (t) => ({ ...t, error: { code: ev.code, url: ev.url } }));
          break;
        case 'lookalike':
          patchTab(ev.id, (t) => ({
            ...t,
            url: ev.url,
            title: titleFor(ev.url),
            error: { code: 'lookalike', url: ev.url, shown: ev.shown, imitates: ev.imitates },
          }));
          break;
        case 'focus_held':
          patchTab(ev.id, (t) => ({ ...t, url: ev.url, title: titleFor(ev.url), error: { code: 'focus', url: ev.url } }));
          break;
        case 'elsewhere': {
          const tab = get().tabs.find((t) => t.id === ev.id);
          if (!tab) break;
          // The page did not leave: the tab says again what it shows, or is blank as before.
          patchTab(ev.id, (t) => (ev.current ? { ...t, url: ev.current, title: t.url === ev.current ? t.title : titleFor(ev.current), error: null } : { ...t, url: '', title: newTabTitle(), error: null }));
          const sent = sendElsewhere(ctx, { ...tab, url: ev.url, back: ev.id });
          if (!sent) void get().stayHere(ev.id, ev.url);
          else if (!ev.current && get().tabs.some((t) => t.id === ev.id)) get().closeTab(ev.id);
          break;
        }
        case 'insecure':
          patchTab(ev.id, (t) => ({ ...t, url: ev.url, title: titleFor(ev.url), error: { code: 'insecure', url: ev.url } }));
          break;
        case 'audio':
          // Only KUZGUN mutes a page, so the engine's `muted` just echoes an order of
          // ours (a tab's own choice, or a silent mode) and is not taken as a choice.
          patchTab(ev.id, (t) => (t.playing === ev.playing ? t : { ...t, playing: ev.playing }));
          heardPlaying(ev.id, ev.playing);
          break;
        case 'fullscreen':
          // Only the page in front may take the window; the rest of the interface steps aside.
          if (ev.on) {
            if (get().activeTabId !== ev.id || get().fullscreen === ev.id) break;
            set({ fullscreen: ev.id });
            void bridge.windowFullscreen(true)?.catch(() => {});
          } else if (get().fullscreen === ev.id) {
            set({ fullscreen: null });
            void bridge.windowFullscreen(false)?.catch(() => {});
          }
          break;
        case 'local_link':
          set({ toast: tx('Yalnız sizin açtığınız dosya gösterilir; bağlantıdaki dosya açılmadı.') });
          break;
        case 'refused':
          set({ toast: tx('Tehlikeli dosya engellendi: "{0}" belge gibi görünen bir program.', ev.file_name) });
          break;
      }
    },
  } satisfies Partial<UIState>;
}
