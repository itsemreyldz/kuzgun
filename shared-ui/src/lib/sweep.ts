// Which tabs belong to the same piece of research as a chosen one. Decided from
// what is already on screen (addresses, titles, which tab opened which), so
// nothing is read from the pages.

import type { Tab } from './types';

/** Words that say nothing about the subject. */
const FILLER = new Set(
  'about from have more page that their this what when with your google arama search youtube sayfa sayfası nasıl nedir için olan daha gibi veya sonra kadar anasayfa ana'.split(' '),
);

const site = (url: string): string => {
  try {
    const parts = new URL(url).hostname.replace(/^www\./, '').split('.');
    // "example.com.tr" is one site, and so is an IP address.
    if (parts.every((p) => /^\d+$/.test(p))) return parts.join('.');
    const country = parts.length > 2 && parts.at(-1)!.length === 2 && parts.at(-2)!.length <= 3;
    return parts.slice(country ? -3 : -2).join('.');
  } catch {
    return '';
  }
};

const words = (title: string): Set<string> =>
  new Set(
    title
      .toLocaleLowerCase('tr')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 4 && !FILLER.has(w)),
  );

/**
 * Tabs that the sweeper offers to close when `keep` stays: opened from it
 * (directly or further down), on the same site, or sharing two words of the
 * title. Pinned, private and empty tabs are never offered.
 */
export function sweepable(tabs: Tab[], keep: string): Tab[] {
  const main = tabs.find((t) => t.id === keep);
  if (!main?.url) return [];
  const home = site(main.url);
  const subject = words(main.title);
  const family = new Set([keep]);
  // Children can appear before their parents in the strip.
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of tabs) {
      if (t.from && family.has(t.from) && !family.has(t.id)) {
        family.add(t.id);
        grew = true;
      }
    }
  }
  return tabs.filter((t) => {
    if (t.id === keep || !t.url || t.pinned || t.isPrivate) return false;
    if (family.has(t.id) || (home && site(t.url) === home)) return true;
    return [...words(t.title)].filter((w) => subject.has(w)).length >= 2;
  });
}
