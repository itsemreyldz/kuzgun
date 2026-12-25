// A page is a native view drawn above the interface. To show something over it
// for a moment, its picture is put where it was and the view is hidden. The
// pictures live only as long as that moment.

import { create } from 'zustand';
import { bridge } from './bridge';
import { isNativeShell } from './nativeShell';
import { installCoverer, panes } from './panes';

/** Pane id → picture standing in for it. */
export const useFrozen = create<Record<string, string>>(() => ({}));

let generation = 0;

/**
 * Stand pictures in for the pages `ids` and hide the pages. False when a page
 * cannot be pictured (or something else covers them), and nothing is changed.
 */
export async function freeze(ids: string[]): Promise<boolean> {
  const mine = ++generation;
  const shown = ids.filter((id) => panes.shows(id));
  if (shown.length < ids.filter((id) => panes.rectOf(id)).length) return false;
  try {
    const eligible = shown.filter(panes.allowsThumbnail);
    const pictures = await Promise.all(eligible.map(async (id) => [id, `data:image/png;base64,${await bridge.paneScreenshot(id, false)}`] as const));
    if (mine !== generation) return false;
    useFrozen.setState(Object.fromEntries(pictures.filter(([id]) => panes.allowsThumbnail(id))), true);
  } catch {
    return false;
  }
  panes.suspend('freeze', true);
  return true;
}

/** Bring the pages back; the pictures go a moment later, once the pages have painted over them. */
export function thaw(): void {
  const mine = ++generation;
  panes.suspend('freeze', false);
  setTimeout(() => {
    if (mine === generation) useFrozen.setState({}, true);
  }, 120);
}

// Anything drawn over the pages (a dialog, a card, the tab switcher) is covered the same way:
// the page is pictured and stays in view; the plain hiding is only the fallback.
const covers = new Set<string>();
/** The picture an earlier cover is waiting for: hiding the page before it is taken would leave a blank hole. */
let taking: Promise<unknown> | null = null;
installCoverer((reason) => {
  if (!isNativeShell()) {
    panes.suspend(reason, true);
    return () => panes.suspend(reason, false);
  }
  let lifted = false;
  const ids = panes.placed().filter((id) => panes.shows(id));
  covers.add(reason);
  if (covers.size === 1 && ids.length > 0) {
    const picture = freeze(ids).then((pictured) => {
      if (taking === picture) taking = null;
      if (!pictured && !lifted) panes.suspend(reason, true);
    });
    taking = picture;
  } else if (taking) {
    void taking.then(() => {
      if (!lifted) panes.suspend(reason, true);
    });
  } else {
    // Already pictured by an earlier cover, or nothing on screen to picture.
    panes.suspend(reason, true);
  }
  return () => {
    lifted = true;
    covers.delete(reason);
    panes.suspend(reason, false);
    if (covers.size === 0) thaw();
  };
});
