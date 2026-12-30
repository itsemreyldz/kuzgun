// Everything the popup window shows. It knows nothing of tabs or the vault: it draws
// the payload it was opened with and reports a choice. Closing is the shell's job too
// (the window goes when focus leaves it); Escape just asks. The window is used again for the
// next menu: the shell says when to draw and when to take everything down.

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { part } from '../lib/part';
import { bridge } from '../lib/bridge';
import { loadLanguage } from '../lib/lang';
import { applyVaultTheme } from '../lib/theme';
import { useFit } from '../lib/useFit';
import type { PaletteRow } from '../lib/palette';
import type { MenuPayload, PopupContext } from '../lib/popupTypes';

const MenuKind = part(() => import('./kinds/MenuKind'));
const PaletteKind = part(() => import('./kinds/PaletteKind'));

declare global {
  interface Window {
    /** Called by the shell: the window has been opened again, for the menu `serial`. */
    __KZ_DRAW__?: (serial: number) => void;
    /** Called by the shell: the menu `serial` is over. */
    __KZ_EMPTY__?: (serial: number) => void;
  }
}

export default function PopupApp() {
  const [context, setContext] = useState<PopupContext | null>(null);
  const content = useRef<HTMLDivElement>(null);

  /** The menu this window is for right now; undefined until the first one is known, 0 between two. */
  const wanted = useRef<number | undefined>(undefined);

  useEffect(() => {
    let current = true;
    const draw = async () => {
      const c = await bridge.popupContext();
      await loadLanguage(c.lang);
      if (!current || (wanted.current ?? c.serial) !== c.serial) return;
      wanted.current = c.serial;
      if (c.theme) applyVaultTheme({ theme: c.theme, addons: { on: [], look: undefined } });
      setContext(c);
    };
    window.__KZ_DRAW__ = (serial) => {
      wanted.current = serial;
      void draw();
    };
    window.__KZ_EMPTY__ = (serial) => {
      wanted.current = 0;
      flushSync(() => setContext(null));
      // The first frame after this one has nothing in it; the one after that says that it was shown.
      requestAnimationFrame(() => requestAnimationFrame(() => void bridge.popupEmptied(serial)));
    };
    void draw();
    return () => {
      current = false;
      delete window.__KZ_DRAW__;
      delete window.__KZ_EMPTY__;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && wanted.current !== 0) void bridge.popupClose(wanted.current);
    };
    document.addEventListener('keydown', onKey);
    // Pressed before this listened: the shell's first script kept it.
    if ('__KZ_ESCAPED__' in window) void bridge.popupClose();
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useFit(content, bridge.popupFit, context);

  if (!context?.kind) return null;
  const { serial } = context;
  return (
    <div key={serial} ref={content} className="h-fit w-full">
        {context.kind === 'menu' && (
          <MenuKind payload={context.payload as MenuPayload} onChoose={(id) => void bridge.popupAction({ do: 'menu', id }, serial)} />
        )}
        {context.kind === 'palette' && (
          <PaletteKind rows={(context.payload as { rows: PaletteRow[] }).rows} onChoose={(id) => void bridge.popupAction({ do: 'palette', id }, serial)} />
        )}
    </div>
  );
}
