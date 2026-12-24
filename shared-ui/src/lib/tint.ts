// A site's own colour (its theme-color) in the toolbar, without ever costing the text its contrast.

import { contrastRatio, isHexColor } from './color';

/** The most of a site's colour that is mixed into a surface. */
export const TINT_MAX = 0.22;
/** The same for a tone of the user's own (wallpaper, work space). */
export const TONE_MAX = 0.12;

/** The text colours that must stay readable, and the three surfaces they sit on. */
export interface Palette {
  bg: string;
  surface: string;
  raised: string;
  ink: string;
  faint: string;
}

export interface Tinted {
  bg: string;
  surface: string;
  raised: string;
  /** How much of the site's colour went in (0 = none). */
  share: number;
}

const channels = (hex: string): number[] => [16, 8, 0].map((shift) => (parseInt(hex.slice(1), 16) >> shift) & 255);

/** `from` mixed `share` (0-1) of the way to `to`; both #RRGGBB. */
export function mixHex(from: string, to: string, share: number): string {
  const [a, b] = [channels(from), channels(to)];
  return '#' + a.map((c, i) => Math.round(c + (b[i]! - c) * share).toString(16).padStart(2, '0')).join('');
}

/** A colour with much of its colourfulness taken out, its lightness kept: a loud site stays a hint. */
export function muted(hex: string): string {
  const [r, g, b] = channels(hex);
  const grey = Math.round(0.2126 * r! + 0.7152 * g! + 0.0722 * b!).toString(16).padStart(2, '0');
  return mixHex(hex, `#${grey}${grey}${grey}`, 0.4);
}

/**
 * The surfaces with as much of `tint` mixed in as the text allows: ink keeps 7:1 and faint text
 * 4.5:1 on every one of them. A colour that is not a #RRGGBB leaves the surfaces alone.
 */
export function tintedSurfaces(palette: Palette, tint: string, most: number = TINT_MAX): Tinted {
  const plain: Tinted = { bg: palette.bg, surface: palette.surface, raised: palette.raised, share: 0 };
  if (!isHexColor(tint)) return plain;
  for (let step = Math.round(most * 100); step > 0; step--) {
    const share = step / 100;
    const mixed = { bg: mixHex(palette.bg, tint, share), surface: mixHex(palette.surface, tint, share), raised: mixHex(palette.raised, tint, share) };
    const readable = [mixed.bg, mixed.surface, mixed.raised].every(
      (surface) => contrastRatio(palette.ink, surface) >= 7 && contrastRatio(palette.faint, surface) >= 4.5,
    );
    if (readable) return { ...mixed, share };
  }
  return plain;
}
