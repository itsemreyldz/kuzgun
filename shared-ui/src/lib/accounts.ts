// "Do I have an account here?" answered from what is already on this device.

import type { HistoryEntry } from './types';
import { hostOf } from './url';

const SIGN_IN = /\/(log[-_]?in|sign[-_]?in|signup|sign[-_]?up|register|account|my[-_]?account|giris|giriş|uye|üye|uyelik|üyelik|hesab[ıi]?m?)(\/|\?|\.|$)/i;

const pathOf = (url: string) => {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return '';
  }
};

/** When a sign-in or account page of this site was last visited, if ever. */
export function pastSignIn(url: string, history: HistoryEntry[]): number | null {
  const host = hostOf(url);
  if (!host) return null;
  const found = history.find((h) => hostOf(h.url) === host && SIGN_IN.test(pathOf(h.url)));
  return found ? found.last_visit_ms : null;
}
