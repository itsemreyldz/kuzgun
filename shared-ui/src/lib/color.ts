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

/** OKLCH as #RRGGBB; a colour outside the screen's range loses chroma, never lightness. */
export function oklchHex(l: number, c: number, h: number): string {
  const curve = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  const angle = (h * Math.PI) / 180;
  for (let chroma = c; ; chroma = chroma < 0.0005 ? 0 : chroma * 0.96) {
    const a = chroma * Math.cos(angle);
    const b = chroma * Math.sin(angle);
    const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
      -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
      -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
    ];
    if (chroma === 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005)) {
      return '#' + rgb.map((v) => Math.round(255 * curve(Math.min(1, Math.max(0, v)))).toString(16).padStart(2, '0')).join('').toUpperCase();
    }
  }
}

/** The OKLCH hue of a colour, or null for a grey. */
export function hueOf(hex: string): number | null {
  if (!isHexColor(hex)) return null;
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [channel((n >> 16) & 255), channel((n >> 8) & 255), channel(n & 255)];
  const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const p = 1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z;
  const q = 0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z;
  return Math.hypot(p, q) < 0.012 ? null : (Math.atan2(q, p) * 180) / Math.PI + (q < 0 ? 360 : 0);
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
