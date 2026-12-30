import { create } from 'zustand';
import { useUI } from '../../../store';
import { useScene } from '../scene';
import { EMPTY, fromStored, refill, remember, toStored, type History, type Yard } from './model';

export type Tool = 'roll' | 'thin' | 'wide' | 'wipe' | 'throw';

interface YardState extends History {
  yard: Yard;
  tool: Tool;
  /** The ball or statue the buttons and the arrow keys mean. */
  chosen: number | null;
  /** A ball in the hand, as shares of the page. */
  hand: { id: number; x: number; down: number } | null;
  /** A snowball on its way to a place, and a statue that was touched; the number tells one from the next. */
  thrown: { x: number; down: number; nth: number } | null;
  touched: { id: number; nth: number } | null;
  loaded: boolean;
  /** `step` false: part of a movement that has already been remembered. */
  change: (to: Yard, step?: boolean) => void;
  undo: () => void;
  redo: () => void;
  set: (patch: Partial<Pick<YardState, 'tool' | 'chosen' | 'hand' | 'thrown' | 'touched'>>) => void;
  snowed: (by: number) => void;
}

const FRESH = { yard: EMPTY, back: [], ahead: [], tool: 'roll' as Tool, chosen: null, hand: null, thrown: null, touched: null, loaded: false };

/** What is being built. In memory; the vault holds it only when the user asks for that. */
export const useYard = create<YardState>((set) => ({
  ...FRESH,
  change: (to, step = true) => set((s) => (to === s.yard ? s : { yard: to, ...(step ? remember(s, s.yard) : {}) })),
  // The snow itself is not turned back: it goes on falling.
  undo: () => set((s) => (s.back.length ? { yard: { ...s.back.at(-1)!, depth: s.yard.depth }, back: s.back.slice(0, -1), ahead: [s.yard, ...s.ahead], hand: null } : s)),
  redo: () => set((s) => (s.ahead.length ? { yard: { ...s.ahead[0]!, depth: s.yard.depth }, back: [...s.back, s.yard], ahead: s.ahead.slice(1), hand: null } : s)),
  set: (patch) => set(patch),
  snowed: (by) => set((s) => ({ yard: refill(s.yard, by) })),
}));

/** Takes up what this vault has kept, once for every time it is opened. */
export function loadYard(): void {
  if (useYard.getState().loaded) return;
  useYard.setState({ ...FRESH, yard: fromStored(useUI.getState().vault?.data.settings.snow_yard), loaded: true });
}

/** Written once, when the work is done or the switch is turned. */
export function saveYard(keep: boolean): void {
  const settings = useUI.getState().vault?.data.settings;
  if (!settings) return;
  const snow_yard = keep ? toStored(useYard.getState().yard) : null;
  if (JSON.stringify(settings.snow_yard) !== JSON.stringify(snow_yard)) void useUI.getState().saveSettings({ ...settings, snow_yard });
}

useUI.subscribe((now, before) => {
  if (now.phase === before.phase && now.ghost === before.ghost) return;
  if (now.phase === 'unlocked' && !now.ghost) return;
  useScene.getState().build(false);
  useYard.setState(FRESH);
});
