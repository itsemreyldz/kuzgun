import type { Theme, ThemeMode, VaultData } from './types';
import { isHexColor, legibleOn, readableOn } from './color';
import { faintOf, paletteOf, RESTING_HUE, surfacesOf, type Palette } from './themes';
import { NO_ATMOSPHERE } from './atmosphere';
import { NO_WALLPAPER, wallpaperHue } from './wallpapers';
import { motionNow, motionOf, NO_MOVES } from './moves';

/** The colours of an installed theme package, when one is in use. */
type Look = NonNullable<NonNullable<VaultData['addons']>['look']>;

let look: Look | null = null;

/** What a new vault wears (`Theme::default` in core-vault/src/migrator/theme.rs). */
export const DEFAULT_THEME: Theme = {
  preset: 'midnight',
  light_preset: 'porcelain',
  mode: 'system',
  accent_auto: true,
  accent: '#394BA8',
  ghost_accent: '#E11D48',
  glass_opacity: 0.92,
  glass_blur: 24,
  site_tint: true,
  tone: 'site',
  motion: 'balanced',
  moves: NO_MOVES,
  density: 'balanced',
  corners: 'soft',
  text_size: 100,
  wallpaper: { ...NO_WALLPAPER, id: 'lykia' },
  atmosphere: NO_ATMOSPHERE,
};

const lightQuery = (): MediaQueryList => window.matchMedia('(prefers-color-scheme: light)');

/** What a mode looks like right now. */
export function resolvedMode(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light') return 'light';
  if (mode === 'system') return lightQuery().matches ? 'light' : 'dark';
  return 'dark';
}

/** The one listener that follows the system while the mode is "system"; nothing runs otherwise. */
let following: { query: MediaQueryList; onChange: () => void } | null = null;
let lastTheme: { theme: Theme; root: HTMLElement } | null = null;

function follow(on: boolean): void {
  if (!on) {
    following?.query.removeEventListener('change', following.onChange);
    following = null;
    return;
  }
  if (following) return;
  const query = lightQuery();
  const onChange = () => lastTheme && applyTheme(lastTheme.theme, lastTheme.root);
  query.addEventListener('change', onChange);
  following = { query, onChange };
}

/** Who is told which look is on screen (the main window tells the native shell). */
/** `look`: the palettes of both sides and their grounds, the way the shell keeps them for the next start. */
type Shown = { mode: ThemeMode; light: boolean; look: string };
let announce: ((shown: Shown) => void) | null = null;
let announced = '';

export function announceTheme(to: typeof announce): void {
  announce = to;
  announced = '';
}

/** Whether things are to stand still: by choice, for a game, or because the system asks. */
export const calm = (root: HTMLElement = document.documentElement) =>
  root.dataset.effects === 'off' || root.dataset.motion === 'off' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

/** The side a dissolve that has not painted yet is going to. */
let dissolvingTo: string | null = null;

/**
 * Paint the other side at once. A control that fades its own colour would still be white on a page that is already dark:
 * the fades are held until the new colours are in place, and find nothing left to do afterwards.
 */
function flip(theme: Theme, root: HTMLElement): void {
  root.dataset.flipping = '';
  paint(theme, root);
  void root.offsetWidth;
  delete root.dataset.flipping;
}

/**
 * Push the vault theme into the CSS variables the whole UI is built on. Going between light and dark
 * is a short dissolve; everything else (an accent being dragged) shows at once.
 */
export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  const shown = root.dataset.mode;
  lastTheme = { theme, root };
  follow(theme.mode === 'system');
  const flips = !!shown && shown !== resolvedMode(theme.mode);
  if (!flips) return paint(theme, root);
  if (document.hidden || calm(root) || !document.startViewTransition) return flip(theme, root);
  // A choice is applied when it is made and again when it is saved. A second dissolve to the same side would cancel the first
  // one and then have nothing left to dissolve; the first paints the newest theme anyway.
  const to = resolvedMode(theme.mode);
  if (dissolvingTo === to) return;
  dissolvingTo = to;
  const change = document.startViewTransition(() => {
    dissolvingTo = null;
    if (lastTheme) flip(lastTheme.theme, lastTheme.root);
  });
  // A second change skips the first dissolve; that is not an error.
  change.ready.catch(() => {});
}

