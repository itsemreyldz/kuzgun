// The toolbar's own colours with a little of the page's colour in them (see lib/tint.ts).

import { useMemo, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { isHexColor } from '../lib/color';
import { tintedSurfaces, type Palette } from '../lib/tint';
import { useUI } from '../store';
import { activeTab } from '../store/model';

/** What the page is drawn with now: the attributes applyTheme writes on <html> (no timer, no polling). */
function watchTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode', 'data-theme', 'style'] });
  return () => observer.disconnect();
}

const themeKey = (): string => {
  const root = document.documentElement;
  return `${root.dataset.mode}|${root.dataset.theme}|${root.getAttribute('style')}`;
};

/** The colours as the stylesheet defines them now; a variable that is not a plain hex falls back to Obsidian's. */
function currentPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => {
    const value = css.getPropertyValue(name).trim();
    return isHexColor(value) ? value.toLowerCase() : fallback;
  };
  return {
    bg: read('--kz-bg', '#09090b'),
    surface: read('--kz-surface', '#0d0e12'),
    raised: read('--kz-raised', '#15161c'),
    ink: read('--kz-ink', '#ececef'),
    faint: read('--kz-faint', '#85858f'),
  };
}

/** Inline variables for the toolbar of the tab on screen: its page's colour mixed into the surfaces, or nothing. */
export function useSiteTint(): CSSProperties | undefined {
  const tint = useUI((s) => (s.vault?.data.theme.site_tint === false ? null : (activeTab(s)?.tint ?? null)));
  const look = useSyncExternalStore(watchTheme, themeKey);
  return useMemo(() => {
    if (!tint) return undefined;
    const mixed = tintedSurfaces(currentPalette(), tint);
    if (mixed.share === 0) return undefined;
    return { '--kz-bg': mixed.bg, '--kz-surface': mixed.surface, '--kz-raised': mixed.raised } as CSSProperties;
    // `look` is not read: it is what makes the palette above current again after a theme change.
  }, [tint, look]);
}
