// Small pictures of tabs for the Ctrl+Tab grid. Memory only, never for private
// tabs, dropped with the tab, on lock and when the session is cleared.

import { bridge } from './bridge';
import { pngBlob, toCover } from './cover';
import { panes } from './panes';

const pictures = new Map<string, string>();
/** Goes up on every clear, so a picture still being taken is thrown away. */
let generation = 0;

export const thumbs = {
  get: (id: string): string | undefined => pictures.get(id),

  /** Picture the page of `id` as it is on screen now; quietly does nothing if it cannot. */
  async capture(id: string): Promise<void> {
    if (!panes.shows(id)) return;
    const taken = generation;
    try {
      const picture = await toCover(pngBlob(await bridge.paneScreenshot(id, false)));
      if (taken === generation) pictures.set(id, picture);
    } catch {
      // A tab without a picture is shown by its name.
    }
  },

  forget(id: string): void {
    pictures.delete(id);
  },

  clear(): void {
    generation += 1;
    pictures.clear();
  },
};
