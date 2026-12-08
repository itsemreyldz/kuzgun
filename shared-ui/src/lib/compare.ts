import { tx } from './lang';
import type { Product } from './types';

/** A price as a number, whichever way the page writes it: "1.299,90 TL", "$1,299.90", "199.9". */
export function priceValue(text: string): number | null {
  const raw = text.replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  if (!raw) return null;
  const last = Math.max(raw.lastIndexOf(','), raw.lastIndexOf('.'));
  const mark = raw[last];
  const tail = raw.length - last - 1;
  // One kind of separator before exactly three digits groups thousands.
  const grouping = last < 0 || (tail === 3 && !raw.includes(mark === ',' ? '.' : ','));
  const value = grouping ? Number(raw.replace(/[.,]/g, '')) : Number(`${raw.slice(0, last).replace(/[.,]/g, '')}.${raw.slice(last + 1)}`);
  return Number.isFinite(value) ? value : null;
}

/** Which column is cheapest; none unless two prices in the same currency can be compared. */
export function cheapest(products: (Product | null)[]): number | null {
  const priced = products.flatMap((p, i) => {
    const value = p ? priceValue(p.price) : null;
    return value === null ? [] : [{ i, value, currency: p!.currency.toUpperCase() }];
  });
  if (priced.length < 2 || new Set(priced.map((p) => p.currency).filter(Boolean)).size > 1) return null;
  return priced.reduce((best, p) => (p.value < best.value ? p : best)).i;
}

/** Every feature name any page gave, once, in the order first seen. */
export function featureNames(products: (Product | null)[]): string[] {
  const seen = new Map<string, string>();
  for (const p of products)
    for (const [name] of p?.features ?? []) {
      const key = name.toLocaleLowerCase('tr-TR');
      if (!seen.has(key)) seen.set(key, name);
    }
  return [...seen.values()];
}

export const feature = (p: Product | null, name: string): string =>
  p?.features.find(([n]) => n.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'))?.[1] ?? '';

/** Rows of the board: label, then one cell per page. */
export function boardRows(products: (Product | null)[]): string[][] {
  const row = (label: string, cell: (p: Product) => string) => [label, ...products.map((p) => (p ? cell(p) : ''))];
  return [
    row(tx('Ürün'), (p) => p.title),
    row(tx('Fiyat'), (p) => (p.price ? `${p.price} ${p.currency}`.trim() : '')),
    row(tx('Puan'), (p) => p.rating),
    ...featureNames(products).map((name) => row(name, (p) => feature(p, name))),
  ].filter((r) => r.slice(1).some(Boolean));
}
