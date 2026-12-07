// Browser keyboard shortcuts (pure). Mirrors src-tauri/src/shortcuts.rs, which
// handles the same keys while a website has the focus.

import type { ShortcutAction } from './types';

type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

const PLAIN: Record<string, ShortcutAction> = {
  t: 'new_tab',
  w: 'close_tab',
  l: 'focus_address',
  r: 'reload',
  d: 'bookmark',
  b: 'bookmarks',
  h: 'history',
  j: 'downloads',
  k: 'palette',
};
const SHIFTED: Record<string, ShortcutAction> = { n: 'new_private_tab', r: 'reload', x: 'ghost' };

/** AltGr arrives as Ctrl+Alt (it types `@`, `€` on Turkish keyboards), so Alt disables matching. */
export function shortcutFor(e: KeyLike): ShortcutAction | null {
  if (e.altKey) return null;
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === 'F5') return !e.shiftKey || mod ? 'reload' : null;
  if (!mod) return null;
  if (e.key === 'Tab') return e.shiftKey ? 'prev_tab' : 'next_tab';
  return (e.shiftKey ? SHIFTED : PLAIN)[e.key.toLowerCase()] ?? null;
}

/** `Ctrl+Shift+X` (⌘+Shift+X on macOS) toggles the panic screen from anywhere. */
export function isGhostHotkey(e: KeyLike): boolean {
  return shortcutFor(e) === 'ghost';
}
