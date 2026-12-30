// Tells the shell, ahead of time, that closing would lose something only the interface knows of. The shell
// asks nothing at the last moment, so a window whose interface is dead still closes.
import { bridge } from './bridge';

/** So many open pages are worth a question before the window closes. */
export const MANY_TABS = 10;

const held = new Set<string>();

export function holdWindow(what: 'drawing' | 'pdf' | 'tabs', on: boolean): void {
  const before = held.size > 0;
  if (on) held.add(what);
  else held.delete(what);
  if (held.size > 0 !== before) void bridge.closeHolds(!before)?.catch(() => {});
}
