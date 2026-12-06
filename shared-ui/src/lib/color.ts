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

/** Black or white, whichever reads better on `bg`. */
export function readableOn(bg: string): '#000000' | '#ffffff' {
  return contrastRatio(bg, '#000000') >= contrastRatio(bg, '#ffffff') ? '#000000' : '#ffffff';
}

export const PRESETS: { name: string; accent: string; ghost: string }[] = [
  { name: 'Quantum Mint', accent: '#00FFB4', ghost: '#FF2A5F' },
  { name: 'Ion Blue', accent: '#4CC9FF', ghost: '#FF2A5F' },
  { name: 'Solar Amber', accent: '#FFC53D', ghost: '#FF4D4D' },
  { name: 'Violet Pulse', accent: '#B794FF', ghost: '#FF5C8A' },
];
