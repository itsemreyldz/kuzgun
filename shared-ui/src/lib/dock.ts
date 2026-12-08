// The pane of a pinned web app has its own id, outside the tab strip.

/** Stable for one address (FNV-1a), so reopening finds the same page. */
export function dockPaneId(url: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) hash = Math.imul(hash ^ url.charCodeAt(i), 0x01000193) >>> 0;
  return `dock-${hash.toString(16)}`;
}

export const isDockPane = (id: string): boolean => id.startsWith('dock-');

/** The page of a web card on a board. */
export const cardPaneId = (card: string): string => `card-${card}`;

/** A page that belongs to no tab: a pinned app or a board card. */
export const isSidePane = (id: string): boolean => isDockPane(id) || id.startsWith('card-');
