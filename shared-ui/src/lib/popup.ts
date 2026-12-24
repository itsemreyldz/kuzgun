// The main window's side of the popup: ask for one, hear what was chosen.

import { bridge } from './bridge';
import { isNativeShell } from './nativeShell';
import type { PopupAction, PopupAnchor, PopupKind } from './popupTypes';

type Place = PopupAnchor | { x: number; y: number } | Element;

const box = (at: Place): PopupAnchor => {
  if (typeof Element !== 'undefined' && at instanceof Element) {
    const r = at.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  const p = at as Partial<PopupAnchor> & { x: number; y: number };
  return { x: p.x, y: p.y, w: p.w ?? 0, h: p.h ?? 0 };
};

export const popup = {
  /** Whether menus can float above the pages (the native shell only). */
  available: isNativeShell,

  /** The serial of this popup, or null when it was not opened (the click that closed it). */
  open(kind: PopupKind, at: Place, payload: unknown): Promise<number | null> {
    return bridge.popupOpen(kind, box(at), payload);
  },

  close(serial: number): Promise<void> {
    return bridge.popupClose(serial);
  },

  /** Hear a choice made in a popup. Returns the way to stop listening. */
  async onAction(cb: (action: PopupAction) => void): Promise<() => void> {
    return bridge.onPopupAction((a) => cb(a as PopupAction));
  },

  /** Hear a popup go away, chosen from or not. */
  async onClosed(cb: (serial: number) => void): Promise<() => void> {
    return bridge.onPopupClosed(cb);
  },
};
