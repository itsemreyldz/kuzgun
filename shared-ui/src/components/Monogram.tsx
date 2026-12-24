import type { CSSProperties } from 'react';
import { locale } from '../lib/lang';
import { siteOf } from '../lib/site';
import { hostOf } from '../lib/url';

interface Site {
  url: string;
  title: string;
}

/** The site's own name: tr.wikipedia.org is known as wikipedia, not as tr. */
const nameOf = (site: Site): string => siteOf(site.url) || hostOf(site.url).replace(/^www\./, '') || site.title;

/** One-letter site mark. Favicons are not fetched: that would be an extra request per site. */
export function monogram(site: Site): string {
  const first = nameOf(site).trim()[0] ?? '·';
  // An address has no Turkish letters: instagram begins with I, not with İ.
  return siteOf(site.url) ? first.toUpperCase() : first.toLocaleUpperCase(locale());
}

/** The sheen of a raven's feather runs from green through blue to violet: a site always gets the same place on it. */
const FIRST_HUE = 155;
const HUES = 145;

export function hueOf(name: string): number {
  let hash = 0;
  for (const c of name) hash = Math.imul(hash ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  // Short names differ only in the low bits; the multiplication carries that into the whole range.
  return FIRST_HUE + Math.floor((Math.imul(hash, 0x9e3779b1) >>> 0) / 2 ** 32 * HUES);
}

/** The mark on its own tile. The caller gives the size; the colour is worked out from the address alone. */
export function Monogram({ site, className = '' }: { site: Site; className?: string }) {
  return (
    <span aria-hidden="true" className={`kz-mono grid shrink-0 place-items-center font-semibold ${className}`} style={{ '--h': hueOf(nameOf(site)) } as CSSProperties}>
      {monogram(site)}
    </span>
  );
}
