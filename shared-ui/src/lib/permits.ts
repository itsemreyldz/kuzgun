// What the page on screen may use, and what it asked for.
import type { Tab } from './types';
import type { Grant, Want } from './types/sites';
import { locale, mark, tx } from './lang';

export const WANTS: { what: Want; name: string }[] = [
  { what: 'camera', name: mark('Kamera') },
  { what: 'microphone', name: mark('Mikrofon') },
  { what: 'location', name: mark('Konum') },
  { what: 'clipboard', name: mark('Panoyu okuma') },
];

export const wantName = (what: Want): string => tx(WANTS.find((w) => w.what === what)!.name);

export function originOf(url: string | undefined): string {
  if (!url) return '';
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : '';
  } catch {
    return '';
  }
}

/** The account a tab is in, in the shell's words (panes/sites.rs). */
export const scopeOf = (t: Pick<Tab, 'isPrivate' | 'container' | 'tunnel'>): string => `${t.isPrivate}/${t.container ?? ''}/${t.tunnel ?? ''}`;

export function grantsFor(tab: Tab | null | undefined, grants: Grant[]): Grant[] {
  const origin = originOf(tab?.url);
  return tab && origin ? grants.filter((g) => g.origin === origin && g.scope === scopeOf(tab)) : [];
}

export const clock = (ms: number): string => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

export const untilText = (until: number | null): string => (until === null ? tx('Kasa kilitlenene kadar') : tx('{0} saatine kadar', clock(until)));

export function sizeText(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  return `${n.toLocaleString(locale(), { maximumFractionDigits: n < 10 && i > 0 ? 1 : 0 })} ${units[i]}`;
}
