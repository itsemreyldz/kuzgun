// Ambient modes (library, home, night) and the digital sunset: what they change,
// as plain data. The store applies it.

import { tx } from './lang';
import { hostOf } from './url';

export type Ambient = 'home' | 'library' | 'night';

export const AMBIENTS: { id: Ambient; label: string; hint: string }[] = [
  { id: 'library', get label() {
    return tx('Kütüphane');
  }, get hint() {
    return tx('Sesleri kapatır, dikkat dağıtan sekmeleri gizler, sayfaları okuma tonuna çeker');
  } },
  { id: 'home', get label() {
    return tx('Ev');
  }, get hint() {
    return tx('Her şey normal: sesler açık, bütün sekmeler görünür');
  } },
  { id: 'night', get label() {
    return tx('Gece');
  }, get hint() {
    return tx('Sesleri kısar, dikkat dağıtan sekmeleri gizler, sayfaları koyu ve sıcak gösterir');
  } },
];

export const ambientOf = (id: Ambient) => AMBIENTS.find((a) => a.id === id)!;

/** Share of its own volume a tab keeps; 0 silences it. */
export const VOLUME_FACTOR: Record<Ambient, number> = { home: 1, library: 0, night: 0.3 };

/** Warm light over pages, in percent (the same scale as "Göz dinlendirme"). */
const WARMTH: Record<Ambient, number> = { home: 0, library: 12, night: 28 };
const SUNSET_WARMTH = 22;

export const warmthFor = (setting: number, ambient: Ambient, sunset: boolean): number =>
  Math.max(setting, WARMTH[ambient], sunset ? SUNSET_WARMTH : 0);

/** Sites whose purpose is to keep you scrolling or watching. */
const DISTRACTING = [
  'youtube.com',
  'x.com',
  'twitter.com',
  'instagram.com',
  'facebook.com',
  'tiktok.com',
  'reddit.com',
  'twitch.tv',
  'kick.com',
  'netflix.com',
  'discord.com',
  'pinterest.com',
  '9gag.com',
  'snapchat.com',
  'threads.net',
];

export function isDistracting(url: string): boolean {
  const host = url ? hostOf(url) : '';
  return !!host && DISTRACTING.some((d) => host === d || host.endsWith(`.${d}`));
}

/** The digital sunset ends at this hour. */
export const SUNRISE_HOUR = 6;

/**
 * Whether it is evening for a sunset chosen as "HH:MM" (afternoon or later), and
 * the next moment that changes. `null` when no valid time is chosen.
 */
export function sunsetState(time: string, now: Date): { on: boolean; next: Date } | null {
  const m = /^(1[2-9]|2[0-3]):([0-5]\d)$/.exec(time);
  if (!m) return null;
  const at = (hours: number, minutes: number, days = 0) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hours, minutes);
  const sunrise = at(SUNRISE_HOUR, 0);
  const sunset = at(Number(m[1]), Number(m[2]));
  if (now < sunrise) return { on: true, next: sunrise };
  if (now < sunset) return { on: false, next: sunset };
  return { on: true, next: at(SUNRISE_HOUR, 0, 1) };
}