/** The palette on screen, with the colours of a theme package laid over it. */
export function shownPalette(theme: Theme, side: 'light' | 'dark'): Palette {
  const base = paletteOf(side, side === 'light' ? theme.light_preset : theme.preset, wallpaperHue(theme.wallpaper) ?? RESTING_HUE);
  // A theme package is made of dark colours: it only paints the dark look.
  if (side === 'light' || !look) return base;
  const { background, surface, raised, accent } = look.colors;
  const or = (colour: string | undefined, else_: string) => (colour && isHexColor(colour) ? colour : else_);
  // The quiet text of a packaged theme is the grey the package was checked against.
  return { ...base, ground: or(background, base.ground), surface: or(surface, base.surface), raised: or(raised, base.raised), accent: or(accent, base.accent), ink: '#ECECEF', dim: '#A1A1AA' };
}

/** The accent a theme shows on a palette: its own, or the user's made readable. */
export function shownAccent(theme: Theme, palette: Palette, side: 'light' | 'dark'): string {
  const dressed = side === 'dark' && look?.colors.accent;
  const accent = dressed || theme.accent_auto || !isHexColor(theme.accent) ? palette.accent : theme.accent;
  return side === 'light' ? legibleOn(accent, surfacesOf(palette)) : accent;
}

const within = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

function paint(theme: Theme, root: HTMLElement): void {
  const mode = resolvedMode(theme.mode);
  const preset = mode === 'light' ? theme.light_preset : theme.preset;
  const palette = shownPalette(theme, mode);
  const accent = shownAccent(theme, palette, mode);
  Object.assign(root.dataset, { mode, theme: preset, motion: theme.motion, density: theme.density, corners: theme.corners });
  const grounds = (['light', 'dark'] as const).map((side) => (side === mode ? palette : shownPalette(theme, side)).ground);
  const worn = [theme.light_preset, theme.preset, ...grounds].join(' ');
  const key = `${theme.mode} ${mode} ${worn}`;
  if (announce && key !== announced) {
    announced = key;
    announce({ mode: theme.mode, light: mode === 'light', look: worn });
  }
  const set = (name: string, value: string) => root.style.setProperty(name, value);
  set('--kz-bg', palette.ground);
  set('--kz-surface', palette.surface);
  set('--kz-raised', palette.raised);
  set('--kz-ink', palette.ink);
  set('--kz-ink-dim', palette.dim);
  set('--kz-faint', faintOf(palette));
  set('--kz-accent', accent);
  set('--kz-accent-ink', accent);
  set('--kz-on-accent', readableOn(accent));
  const how = motionOf(theme);
  Object.assign(motionNow, how);
  set('--kz-pace', String(how.pace));
  set('--kz-far', String(how.far));
  set('--kz-glow', String(how.light));
  set('--kz-veil', String(how.veil));
  root.toggleAttribute('data-still-tabs', !how.tabs);
  root.toggleAttribute('data-still-panels', !how.panels);
  if (isHexColor(theme.ghost_accent)) set('--kz-ghost', theme.ghost_accent);
  if (Number.isFinite(theme.glass_blur)) set('--kz-glass-blur', `${within(Math.round(theme.glass_blur), 0, 48)}px`);
  if (Number.isFinite(theme.glass_opacity)) set('--kz-glass-a', String(within(theme.glass_opacity, 0.3, 0.95)));
  set('--kz-text', String(within(theme.text_size || 100, 85, 130) / 100));
}

/** The theme of a vault, with the theme package it has in use. */
export function applyVaultTheme(data: Pick<VaultData, 'theme' | 'addons'>, root?: HTMLElement): void {
  look = data.addons?.look ?? null;
  applyTheme(data.theme, root);
}
