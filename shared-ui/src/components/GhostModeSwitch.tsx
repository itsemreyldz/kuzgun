import { useEffect } from 'react';
import { useUI } from '../store';
import { Shimmer } from './fx';
import { GhostIcon } from './icons';

/** `Ctrl+Shift+X` (⌘+Shift+X on macOS) toggles Ghost Mode from anywhere. */
export function isGhostHotkey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): boolean {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'x';
}

/** Mount once at the app root so the hotkey also works inside the decoy. */
export function useGhostHotkey() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isGhostHotkey(e)) return;
      e.preventDefault();
      void useUI.getState().toggleGhost();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/**
 * Toolbar toggle. Entering burns private tabs, telemetry and webview data and
 * morphs the UI into the decoy within 0.2 s.
 */
export function GhostModeSwitch() {
  const ghost = useUI((s) => s.ghost);
  const setGhost = useUI((s) => s.setGhost);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ghost}
      aria-label="Hayalet Mod (Ctrl+Shift+X)"
      title="Hayalet Mod — Ctrl+Shift+X"
      onClick={() => void setGhost(!ghost)}
      // Crimson neon: the Shimmer spark runs along the edge, a soft glow pulses behind it.
      className={`relative isolate inline-flex min-h-11 cursor-pointer items-center gap-2 overflow-hidden rounded-xl px-3 text-sm text-ghost transition-shadow duration-150 hover:shadow-[0_0_18px_-2px_var(--kz-ghost)] ${
        ghost ? 'shadow-[0_0_18px_-2px_var(--kz-ghost)]' : ''
      }`}
    >
      <Shimmer color="var(--kz-ghost)" background={ghost ? '#2a0610' : '#10060a'} cut="1.5px" speed={2.6} radius="12px" />
      <GhostIcon />
      <span className="telemetry">{ghost ? 'HAYALET' : 'RAM YAK'}</span>
    </button>
  );
}
