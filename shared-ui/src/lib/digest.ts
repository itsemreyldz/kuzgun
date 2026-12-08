// Two small summaries made only from what is already in memory: where the last
// session stopped, and what the shield saved this week.

import { tx, locale } from './lang';
import type { SessionTab } from './types';

/** A page title without the site name most pages append to it. */
const subjectOf = (title: string): string => {
  const [first] = title.split(/\s+[-–—|•]\s+/);
  const text = (first ?? title).trim() || title.trim();
  return text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text;
};

/** "Kuzgunlar, Uçak bileti ve 3 konu daha" */
export function sessionLine(tabs: Pick<SessionTab, 'title'>[]): string {
  const subjects = [...new Set(tabs.map((t) => subjectOf(t.title)).filter(Boolean))];
  const shown = subjects.slice(0, 2).join(', ');
  const rest = subjects.length - 2;
  return rest > 0 ? tx('{0} ve {1} konu daha', shown, rest) : shown;
}

// Averages for one blocked request. They are estimates and the card says so.
export const BYTES_PER_BLOCK = 60_000;
export const SECONDS_PER_BLOCK = 0.05;

export function savedData(blocked: number): string {
  const mb = (blocked * BYTES_PER_BLOCK) / 1_000_000;
  if (mb >= 1000) return `${(mb / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 })} GB`;
  return `${mb.toLocaleString(locale(), { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
}

export function savedTime(blocked: number): string {
  const seconds = Math.round(blocked * SECONDS_PER_BLOCK);
  if (seconds < 60) return `${seconds} sn`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} dk` : `${Math.floor(minutes / 60)} sa ${minutes % 60} dk`;
}
