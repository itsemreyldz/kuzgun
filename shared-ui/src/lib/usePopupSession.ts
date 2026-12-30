// One popup's life as seen from the main window: listen, open, hear a choice or the
// closing, and take the window away if the opener is removed while it is up.

import { useEffect, useRef } from 'react';
import { errorText } from '../i18n';
import { useUI } from '../store';
import { toCmdError } from './bridge';
import { popup } from './popup';
import type { PopupAction, PopupAnchor, PopupKind } from './popupTypes';

export interface PopupSession {
  kind: PopupKind;
  anchor: PopupAnchor;
  /** What the popup draws. Made once, when it opens (it may wait for something). */
  payload: () => unknown | Promise<unknown>;
  /** A choice came back. Return `true` when it ends the popup (a slider moving does not). */
  onAction: (action: PopupAction) => boolean;
  /** The popup is over, by a choice or not. */
  onEnd: () => void;
}

let up = 0;
/**
 * Whether a menu of ours is up. It is a window of its own and has the keyboard, so `document.hasFocus()` says no
 * although KUZGUN is still what the user looks at. When they turn to another program the menu closes.
 */
export const menuUp = (): boolean => up > 0;

export function usePopupSession(session: PopupSession): void {
  // Handlers of the render that opened it are used for the whole life: a popup is made once.
  const latest = useRef(session);
  latest.current = session;

  useEffect(() => {
    let live = true;
    let finished = false;
    let mine: number | null = null;
    let counted = true;
    up++;
    const over = () => {
      if (counted) up--;
      counted = false;
    };
    const earlyClosures = new Set<number>();
    const stops: Array<() => void> = [];

    const unsubscribe = () => {
      window.removeEventListener('keydown', escape, true);
      stops.splice(0).forEach((stop) => stop());
    };
    // The popup is a window of its own and gets the keyboard a moment after the press that asked for it.
    // Escape in that moment comes here, and means the menu.
    let gaveUp = false;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !live || finished) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      gaveUp = true;
      if (mine !== null) void popup.close(mine).catch(report);
      done();
    };
    window.addEventListener('keydown', escape, true);
    const report = (error: unknown) => {
      const err = toCmdError(error);
      useUI.getState().showToast(errorText(err.code, err.message));
    };
    const done = () => {
      if (!live || finished) return;
      finished = true;
      over();
      unsubscribe();
      latest.current.onEnd();
    };

    void (async () => {
      const payload = await latest.current.payload();
      if (!live || finished) return;
      // Retain each subscription immediately, including when the next one fails.
      stops.push(await popup.onAction((a) => {
        if (live && !finished && latest.current.onAction(a)) done();
      }));
      if (!live || finished) return unsubscribe();
      stops.push(await popup.onClosed((serial) => {
        // Focus loss can close the native window before popup_open returns.
        if (mine === null) earlyClosures.add(serial);
        else if (serial === mine) done();
      }));
      if (!live || finished) return unsubscribe();
      mine = await popup.open(latest.current.kind, latest.current.anchor, payload);
      if (mine === null || earlyClosures.has(mine)) done();
      else if (gaveUp || (!live && !finished)) await popup.close(mine);
    })().catch((error) => {
      unsubscribe();
      if (live && !finished) {
        report(error);
        done();
      }
    });

    return () => {
      live = false;
      over();
      unsubscribe();
      if (mine !== null && !finished) void popup.close(mine).catch(report);
    };
  }, []);
}
