// The sound indicator of a tab. A page that is playing shows it at once; when the sound
// stops the indicator stays for HOLD_MS, so a pause between two songs or a stuttering
// stream does not make it blink (and the tab beside it jump). The timer exists only
// during a hold, never while idle.

import { create } from 'zustand';
import type { Tab } from '../lib/types';

/** How long the indicator outlasts the sound. */
export const HOLD_MS = 1500;

/** Tabs whose sound stopped a moment ago (`held[id]`). */
export const useHeld = create<{ held: Record<string, true> }>(() => ({ held: {} }));

const timers = new Map<string, ReturnType<typeof setTimeout>>();

const setHeld = (id: string, on: boolean) =>
  useHeld.setState((s) => {
    if (on === !!s.held[id]) return s;
    const held = { ...s.held };
    if (on) held[id] = true;
    else delete held[id];
    return { held };
  });

/** The engine said whether the page is playing. */
export function heardPlaying(id: string, playing: boolean): void {
  const timer = timers.get(id);
  if (timer) clearTimeout(timer);
  timers.delete(id);
  if (playing) {
    setHeld(id, false);
    // Remember that it played: silence after this starts a hold.
    played.add(id);
    return;
  }
  if (!played.delete(id)) return;
  setHeld(id, true);
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      setHeld(id, false);
    }, HOLD_MS),
  );
}

/** Tabs that are playing as far as the engine told. */
const played = new Set<string>();

/** A tab is gone: nothing about its sound is kept. */
export function forgetAudio(id: string): void {
  const timer = timers.get(id);
  if (timer) clearTimeout(timer);
  timers.delete(id);
  played.delete(id);
  setHeld(id, false);
}

/** Does the tab show the sound indicator (the speaker)? */
export const hearing = (tab: Pick<Tab, 'id' | 'playing'>, state: { held: Record<string, true> }): boolean => tab.playing || !!state.held[tab.id];

export function resetAudioForTests(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  played.clear();
  useHeld.setState({ held: {} }, true);
}
