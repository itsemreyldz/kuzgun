import { tx, locale } from './lang';
// Instant answers for the address bar: arithmetic, units, colours and money.
// Everything is worked out here; only a currency question needs the day's rates,
// which the shell downloads as one public file (the typed text is never sent).

import type { Rates } from './types';

export interface Answer {
  /** What is shown. */
  text: string;
  /** What a click puts on the clipboard. */
  copy: string;
  note?: string;
  /** The rates of the day are not allowed yet: a click allows them. */
  asks?: true;
}

const number = (n: number, digits = 6) => n.toLocaleString(locale(), { maximumFractionDigits: digits });
const parseNumber = (s: string) => Number(s.replace(',', '.'));

// ───────────────────────────── arithmetic ─────────────────────────────

/** `+ - * / ( )` and `%` ("18%" is 0.18). Never `eval`. */
export function calculate(input: string): number | null {
  const text = input.replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '.');
  if (!/^[\d.+\-*/()%]+$/.test(text) || !/[\d)%][+\-*/]/.test(text) || /^\d+(-\d+)+$/.test(text)) return null;
  let at = 0;
  let depth = 0;
  const peek = () => text[at];

  const factor = (): number => {
    if (++depth > 100) throw new Error('too deep');
    let value: number;
    if (peek() === '-') {
      at++;
      value = -factor();
    } else if (peek() === '+') {
      at++;
      value = factor();
    } else if (peek() === '(') {
      at++;
      value = sum();
      if (text[at++] !== ')') throw new Error('unbalanced');
    } else {
      const match = /^(\d+(\.\d*)?|\.\d+)/.exec(text.slice(at));
      if (!match) throw new Error('number expected');
      at += match[0].length;
      value = Number(match[0]);
    }
    while (peek() === '%') {
      at++;
      value /= 100;
    }
    depth--;
    return value;
  };
  const term = (): number => {
    let value = factor();
    while (peek() === '*' || peek() === '/') value = text[at++] === '*' ? value * factor() : value / factor();
    return value;
  };
  const sum = (): number => {
    let value = term();
    while (peek() === '+' || peek() === '-') value = text[at++] === '+' ? value + term() : value - term();
    return value;
  };

  try {
    const value = sum();
    return at === text.length && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

// ───────────────────────────── units ─────────────────────────────

/** `[kind, size in the kind's base unit]`. */
const UNITS: Record<string, [string, number]> = {
  mm: ['length', 0.001],
  cm: ['length', 0.01],
  m: ['length', 1],
  km: ['length', 1000],
  mil: ['length', 1609.344],
  inç: ['length', 0.0254],
  fit: ['length', 0.3048],
  g: ['mass', 1],
  kg: ['mass', 1000],
  ton: ['mass', 1_000_000],
  lb: ['mass', 453.59237],
  ons: ['mass', 28.349523125],
  'm²': ['area', 1],
  'km²': ['area', 1_000_000],
  dönüm: ['area', 1000],
  hektar: ['area', 10_000],
  ml: ['volume', 0.001],
  l: ['volume', 1],
  galon: ['volume', 3.785411784],
  mb: ['data', 1],
  gb: ['data', 1024],
  tb: ['data', 1_048_576],
  '°c': ['heat', 0],
  '°f': ['heat', 0],
};
const UNIT_NAMES: Record<string, string> = {
  m2: 'm²', km2: 'km²', metrekare: 'm²', ha: 'hektar', mi: 'mil', mile: 'mil', miles: 'mil', inch: 'inç', in: 'inç', inc: 'inç', ft: 'fit', feet: 'fit', lbs: 'lb',
  pound: 'lb', oz: 'ons', litre: 'l', lt: 'l', gal: 'galon', c: '°c', f: '°f', santigrat: '°c', fahrenheit: '°f',
};

const CONVERSION = /^(-?\d+(?:[.,]\d+)?)\s*([°a-zçğıöşü$€£₺]+[²2]?)\s*(?:\s(?:kaç|to|in|=)\s|→|->|\s)\s*([°a-zçğıöşü$€£₺]+[²2]?)\??$/;

function split(input: string): { amount: number; from: string; to: string } | null {
  const match = CONVERSION.exec(input.trim().toLocaleLowerCase('tr-TR').replace(/ı̇/g, 'i'));
  return match ? { amount: parseNumber(match[1]!), from: match[2]!, to: match[3]! } : null;
}

function convertUnit(input: string): Answer | null {
  const parts = split(input);
  if (!parts) return null;
  const from = UNIT_NAMES[parts.from] ?? parts.from;
  const to = UNIT_NAMES[parts.to] ?? parts.to;
  const a = UNITS[from];
  const b = UNITS[to];
  if (!a || !b || a[0] !== b[0] || from === to) return null;
  const value =
    a[0] === 'heat' ? (from === '°c' ? parts.amount * 1.8 + 32 : (parts.amount - 32) / 1.8) : (parts.amount * a[1]) / b[1];
  return { text: `${number(parts.amount)} ${from} = ${number(value, 4)} ${to}`, copy: number(value, 4) };
}

// ───────────────────────────── colours ─────────────────────────────

function colour(input: string): Answer | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim());
  if (!match) return null;
  const hex = match[1]!.length === 3 ? [...match[1]!].map((c) => c + c).join('') : match[1]!;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  if (d) {
    const [x, y, z] = [r / 255, g / 255, b / 255];
    h = max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  }
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const rgb = `rgb(${r}, ${g}, ${b})`;
  return { text: `${rgb} · hsl(${Math.round(h * 60)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`, copy: rgb, note: `#${hex.toUpperCase()}` };
}

// ───────────────────────────── money ─────────────────────────────

const MONEY_NAMES: Record<string, string> = {
  tl: 'TRY', '₺': 'TRY', lira: 'TRY', dolar: 'USD', $: 'USD', euro: 'EUR', avro: 'EUR', '€': 'EUR', sterlin: 'GBP', '£': 'GBP',
  frank: 'CHF', yen: 'JPY', ruble: 'RUB',
};
const CODES = new Set(['TRY', 'USD', 'EUR', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD', 'DKK', 'SEK', 'NOK', 'SAR', 'KWD', 'RUB', 'CNY', 'AZN', 'AED', 'KRW']);

export function moneyQuery(input: string): { amount: number; from: string; to: string } | null {
  const parts = split(input);
  if (!parts) return null;
  const code = (name: string) => MONEY_NAMES[name] ?? name.toUpperCase();
  const from = code(parts.from);
  const to = code(parts.to);
  return CODES.has(from) && CODES.has(to) && from !== to ? { amount: parts.amount, from, to } : null;
}

export function moneyAnswer(query: { amount: number; from: string; to: string }, rates: Rates): Answer | null {
  const a = rates.lira_per[query.from];
  const b = rates.lira_per[query.to];
  if (!a || !b) return null;
  const value = (query.amount * a) / b;
  return {
    text: `${number(query.amount, 2)} ${query.from} = ${number(value, 2)} ${query.to}`,
    copy: number(value, 2),
    note: tx('TCMB satış kuru, {0}', rates.date),
  };
}

/** The answer that needs nothing from outside, if the input is such a question. */
export function localAnswer(input: string): Answer | null {
  const value = calculate(input);
  if (value !== null) return { text: `= ${number(value)}`, copy: number(value) };
  return colour(input) ?? convertUnit(input);
}
