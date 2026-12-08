// Errors of this run, kept in memory for the report the user may choose to save. The
// shell removes addresses, paths and quoted text before anything is written.

import type { Fault } from '../features/health/types';

const KEEP = 20;
const faults: Fault[] = [];

export function recordFault(place: string, error: unknown): void {
  const known = error instanceof Error;
  faults.push({ place, kind: known ? error.name : typeof error, message: String(known ? error.message : error).slice(0, 600) });
  faults.splice(0, faults.length - KEEP);
}

export const recentFaults = (): Fault[] => [...faults];

export const clearFaults = (): void => void faults.splice(0);

/** Collect what no module boundary catches. */
export function watchFaults(target: Window = window): void {
  target.addEventListener('error', (e) => recordFault('window', e.error ?? e.message));
  target.addEventListener('unhandledrejection', (e) => recordFault('promise', e.reason));
}
