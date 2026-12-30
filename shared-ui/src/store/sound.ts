// Whether a tab makes a sound. `tab.playing` is the one answer everything reads: the tab, the toolbar, the volume of the
// other tabs, the small player. The engine says "silent" in every gap between two songs and whenever a stream stutters, so
// its silence is not the end yet: the page is asked once whether something still plays there. Sound counts at once, and so
// does a video that was paused or has ended. Timers exist only during a silence, never while idle.

import { bridge } from '../lib/bridge';
import type { MediaPlayer } from '../lib/types';

/** Gaps shorter than this are not even asked about. */
export const GAP_MS = 300;
/** How long the sound outlasts a silence nobody can explain: a player in a frame of another site, or a page that does not answer. */
export const HOLD_MS = 1500;
/** How long it outlasts one in a film that goes on: a quiet scene. */
export const QUIET_MS = 6000;

const silences = new Map<string, ReturnType<typeof setTimeout>>();

function wait(id: string, ms: number, then: () => void): void {
  silences.set(id, setTimeout(then, ms));
}

/** Whether something plays on although it cannot be heard; null when the page cannot tell. */
async function goesOn(id: string): Promise<boolean | null> {
  const players = await bridge.paneTool<MediaPlayer[]>(id, 'media').catch(() => null);
  return players?.length ? players.some((p) => !p.paused) : null;
}

/** The sound is back, or the tab is gone: whatever was waiting for the end of it is off. */
export function forgetSound(id: string): void {
  clearTimeout(silences.get(id));
  silences.delete(id);
}

/** The engine hears nothing any more; `over` is called once, when that is not a mere gap. */
export function heardSilence(id: string, over: () => void): void {
  forgetSound(id);
  const end = () => {
    silences.delete(id);
    over();
  };
  wait(id, GAP_MS, () => {
    const asked = silences.get(id);
    void goesOn(id).then((on) => {
      if (silences.get(id) !== asked) return;
      if (on === false) end();
      else wait(id, (on ? QUIET_MS : HOLD_MS) - GAP_MS, end);
    });
  });
}

/** The vault is locked or hidden: nothing about any tab's sound is kept. */
export function forgetAllSound(): void {
  for (const timer of silences.values()) clearTimeout(timer);
  silences.clear();
}
