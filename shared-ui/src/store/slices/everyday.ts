// What every browser does the same way: search in the page, print it, change its size, and say what closing would lose.
import { errorText } from '../../i18n';
import { bridge, toCmdError } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { unsaved } from '../../lib/unsaved';
import type { Context } from '../context';
import { activeTab } from '../model';
import type { UIState } from '../types';

export function everydaySlice({ get, set }: Context) {
  const onPage = async (run: (id: string) => Promise<void>) => {
    const tab = activeTab(get());
    if (!tab?.url || tab.error) return get().showToast(tx('Önce bir web sayfası açın.'));
    try {
      await run(tab.id);
    } catch (e) {
      const err = toCmdError(e);
      get().showToast(errorText(err.code, err.message));
    }
  };
  return {
    findInPage: () => onPage((id) => bridge.paneFind(id)),
    printPage: () => onPage((id) => bridge.panePrint(id)),
    zoomPage: (step) => onPage(async (id) => {
      const percent = await bridge.paneZoom(id, step);
      get().applyPaneEvent({ kind: 'zoom', id, percent, chosen: true });
    }),

    askClosing(downloads) {
      // The panic screen names nothing; it has already erased what there was.
      if (get().ghost) return void bridge.closeAnyway();
      // The locked window has no list any more, only the number the shell gives.
      const losses = get().phase === 'unlocked' ? unsaved() : [];
      if (get().mini) get().setMini(false);
      // Nothing would be lost: only the many open tabs are asked about.
      if (!losses.length && !downloads && get().phase === 'unlocked') return set({ closing: [] });
      set({ closing: losses.length ? losses : [tx('Süren veya kaydedilmemiş indirme: {0}', downloads)] });
    },

    stayOpen() {
      set({ closing: null });
      void bridge.closeStay().catch(() => {});
    },

    closeAnyway: () => void bridge.closeAnyway(),

    async keepAndClose() {
      try {
        for (const d of get().downloads.filter((x) => x.state === 'ready')) await bridge.downloadSave(d.id);
      } catch (e) {
        const err = toCmdError(e);
        get().stayOpen();
        get().showToast(errorText(err.code, err.message));
        return void get().refreshDownloads();
      }
      void bridge.closeAnyway();
    },
  } satisfies Partial<UIState>;
}
