import { locale, tx } from './lang';
import type { Product } from './types';

/** A price as a number, whichever way the page writes it: "1.299,90 TL", "$1,299.90", "199.9". */
export function priceValue(text: string): number | null {
  // "120 m2" is a hundred and twenty.
  text = text.replace(/m[²2]/gi, '');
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

const SIGNS: readonly (readonly [RegExp, string])[] = [
  [/₺|\bTL\b|\bTRY\b/i, 'TRY'],
  [/€|\bEUR\b/i, 'EUR'],
  [/£|\bGBP\b/i, 'GBP'],
  [/\$|\bUSD\b/i, 'USD'],
];

/** The money a price is in: what the page says, or the sign in the price. Empty when neither tells. */
export function currencyOf(p: Product): string {
  for (const text of [p.currency, p.price]) {
    const known = SIGNS.find(([sign]) => sign.test(text));
    if (known) return known[1];
  }
  return p.currency.toUpperCase();
}

export type AreaKind = 'net' | 'gross' | 'plain';

/** The floor area of an advertisement. Net and gross are different things; one that does not say which is a third. */
export function areaOf(p: Product, kind: AreaKind): number | null {
  for (const [name, value] of p.features) {
    const said = name.toLocaleLowerCase('tr-TR');
    if (!/m²|m2|metrekare/.test(said) || /fiyat|price|arsa|bahçe/.test(said)) continue;
    const is: AreaKind = /net/.test(said) ? 'net' : /br[üu]t|gross/.test(said) ? 'gross' : 'plain';
    const area = is === kind ? priceValue(value) : null;
    if (area) return area;
  }
  return null;
}

/** The price of a square metre, by the one kind of area that every priced column gives; nothing is worked out from two different kinds. */
export function unitPrices(products: (Product | null)[]): { kind: AreaKind; values: (number | null)[]; currencies: string[] } | null {
  const priced = products.filter((p): p is Product => !!p && priceValue(p.price) !== null);
  if (priced.length < 2) return null;
  const kind = (['net', 'gross', 'plain'] as const).find((k) => priced.every((p) => areaOf(p, k) !== null));
  if (!kind) return null;
  return {
    kind,
    values: products.map((p) => {
      const price = p && priceValue(p.price);
      return p && price !== null ? price! / areaOf(p, kind)! : null;
    }),
    currencies: products.map((p) => (p ? currencyOf(p) : '')),
  };
}

/** Which column is cheapest; none unless two prices in the same currency can be compared. */
export function cheapest(products: (Product | null)[]): number | null {
  const priced = products.flatMap((p, i) => {
    const value = p ? priceValue(p.price) : null;
    return value === null ? [] : [{ i, value, currency: currencyOf(p!) }];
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

const unitName = (kind: AreaKind) => (kind === 'net' ? tx('Metrekare fiyatı (net)') : kind === 'gross' ? tx('Metrekare fiyatı (brüt)') : tx('Metrekare fiyatı'));

/** What a table filled in by hand asks for first. */
export const listingFields = (): string[] => [tx('m² (Net)'), tx('m² (Brüt)'), tx('Oda sayısı'), tx('Konum'), tx('İlan tarihi')];

export type BoardField = 'title' | 'price' | 'rating' | { feature: string };

export const fieldText = (p: Product | null, field: BoardField): string => (!p ? '' : typeof field === 'object' ? feature(p, field.feature) : field === 'price' ? `${p.price} ${p.currency}`.trim() : p[field]);

/** A column with one cell put right by the user. The money is read from what was typed. */
export function corrected(p: Product | null, field: BoardField, text: string): Product {
  const from = p ?? { title: '', price: '', currency: '', rating: '', features: [] };
  if (field === 'price') return { ...from, price: text, currency: '' };
  if (typeof field === 'string') return { ...from, [field]: text };
  const same = (name: string) => name.toLocaleLowerCase('tr-TR') === field.feature.toLocaleLowerCase('tr-TR');
  const features = from.features.some(([name]) => same(name)) ? from.features.map(([name, value]): [string, string] => [name, same(name) ? text : value]) : [...from.features, [field.feature, text] as [string, string]];
  return { ...from, features };
}

/** Rows of the board: label, then one cell per page. */
export function boardRows(products: (Product | null)[]): string[][] {
  const row = (label: string, cell: (p: Product) => string) => [label, ...products.map((p) => (p ? cell(p) : ''))];
  const per = unitPrices(products);
  return [
    row(tx('Ürün'), (p) => p.title),
    row(tx('Fiyat'), (p) => (p.price ? `${p.price} ${p.currency}`.trim() : '')),
    ...(per ? [[unitName(per.kind), ...per.values.map((v, i) => (v === null ? '' : `${v.toLocaleString(locale(), { maximumFractionDigits: 0 })} ${per.currencies[i]}`.trim()))]] : []),
    row(tx('Puan'), (p) => p.rating),
    ...featureNames(products).map((name) => row(name, (p) => feature(p, name))),
  ].filter((r) => r.slice(1).some(Boolean));
}
