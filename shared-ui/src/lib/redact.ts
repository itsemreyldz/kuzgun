import { mark, tx } from './lang';
// Replace personal data and secrets in a text before it is pasted somewhere.

export const HIDDEN = mark('[GİZLENDİ]');

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d > 4 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

/** Turkish identity numbers carry two check digits. */
function identityNumber(value: string): boolean {
  const d = [...value].map(Number);
  if (d.length !== 11 || d[0] === 0) return false;
  const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const even = d[1]! + d[3]! + d[5]! + d[7]!;
  return (((odd * 7 - even) % 10) + 10) % 10 === d[9] && d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}

const RULES: [RegExp, ((match: string) => boolean)?][] = [
  // Keys and tokens first: they may contain what later rules look for.
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g],
  [/\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|xox[abprs]-[\w-]{10,})\b/g],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g, (m) => m.replace(/ /g, '').length >= 15],
  [/\b(?:\d[ -]?){12,18}\d\b/g, (m) => luhn(m.replace(/\D/g, ''))],
  [/(?<![\w+])(?:\+\d{1,3}[ .-]?|0)\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{2}[ .-]?\d{2}(?!\d)/g],
  [/\b\d{11}\b/g, identityNumber],
];

export function redact(text: string): { text: string; count: number } {
  let count = 0;
  const out = RULES.reduce(
    (current, [pattern, check]) =>
      current.replace(pattern, (match: string) => {
        if (check && !check(match)) return match;
        count++;
        return tx(HIDDEN);
      }),
    text,
  );
  return { text: out, count };
}
