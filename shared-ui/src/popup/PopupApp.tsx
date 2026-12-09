// Everything the popup window shows. It knows nothing of tabs or the vault: it draws
// the payload it was opened with and reports a choice. Closing is the shell's job too
// (the window goes when focus leaves it); Escape just asks.

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { bridge } from '../lib/bridge';
import { loadLanguage } from '../lib/lang';
import { applyVaultTheme } from '../lib/theme';
import type { PaletteRow } from '../lib/palette';
import type { MenuPayload, PopupContext } from '../lib/popupTypes';

const MenuKind = lazy(() => import('./kinds/MenuKind'));
const PaletteKind = lazy(() => import('./kinds/PaletteKind'));

export default function PopupApp() {
  const [context, setContext] = useState<PopupContext | null>(null);
  const content = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    void bridge.popupContext().then(async (c) => {
      await loadLanguage(c.lang);
      if (c.theme) applyVaultTheme({ theme: c.theme, addons: { on: [], look: undefined } });
      if (current) setContext(c);
    });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void bridge.popupClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // The window is made as tall as what it holds, now and whenever that changes (a second level opens).
  useEffect(() => {
    const el = content.current;
    if (!el) return;
    let last = 0;
    const fit = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height > 0 && height !== last) {
        last = height;
        void bridge.popupFit(height);
      }
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [context]);

  if (!context?.kind) return null;
  return (
    <div ref={content} className="h-fit w-full">
      <Suspense fallback={null}>
        {context.kind === 'menu' && (
          <MenuKind payload={context.payload as MenuPayload} onChoose={(id) => void bridge.popupAction({ do: 'menu', id })} />
        )}
        {context.kind === 'palette' && (
          <PaletteKind rows={(context.payload as { rows: PaletteRow[] }).rows} onChoose={(id) => void bridge.popupAction({ do: 'palette', id })} />
        )}
      </Suspense>
    </div>
  );
}
