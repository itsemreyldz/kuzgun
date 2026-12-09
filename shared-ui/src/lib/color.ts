import { tx } from './lang';
// WCAG colour helpers for Theme Studio (pure, unit-tested).

export function isHexColor(s: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(s);
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function luminance(hex: string): number {
  if (!isHexColor(hex)) return 0;
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG 2.x contrast ratio between two #RRGGBB colours (1…21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** `hex` mixed `share` (0-1) of the way towards black. */
export function darken(hex: string, share: number): string {
  if (!isHexColor(hex)) return hex;
  const n = parseInt(hex.slice(1), 16);
  const part = (shift: number) => Math.round(((n >> shift) & 255) * (1 - share));
  return '#' + [16, 8, 0].map((shift) => part(shift).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** `accent`, darkened just enough to read as text (4.5:1) on every one of `surfaces`. */
export function legibleOn(accent: string, surfaces: readonly string[]): string {
  for (let share = 0; share < 1; share += 0.02) {
    const colour = darken(accent, share);
    if (surfaces.every((surface) => contrastRatio(colour, surface) >= 4.5)) return colour;
  }
  return '#000000';
}

/** Black or white, whichever reads better on `bg`. */
export function readableOn(bg: string): '#000000' | '#ffffff' {
  return contrastRatio(bg, '#000000') >= contrastRatio(bg, '#ffffff') ? '#000000' : '#ffffff';
}

export const PRESETS: { name: string; accent: string; ghost: string }[] = [
  { get name() {
    return tx('Soğuk Zümrüt');
  }, accent: '#10B981', ghost: '#E11D48' },
  { get name() {
    return tx('Çelik Mavisi');
  }, accent: '#38BDF8', ghost: '#E11D48' },
  { get name() {
    return tx('Kehribar');
  }, accent: '#F59E0B', ghost: '#E11D48' },
  { get name() {
    return tx('Grafit Mor');
  }, accent: '#A78BFA', ghost: '#E11D48' },
];
