// The command palette (Ctrl+K). In the desktop shell it floats in the popup window, so the
// page behind it stays on screen; elsewhere it is drawn inside the window.

import { useRef } from 'react';
import { bridge } from '../lib/bridge';
import { mark } from '../lib/lang';
import type { PaletteRow } from '../lib/palette';
import { popup } from '../lib/popup';
import { usePopupSession } from '../lib/usePopupSession';
import { useUI } from '../store';
import { CommandPaletteInPage, paletteItems, type PaletteItem } from './CommandPalette';

const WIDTH = 640;

function PopupPalette() {
  // What each row does, kept here; the popup only gets what it needs to draw them.
  const runs = useRef(new Map<string, () => void>()).current;
  usePopupSession({
    kind: 'palette',
    anchor: { x: (window.innerWidth - WIDTH) / 2, y: 72, w: 0, h: 0 },
    payload: async () => {
      const items: PaletteItem[] = paletteItems();
      // Saved logins by name only; secrets stay in the core.
      const found = await bridge.passwordsList('').catch(() => []);
      for (const m of found) {
        items.push({ id: `login:${m.id}`, group: mark('Kasa'), title: m.title || m.url, detail: m.username, run: () => useUI.getState().setPanel('passwords') });
      }
      for (const i of items) runs.set(i.id, i.run);
      const rows: PaletteRow[] = items.map(({ id, group, title, detail, keys }) => ({ id, group, title, ...(detail ? { detail } : {}), ...(keys ? { keys } : {}) }));
      return { rows };
    },
    onAction: (a) => {
      if (a.do !== 'palette') return false;
      useUI.getState().setPalette(false);
      runs.get(a.id)?.();
      return true;
    },
    onEnd: () => useUI.getState().setPalette(false),
  });
  return null;
}

export function CommandPalette() {
  return popup.available() ? <PopupPalette /> : <CommandPaletteInPage />;
}
