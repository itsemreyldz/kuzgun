import { useEffect } from 'react';
import { shortcutFor, singleKeys } from '../../lib/shortcuts';
import type { ShortcutAction } from '../../lib/types';
import { activeTab, useUI } from '../../store';

/** Single keys that mean something while the interface itself has the keyboard. */
const HERE = new Set(['tab_left', 'tab_right', 'new_tab', 'close_tab', 'focus_address']);

function singleAction(e: KeyboardEvent): ShortcutAction | null {
  const settings = useUI.getState().vault?.data.settings;
  if (!settings?.keyboard_mode || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return null;
  const from = e.target instanceof Element ? e.target : null;
  // Typing, and anything inside a dialog or menu, keeps its keys.
  if (from?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return null;
  const action = singleKeys(settings.single_keys)[e.key.toLowerCase()];
  return action && HERE.has(action) ? (action as ShortcutAction) : null;
}

/**
 * Browser shortcuts while the UI has the keyboard (pages handle their own, see
 * shortcuts.rs). Always cancels the engine default: F5 must never reload the shell.
 */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A shortcut being recorded is not one being used.
      if (e.target instanceof Element && e.target.closest('[data-keycapture]')) return;
      // The drawing sheet has its own meaning for these: duplicate, group, undo, choose all, zoom.
      if (e.ctrlKey && !e.altKey && e.target instanceof Element && e.target.closest('[data-own-keys]') && 'dgzya0-=+'.includes(e.key.toLowerCase())) return;
      const action = shortcutFor(e, useUI.getState().vault?.data.settings.shortcuts) ?? singleAction(e);
      // The size of the page, while the keyboard is up here; a page hears these keys itself.
      const size = !action && e.ctrlKey && !e.altKey ? ({ '+': 'in', '=': 'in', '-': 'out', '0': 'reset' } as const)[e.key] : undefined;
      if (size) {
        e.preventDefault();
        const s = useUI.getState();
        if (s.phase === 'unlocked' && !s.ghost && activeTab(s)?.url) void s.zoomPage(size);
        return;
      }
      if (!action) return;
      e.preventDefault();
      if (action === 'swallow' || (e.repeat && action !== 'next_tab' && action !== 'prev_tab')) return;
      useUI.getState().runShortcut(action);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
