// The toolbar's own colours with a faint tone in them: of the page, the wallpaper or the work space (see lib/tint.ts).

import { useMemo, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { useLook } from '../features/workspaces/useLook';
import { isHexColor, oklchHex } from '../lib/color';
import { spaceTone } from '../lib/spaces';
import { muted, TINT_MAX, tintedSurfaces, TONE_MAX, type Palette } from '../lib/tint';
import { wallpaperHue } from '../lib/wallpapers';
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

const variables = (p: Pick<Palette, 'bg' | 'surface' | 'raised'>) => ({ '--kz-bg': p.bg, '--kz-surface': p.surface, '--kz-raised': p.raised }) as CSSProperties;

/** The colour the toolbar leans towards, and whether a site chose it. */
function useTone(): { colour: string | null; most: number } {
  const theme = useLook();
  const page = useUI((s) => activeTab(s)?.tint ?? null);
  const space = useUI((s) => s.space);
  const own = useUI((s) => s.vault?.data.settings.workspaces[s.space]?.accent);
  if (!theme || theme.site_tint === false) return { colour: null, most: 0 };
  if (theme.tone === 'wallpaper') {
    const hue = wallpaperHue(theme.wallpaper);
    return { colour: hue === null ? null : oklchHex(0.62, 0.09, hue), most: TONE_MAX };
  }
  if (theme.tone === 'space') return { colour: own && isHexColor(own) ? muted(own) : spaceTone(space), most: TONE_MAX };
  return { colour: page && isHexColor(page) ? muted(page) : null, most: TINT_MAX };
}

/**
 * Inline variables for the toolbar, and the plain ones for what must not take a colour from anybody:
 * the address, the shield and the permissions beside it.
 */
export function useSiteTint(): { chrome: CSSProperties; trusted: CSSProperties } | undefined {
  const { colour: tint, most } = useTone();
  const look = useSyncExternalStore(watchTheme, themeKey);
  return useMemo(() => {
    if (!tint) return undefined;
    const plain = currentPalette();
    const mixed = tintedSurfaces(plain, tint, most);
    return mixed.share === 0 ? undefined : { chrome: variables(mixed), trusted: variables(plain) };
    // `look` is not read: it is what makes the palette above current again after a theme change.
  }, [tint, most, look]);
}
