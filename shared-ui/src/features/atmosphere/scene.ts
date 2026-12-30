import { create } from 'zustand';
import type { AtmosphereChoice } from '../../lib/types';
import { useUI } from '../../store';

interface Scene {
  paused: boolean;
  swept: number;
  shaken: number;
  /** The snow workshop has the page. */
  building: boolean;
  /** What the Theme Studio is trying out: the running scene shows it, and goes back when that is dropped. */
  draft: AtmosphereChoice | null;
  pause: (paused: boolean) => void;
  sweep: () => void;
  shake: () => void;
  build: (building: boolean) => void;
  preview: (draft: AtmosphereChoice | null) => void;
}

/** What the page and its editor say to the running environment. Forgotten when KUZGUN closes. */
export const useScene = create<Scene>((set) => ({
  paused: false,
  swept: 0,
  shaken: 0,
  building: false,
  draft: null,
  pause: (paused) => set({ paused }),
  sweep: () => set((s) => ({ swept: s.swept + 1 })),
  shake: () => set((s) => ({ shaken: s.shaken + 1 })),
  build: (building) => set({ building }),
  preview: (draft) => set({ draft }),
}));

/** What lay on the page of one scene. In memory only, for a page that is out of sight for a while. */
let lying: { id: string; snow: Map<string, Float32Array> } | null = null;

export const keepScene = (id: string, snow: Map<string, Float32Array> | undefined): void => {
  // A page that goes away because the vault was closed leaves nothing behind.
  if (snow && open(useUI.getState())) lying = { id, snow };
};
export const keptScene = (id: string): Map<string, Float32Array> | null => (lying?.id === id ? lying.snow : null);
export const forgetScene = (): void => void (lying = null);

const open = (s: { phase: string; ghost: boolean }) => s.phase === 'unlocked' && !s.ghost;
// Locked, in the second vault or in a hurry to be gone: the next page starts from nothing.
useUI.subscribe((now, before) => {
  if (open(before) && !open(now)) forgetScene();
});
