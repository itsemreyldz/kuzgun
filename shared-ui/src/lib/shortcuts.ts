// Browser keyboard shortcuts (pure). Mirrors src-tauri/src/shortcuts.rs, which
// handles the same keys while a website has the focus, and core-vault/src/keymap.rs,
// which says what may be reassigned.

import { mark } from './lang';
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
const SHIFTED: Record<string, ShortcutAction> = { n: 'new_private_tab', r: 'reload', t: 'reopen_tab', x: 'ghost', b: 'bookmarks_bar' };

/** Page tools sit on Alt alone. */
const ALTERNATE: Record<string, ShortcutAction> = { d: 'force_dark', s: 'read_area', q: 'qr_code', r: 'reading' };

/** What may be given other keys: [action, default, name]. */
export const SHORTCUTS: [ShortcutAction, string, string][] = [
  ['new_tab', 'ctrl+t', mark('Yeni sekme')],
  ['new_private_tab', 'ctrl+shift+n', mark('Yeni gizli sekme')],
  ['close_tab', 'ctrl+w', mark('Sekmeyi kapat')],
  ['reopen_tab', 'ctrl+shift+t', mark('Kapatılan sekmeyi aç')],
  ['focus_address', 'ctrl+l', mark('Adres çubuğu')],
  ['reload', 'ctrl+r', mark('Yenile')],
  ['bookmark', 'ctrl+d', mark('Yer imine ekle')],
  ['bookmarks', 'ctrl+b', mark('Yer imleri')],
  ['bookmarks_bar', 'ctrl+shift+b', mark('Yer imleri çubuğu')],
  ['history', 'ctrl+h', mark('Geçmiş')],
  ['downloads', 'ctrl+j', mark('İndirmeler')],
  ['palette', 'ctrl+k', mark('Komut paleti')],
  ['ghost', 'ctrl+shift+x', mark('Panik ekranı')],
  ['force_dark', 'alt+d', mark('Gece modu')],
  ['read_area', 'alt+s', mark('Ekrandan metin oku')],
  ['qr_code', 'alt+q', mark('Sayfanın QR kodu')],
  ['reading', 'alt+r', mark('Okuma modu')],
];

/** Keyboard mode's single keys: [action, default, name]. */
export const SINGLE: [string, string, string][] = [
  ['hints', 'f', mark('Bağlantıları harflerle seç')],
  ['tab_left', 'q', mark('Önceki sekme')],
  ['tab_right', 'e', mark('Sonraki sekme')],
  ['new_tab', 't', mark('Yeni sekme')],
  ['close_tab', 'x', mark('Sekmeyi kapat')],
  ['reload', 'r', mark('Yenile')],
  ['back', 'h', mark('Geri git')],
  ['forward', 'l', mark('İleri git')],
  ['scroll_down', 'j', mark('Aşağı kaydır')],
  ['scroll_up', 'k', mark('Yukarı kaydır')],
  ['focus_address', 'o', mark('Adres çubuğu')],
];

/** The single keys in force: the user's choices, then the defaults nobody took. */
export function singleKeys(chosen: Record<string, string>): Record<string, string> {
  const mine = (action: string) => (/^[a-z0-9]$/.test(chosen[action] ?? '') ? chosen[action]! : null);
  const map: Record<string, string> = {};
  for (const [action, key] of SINGLE) if (!mine(action)) map[key] = action;
  for (const [action] of SINGLE) if (mine(action)) map[mine(action)!] = action;
  return map;
}

/** `ctrl+shift+e`, for the keys a shortcut can use; otherwise null. */
export function comboOf(e: KeyLike): string | null {
  const physical = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code ?? '');
  const key = /^[a-z0-9]$/i.test(e.key)
    ? e.key.toLowerCase()
    : e.key === 'Tab' || /^F([1-9]|1[0-2])$/.test(e.key)
      ? e.key.toLowerCase()
      : (physical?.[1] ?? physical?.[2])?.toLowerCase();
  if (!key) return null;
  const mods = [(e.ctrlKey || e.metaKey) && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift'];
  return [...mods.filter(Boolean), key].join('+');
}

export function comboOk(combo: string): boolean {
  const match = /^(?:(ctrl|ctrl\+shift|alt|alt\+shift|shift)\+)?(f(?:[1-9]|1[0-2])|tab|[a-z0-9])$/.exec(combo);
  if (!match) return false;
  const [, mods = '', key = ''] = match;
  const isFunction = /^f\d+$/.test(key);
  if (!isFunction && (mods === '' || mods === 'shift')) return false;
  return !/^(ctrl\+[cvxazy]|alt\+f4|alt\+tab|alt\+shift\+\d)$/.test(combo);
}

/** AltGr arrives as Ctrl+Alt (it types `@`, `€` on Turkish keyboards), so Alt only matches alone. */
function standard(e: KeyLike): ShortcutAction | null {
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

/** The shortcut of a press, counting the user's choices. `swallow`: a default that moved away. */
export function shortcutFor(e: KeyLike, chosen: Record<string, string> = {}): ShortcutAction | 'swallow' | null {
  const combo = (e.ctrlKey || e.metaKey) && e.altKey ? null : comboOf(e);
  const moved = SHORTCUTS.find(([action]) => combo !== null && chosen[action] === combo && comboOk(combo));
  if (moved) return moved[0];
  const action = standard(e);
  return action && comboOk(chosen[action] ?? '') ? 'swallow' : action;
}

/** `Ctrl+Shift+X` (⌘+Shift+X on macOS) toggles the panic screen from anywhere. */
export function isGhostHotkey(e: KeyLike): boolean {
  return shortcutFor(e) === 'ghost';
}
