import type { Theme, VaultData } from './types';
import { isHexColor } from './color';

/** The colours of an installed theme package, when one is in use. */
type Look = NonNullable<NonNullable<VaultData['addons']>['look']>;

let look: Look | null = null;

const LOOK_VARS = [
  ['--kz-bg', 'background'],
  ['--kz-surface', 'surface'],
  ['--kz-raised', 'raised'],
] as const;

/** Push the vault theme into the CSS variables the whole UI is built on. */
export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = theme.preset;
  const accent = look?.colors.accent ?? theme.accent;
  if (isHexColor(accent)) root.style.setProperty('--kz-accent', accent);
  if (isHexColor(theme.ghost_accent)) root.style.setProperty('--kz-ghost', theme.ghost_accent);
  if (Number.isFinite(theme.glass_opacity)) {
    root.style.setProperty('--kz-glass-a', String(Math.min(0.95, Math.max(0.3, theme.glass_opacity))));
  }
  for (const [name, key] of LOOK_VARS) {
    const colour = look?.colors[key];
    if (colour && isHexColor(colour)) root.style.setProperty(name, colour);
    else root.style.removeProperty(name);
  }
  // The faintest text of a packaged theme is the grey the package was checked against.
  if (look) root.style.setProperty('--kz-faint', '#a1a1aa');
  else root.style.removeProperty('--kz-faint');
}

/** The theme of a vault, with the theme package it has in use. */
export function applyVaultTheme(data: Pick<VaultData, 'theme' | 'addons'>, root?: HTMLElement): void {
  look = data.addons?.look ?? null;
  applyTheme(data.theme, root);
}
