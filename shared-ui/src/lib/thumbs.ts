// Small pictures of tabs for the Ctrl+Tab grid. Memory only, never for private
// tabs, dropped with the tab, on lock and when the session is cleared.

import { bridge } from './bridge';
import { pngBlob, toCover } from './cover';
import { panes } from './panes';

const pictures = new Map<string, string>();
// Only the newest in-flight capture of an open tab can publish its image.
const captures = new Map<string, symbol>();

export const thumbs = {
  get: (id: string): string | undefined => pictures.get(id),

  /** Picture the page of `id` as it is on screen now; quietly does nothing if it cannot. */
  async capture(id: string): Promise<void> {
    if (!panes.shows(id) || !panes.allowsThumbnail(id)) return;
    const request = Symbol();
    captures.set(id, request);
    try {
      const screenshot = await bridge.paneScreenshot(id, false);
      if (captures.get(id) !== request || !panes.allowsThumbnail(id)) return;
      const picture = await toCover(pngBlob(screenshot));
      if (captures.get(id) === request && panes.allowsThumbnail(id)) pictures.set(id, picture);
    } catch {
      // A tab without a picture is shown by its name.
    } finally {
      if (captures.get(id) === request) captures.delete(id);
    }
  },

  forget(id: string): void {
    captures.delete(id);
    pictures.delete(id);
  },

  clear(): void {
    captures.clear();
    pictures.clear();
  },
};
