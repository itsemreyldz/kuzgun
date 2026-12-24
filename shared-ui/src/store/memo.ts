// The few values that change outside the store itself.
import type { Theme } from '../lib/types';
import { type ClosedTab } from './types';

export const memo = {
  tabCounter: 0,
  vaultEpoch: 0,
  /** Tabs making sound, oldest first. */
  playOrder: [] as string[],
  sessionTimer: null as ReturnType<typeof setTimeout> | null,
  savedSession: '',
  /** The place told to the shell of the tab in front. */
  front: null as number | null,
  listening: false,
  /** Counts settings changes, to tell an answer that has been overtaken. */
  settingsTurn: 0,
  /** The newest theme still to be written, and the writing in progress. */
  themeNext: null as Theme | null,
  themeWriting: null as Promise<boolean> | null,
  /** Closed tabs of this session, newest last; memory only. */
  closed: [] as ClosedTab[],
  /** Tab and site the user keeps together despite a site rule (this run only). */
  stay: new Set<string>(),
  /** Sites whose floating video the user closed: not again until the vault locks. */
  noFloat: new Set<string>(),
  /** Processes already named as heavy, and when that was last looked at. */
  heavy: new Set<number>(),
  heavyAt: 0,
  /** Tabs whose family was already suggested as a group. */
  suggested: new Set<string>(),
  /** Where each tab has been, for sites that are wiped on closing; memory only. */
  visited: new Map<string, string[]>(),
};
