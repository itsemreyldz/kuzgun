// A focus session as the interface keeps it: work, then a break. The shell closes
// the listed sites; here are the clock, the tabs it holds back and the sound.

import { create } from 'zustand';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { useUI } from '../../store';
import { playNoise, stopNoise, type Noise } from './noise';

export const BREAK_MINUTES = 5;

interface Focus {
  phase: 'idle' | 'work' | 'break';
  /** When the phase ends, ms since 1970. */
  until: number;
  sound: Noise | null;
}

const IDLE: Focus = { phase: 'idle', until: 0, sound: null };
export const useFocus = create<Focus>(() => IDLE);

let timer: ReturnType<typeof setTimeout> | undefined;
let watching = false;

/** Tabs held back by the session load again. */
function release(): void {
  useUI.setState((s) => ({ tabs: s.tabs.map((t) => (t.error?.code === 'focus' ? { ...t, error: null } : t)) }));
}

export function setSound(sound: Noise | null): void {
  if (sound) playNoise(sound);
  else stopNoise();
  useFocus.setState({ sound });
}

function reset(): void {
  clearTimeout(timer);
  if (useFocus.getState().sound) stopNoise();
  useFocus.setState(IDLE);
}

function rest(): void {
  release();
  useFocus.setState({ phase: 'break', until: Date.now() + BREAK_MINUTES * 60_000 });
  useUI.getState().showToast(tx('Odak süresi bitti. {0} dakika mola.', BREAK_MINUTES));
  timer = setTimeout(() => {
    reset();
    useUI.getState().showToast(tx('Mola bitti.'));
  }, BREAK_MINUTES * 60_000);
}

export async function startFocus(minutes: number): Promise<void> {
  if (!watching) {
    watching = true;
    // Locking ends the session in the shell; here too.
    useUI.subscribe((s) => {
      if (s.phase !== 'unlocked' && useFocus.getState().phase !== 'idle') reset();
    });
  }
  const { tabs, dockLive } = useUI.getState();
  const open = [...tabs.map((t) => t.url), ...dockLive];
  const { until_ms, closed } = await bridge.addonFocusStart(minutes, open);
  const held = new Set(tabs.filter((_, i) => closed[i]).map((t) => t.id));
  const apps = new Set(dockLive.filter((_, i) => closed[tabs.length + i]));
  useUI.setState((s) => ({
    tabs: s.tabs.map((t) => (held.has(t.id) ? { ...t, error: { code: 'focus' as const, url: t.url } } : t)),
    dockLive: s.dockLive.filter((url) => !apps.has(url)),
    dockOpen: s.dockOpen && apps.has(s.dockOpen) ? null : s.dockOpen,
  }));
  clearTimeout(timer);
  useFocus.setState({ phase: 'work', until: until_ms });
  timer = setTimeout(rest, Math.max(0, until_ms - Date.now()));
}

export async function stopFocus(): Promise<void> {
  await bridge.addonFocusStop();
  reset();
  release();
}

export const resetFocusForTests = () => {
  reset();
  watching = false;
};
