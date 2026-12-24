import { create } from 'zustand';

/** What the page and its editor say to the running environment. Forgotten when KUZGUN closes. */
export const useScene = create<{ paused: boolean; swept: number; pause: (paused: boolean) => void; sweep: () => void }>((set) => ({
  paused: false,
  swept: 0,
  pause: (paused) => set({ paused }),
  sweep: () => set((s) => ({ swept: s.swept + 1 })),
}));
