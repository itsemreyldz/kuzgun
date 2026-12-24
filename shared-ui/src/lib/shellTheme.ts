import { bridge } from './bridge';
import { announceTheme, applyTheme, DEFAULT_THEME } from './theme';
import type { DarkPreset, LightPreset, ThemeMode } from './types';

/** The main window tells the native shell which look it shows (popups cannot call it). */
export function tellShellTheTheme(): void {
  announceTheme(({ mode, light, look }) => void bridge.shellTheme(mode, light, look).catch(() => {}));
}

/**
 * The first frame, while the vault is still locked: the look the shell kept from the last run
 * (`appearance.rs`). Nothing else about the theme is known before the vault opens.
 */
export function wearStartLook(): void {
  const start = (window as { __KZ_START__?: { mode: ThemeMode; light: LightPreset; dark: DarkPreset } }).__KZ_START__;
  applyTheme(start ? { ...DEFAULT_THEME, mode: start.mode, light_preset: start.light, preset: start.dark } : DEFAULT_THEME);
}
