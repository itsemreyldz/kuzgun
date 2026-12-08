// Browser keyboard shortcuts (pure). Mirrors src-tauri/src/shortcuts.rs, which
// handles the same keys while a website has the focus.

import type { ShortcutAction } from './types';

type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'> & { code?: string };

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
const SHIFTED: Record<string, ShortcutAction> = { n: 'new_private_tab', r: 'reload', t: 'reopen_tab', x: 'ghost' };

/** Page tools sit on Alt alone. */
const ALTERNATE: Record<string, ShortcutAction> = { d: 'force_dark', s: 'read_area', q: 'qr_code', r: 'reading' };

/** AltGr arrives as Ctrl+Alt (it types `@`, `€` on Turkish keyboards), so Alt only matches alone. */
export function shortcutFor(e: KeyLike): ShortcutAction | null {
  const mod = e.ctrlKey || e.metaKey;
  if (e.altKey && e.shiftKey && !mod) {
    // By physical key: Shift turns the digits into symbols that differ per layout.
    const digit = /^Digit([1-9])$/.exec(e.code ?? '')?.[1];
    return digit ? (`macro${digit}` as ShortcutAction) : null;
  }
  if (e.altKey) return mod || e.shiftKey ? null : (ALTERNATE[e.key.toLowerCase()] ?? null);
  if (e.key === 'F5') return !e.shiftKey || mod ? 'reload' : null;
  if (!mod) return null;
  if (e.key === 'Tab') return e.shiftKey ? 'prev_tab' : 'next_tab';
  return (e.shiftKey ? SHIFTED : PLAIN)[e.key.toLowerCase()] ?? null;
}

/** `Ctrl+Shift+X` (⌘+Shift+X on macOS) toggles the panic screen from anywhere. */
export function isGhostHotkey(e: KeyLike): boolean {
  return shortcutFor(e) === 'ghost';
}
