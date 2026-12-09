import type { Theme, ThemeMode, VaultData } from './types';
import { isHexColor, legibleOn, readableOn } from './color';

/** The colours of an installed theme package, when one is in use. */
type Look = NonNullable<NonNullable<VaultData['addons']>['look']>;

let look: Look | null = null;

const LOOK_VARS = [
  ['--kz-bg', 'background'],
  ['--kz-surface', 'surface'],
  ['--kz-raised', 'raised'],
] as const;

/** The surfaces of Pure White (index.css); an accent has to be legible on all of them. */
export const LIGHT_SURFACES = ['#ffffff', '#f7f7f9', '#ededf1'] as const;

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
let announce: ((mode: ThemeMode, light: boolean) => void) | null = null;
let announced = '';

export function announceTheme(to: typeof announce): void {
  announce = to;
  announced = '';
}

/** Push the vault theme into the CSS variables the whole UI is built on. */
export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  lastTheme = { theme, root };
  follow(theme.mode === 'system');
  const mode = resolvedMode(theme.mode);
  root.dataset.mode = mode;
  const key = `${theme.mode} ${mode}`;
  if (announce && key !== announced) {
    announced = key;
    announce(theme.mode, mode === 'light');
  }
  root.dataset.theme = theme.preset;
  // A theme package is made of dark colours: it only paints the dark look.
  const dressed = mode === 'dark' ? look : null;
  const accent = dressed?.colors.accent ?? theme.accent;
  if (isHexColor(accent)) {
    root.style.setProperty('--kz-accent', accent);
    const ink = mode === 'light' ? legibleOn(accent, LIGHT_SURFACES) : accent;
    root.style.setProperty('--kz-accent-ink', ink);
    root.style.setProperty('--kz-on-accent', readableOn(ink));
  }
  if (isHexColor(theme.ghost_accent)) root.style.setProperty('--kz-ghost', theme.ghost_accent);
  if (Number.isFinite(theme.glass_blur)) {
    root.style.setProperty('--kz-glass-blur', `${Math.min(48, Math.max(0, Math.round(theme.glass_blur)))}px`);
  }
  if (Number.isFinite(theme.glass_opacity)) {
    root.style.setProperty('--kz-glass-a', String(Math.min(0.95, Math.max(0.3, theme.glass_opacity))));
  }
  for (const [name, key] of LOOK_VARS) {
    const colour = dressed?.colors[key];
    if (colour && isHexColor(colour)) root.style.setProperty(name, colour);
    else root.style.removeProperty(name);
  }
  // The faintest text of a packaged theme is the grey the package was checked against.
  if (dressed) root.style.setProperty('--kz-faint', '#a1a1aa');
  else root.style.removeProperty('--kz-faint');
}

/** The theme of a vault, with the theme package it has in use. */
export function applyVaultTheme(data: Pick<VaultData, 'theme' | 'addons'>, root?: HTMLElement): void {
  look = data.addons?.look ?? null;
  applyTheme(data.theme, root);
}
