import type { Theme } from './types';
import { isHexColor } from './color';

/** Push the vault theme into the CSS variables the whole UI is built on. */
export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = theme.preset;
  if (isHexColor(theme.accent)) root.style.setProperty('--kz-accent', theme.accent);
  if (isHexColor(theme.ghost_accent)) root.style.setProperty('--kz-ghost', theme.ghost_accent);
  if (Number.isFinite(theme.glass_opacity)) {
    root.style.setProperty('--kz-glass-a', String(Math.min(0.95, Math.max(0.3, theme.glass_opacity))));
  }
}
