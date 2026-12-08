// While the price radar is on: one look at each page that finishes loading, a
// moment later, because shops often write the price after the page.

import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { useUI } from '../../store';

const SETTLE_MS = 2000;
const waiting = new Map<string, ReturnType<typeof setTimeout>>();

export function lookAtPrice(id: string): void {
  clearTimeout(waiting.get(id));
  waiting.set(
    id,
    setTimeout(() => {
      waiting.delete(id);
      const state = useUI.getState();
      const tab = state.tabs.find((t) => t.id === id);
      // A price history is a history: none for private tabs or with history off.
      if (!tab || tab.isPrivate || !/^https?:/.test(tab.url) || state.vault?.data.settings.save_history === false) return;
      void bridge.addonPriceLook(id).then(
        (found) => {
          if (found && (found.verdict.kind === 'inflated' || found.verdict.kind === 'not_lowest')) {
            useUI.getState().showToast(tx('Bu indirim göründüğü gibi olmayabilir. Ayrıntı: Yerleşik eklentiler.'));
          }
        },
        () => {},
      );
    }, SETTLE_MS),
  );
}
