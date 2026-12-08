// The few values that change outside the store itself.
import { type ClosedTab } from './types';

export const memo = {
  tabCounter: 0,
  /** Tabs making sound, oldest first. */
  playOrder: [] as string[],
  sessionTimer: null as ReturnType<typeof setTimeout> | null,
  savedSession: '',
  listening: false,
  /** Counts settings changes, to tell an answer that has been overtaken. */
  settingsTurn: 0,
  /** Closed tabs of this session, newest last; memory only. */
  closed: [] as ClosedTab[],
  /** Where each tab has been, for sites that are wiped on closing; memory only. */
  visited: new Map<string, string[]>(),
};
