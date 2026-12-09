// One popup's life as seen from the main window: listen, open, hear a choice or the
// closing, and take the window away if the opener is removed while it is up.

import { useEffect, useRef } from 'react';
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

export function usePopupSession(session: PopupSession): void {
  // Handlers of the render that opened it are used for the whole life: a popup is made once.
  const latest = useRef(session);
  latest.current = session;

  useEffect(() => {
    let live = true;
    let finished = false;
    let mine: number | null = null;
    const stops: Array<() => void> = [];

    const done = () => {
      finished = true;
      latest.current.onEnd();
    };

    void (async () => {
      const payload = await latest.current.payload();
      // Listening starts before the popup does, so nothing it says is missed.
      stops.push(
        await popup.onAction((a) => {
          if (latest.current.onAction(a)) done();
        }),
        await popup.onClosed((serial) => {
          if (serial === mine) done();
        }),
      );
      if (!live) return stops.forEach((stop) => stop());
      mine = await popup.open(latest.current.kind, latest.current.anchor, payload);
      // Refused: the click that closed the last one. Nothing opened, so nothing to wait for.
      if (mine === null) done();
    })();

    return () => {
      live = false;
      stops.forEach((stop) => stop());
      // Taken out of the page while open (not by a choice): the window goes too.
      if (mine !== null && !finished) void popup.close();
    };
  }, []);
}
