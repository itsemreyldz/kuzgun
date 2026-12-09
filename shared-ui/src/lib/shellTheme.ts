import { bridge } from './bridge';
import { announceTheme } from './theme';

/** The main window tells the native shell which look it shows (popups cannot call it). */
export function tellShellTheTheme(): void {
  announceTheme((mode, light) => void bridge.shellTheme(mode, light).catch(() => {}));
}
