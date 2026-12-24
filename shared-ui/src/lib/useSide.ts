import { useSyncExternalStore } from 'react';
import { resolvedMode } from './theme';
import type { ThemeMode } from './types';

function follow(changed: () => void): () => void {
  const query = window.matchMedia('(prefers-color-scheme: light)');
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

/** The side a mode shows now; what is drawn from it is drawn again when Windows changes its look. */
export const useSide = (mode: ThemeMode): 'light' | 'dark' => useSyncExternalStore(follow, () => resolvedMode(mode));

function watch(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] });
  return () => observer.disconnect();
}

/** The side the window wears, for a screen that cannot read the user's theme: the vault is closed. */
export const useShownSide = (): 'light' | 'dark' => useSyncExternalStore(watch, () => (document.documentElement.dataset.mode === 'light' ? 'light' : 'dark'));
