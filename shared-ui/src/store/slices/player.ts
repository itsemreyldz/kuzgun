// The small player: a video of the page in front, in a window of its own above the others.
import { errorText } from '../../i18n';
import { bridge, toCmdError } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import type { Context } from '../context';
import { activeTab, isLive } from '../model';
import type { UIState } from '../types';

export function playerSlice({ get, set }: Context) {
  /** The page as it was when it was asked; null once the user is elsewhere. */
  const still = (id: string, url: string) => {
    const s = get();
    return s.phase === 'unlocked' && !s.ghost && s.tabs.some((t) => t.id === id && t.url === url);
  };
  return {
    async lookForFilm(id) {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab || !isLive(tab) || tab.suspended || tab.error || !/^https?:/.test(tab.url) || get().films[id] === tab.url) return;
      const answer = await bridge.panePlayer(id, null, true).catch(() => null);
      // While a page is being left, it is still the old one that answers.
      const url = answer?.url;
      if (answer?.state === 'ready' && url && still(id, url)) set((s) => ({ films: { ...s.films, [id]: url } }));
    },

    async pressPlayer(id, film) {
      const tab = id ? get().tabs.find((t) => t.id === id) : activeTab(get());
      const say = get().showToast;
      if (!tab || !/^https?:/.test(tab.url) || tab.error) return say(tx('Önce bir web sayfası açın.'));
      set({ filmChoice: null });
      try {
        const answer = await bridge.panePlayer(tab.id, film ?? null);
        if (!still(tab.id, tab.url)) {
          // Locked, hidden or gone meanwhile: nothing of the page stays on the screen.
          if (answer.state === 'on') void bridge.paneFloat(tab.id, 'end').catch(() => {});
          return;
        }
        if (answer.state === 'many') {
          if (get().activeTabId === tab.id) set((s) => ({ films: { ...s.films, [tab.id]: tab.url }, filmChoice: { id: tab.id, url: tab.url, films: answer.films ?? [] } }));
        } else if (answer.state === 'refused') say(tx('Bu video küçük oynatıcıya alınamıyor: sayfa izin vermiyor.'));
        else if (answer.state === 'waiting') say(tx('Video henüz yüklenmedi. Başlatıp yeniden deneyin.'));
        else if (answer.state === 'gone') say(tx('Bu video artık sayfada değil.'));
        else if (answer.state === 'embedded') say(tx('Bu sayfada KUZGUN’un ulaşabildiği bir video yok. Video başka bir siteden gömülüyse kendi sayfasında açın.'));
        else if (answer.state === 'none') say(tx('Bu sayfada video yok.'));
      } catch (e) {
        const err = toCmdError(e);
        say(errorText(err.code, err.message));
      }
    },

    setFilmChoice: (filmChoice) => set({ filmChoice }),
  } satisfies Partial<UIState>;
}
