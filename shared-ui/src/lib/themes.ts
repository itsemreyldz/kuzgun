import { contrastRatio, luminance, oklchHex } from './color';
import { mark } from './lang';
import type { DarkPreset, LightPreset, ThemePreset } from './types';

/** The colours a look is made of. Everything else (lines, washes, wells) is mixed from these in CSS. */
export interface Palette {
  /** Behind everything. */
  ground: string;
  /** Cards, menus, panels. */
  surface: string;
  /** What stands on a surface. */
  raised: string;
  ink: string;
  dim: string;
  accent: string;
}

export interface Look {
  name: string;
  palette: Palette;
  /** A look of 2.x: offered only to those who still wear it. */
  legacy?: true;
}

/* Porcelain and midnight are the brand's own pair: Porselen, Gece, Çivit and İris of Telek. */
const light: Record<Exclude<LightPreset, 'adaptive'>, Look> = {
  porcelain: { name: mark('Porselen'), palette: { ground: '#FAF9F4', surface: '#FFFFFF', raised: '#F1EFE8', ink: '#121625', dim: '#565A6B', accent: '#394BA8' } },
  glacier: { name: mark('Buzul'), palette: { ground: '#EDF8FB', surface: '#FBFEFF', raised: '#E0F0F4', ink: '#0F1D20', dim: '#495F65', accent: '#07698E' } },
  lavender: { name: mark('Lavanta'), palette: { ground: '#F6F4FF', surface: '#FDFDFF', raised: '#EDEAFA', ink: '#1B1923', dim: '#5C586A', accent: '#6A48B9' } },
  champagne: { name: mark('Şampanya'), palette: { ground: '#FBF5EB', surface: '#FFFDFB', raised: '#F4ECDD', ink: '#1F1A10', dim: '#635948', accent: '#844B07' } },
  rose_quartz: { name: mark('Pembe kuvars'), palette: { ground: '#FEF2F4', surface: '#FFFDFD', raised: '#F9E8EA', ink: '#231719', dim: '#6A5457', accent: '#A13155' } },
  white: { name: mark('Saf Beyaz'), legacy: true, palette: { ground: '#FFFFFF', surface: '#F7F7F9', raised: '#EDEDF1', ink: '#111114', dim: '#4B4B55', accent: '#047857' } },
};

const dark: Record<Exclude<DarkPreset, 'adaptive'>, Look> = {
  graphite: { name: mark('Grafit'), palette: { ground: '#17181B', surface: '#232428', raised: '#2D2F34', ink: '#F5F5F7', dim: '#A7ABB4', accent: '#86A6FF' } },
  midnight: { name: mark('Gece yarısı'), palette: { ground: '#121625', surface: '#1B2033', raised: '#262C42', ink: '#FAF9F4', dim: '#AEB4C7', accent: '#BFCBFF' } },
  ocean: { name: mark('Okyanus'), palette: { ground: '#041D26', surface: '#0C2834', raised: '#153441', ink: '#F2F6F7', dim: '#A1B5BE', accent: '#56D2DF' } },
  forest: { name: mark('Orman'), palette: { ground: '#0E1A13', surface: '#18261E', raised: '#223128', ink: '#F3F6F4', dim: '#A5B6AB', accent: '#6FD395' } },
  obsidian: { name: mark('Obsidyen'), palette: { ground: '#08090A', surface: '#131416', raised: '#1E1F22', ink: '#F4F4F6', dim: '#A3A5AC', accent: '#C9CDD8' } },
  titanium: { name: mark('Titanyum'), palette: { ground: '#2E2B28', surface: '#3A3634', raised: '#46423F', ink: '#F7F4F2', dim: '#D0C8C2', accent: '#DBB68D' } },
  onyx: { name: mark('Kuzgun Gece'), legacy: true, palette: { ground: '#09090B', surface: '#0D0E12', raised: '#15161C', ink: '#ECECEF', dim: '#A1A1AA', accent: '#10B981' } },
  frost: { name: mark('Buzlu Kristal'), legacy: true, palette: { ground: '#0B1018', surface: '#121A26', raised: '#1B2636', ink: '#ECECEF', dim: '#A1A1AA', accent: '#38BDF8' } },
  emerald: { name: mark('Zümrüt Gölge'), legacy: true, palette: { ground: '#050B08', surface: '#0A1410', raised: '#11201A', ink: '#ECECEF', dim: '#A1A1AA', accent: '#10B981' } },
  oled: { name: mark('Saf OLED Siyah'), legacy: true, palette: { ground: '#000000', surface: '#000000', raised: '#0C0C0E', ink: '#ECECEF', dim: '#A1A1AA', accent: '#10B981' } },
};

/** The tone "Adaptive" has without a picture: the blue of the default pair. */
export const RESTING_HUE = 265;

/** The look that takes its tone from the wallpaper. Lightness is fixed, so every hue stays readable. */
export function adaptivePalette(side: 'light' | 'dark', hue: number): Palette {
  return side === 'light'
    ? {
        ground: oklchHex(0.972, 0.012, hue),
        surface: oklchHex(0.995, 0.003, hue),
        raised: oklchHex(0.945, 0.018, hue),
        ink: oklchHex(0.22, 0.02, hue),
        dim: oklchHex(0.47, 0.028, hue),
        accent: oklchHex(0.48, 0.13, hue),
      }
    : {
        ground: oklchHex(0.205, 0.018, hue),
        surface: oklchHex(0.255, 0.02, hue),
        raised: oklchHex(0.3, 0.022, hue),
        ink: oklchHex(0.97, 0.004, hue),
        dim: oklchHex(0.76, 0.02, hue),
        accent: oklchHex(0.79, 0.11, hue),
      };
}

export function paletteOf(side: 'light' | 'dark', preset: ThemePreset, hue = RESTING_HUE): Palette {
  if (preset === 'adaptive') return adaptivePalette(side, hue);
  const looks: Partial<Record<ThemePreset, Look>> = side === 'light' ? light : dark;
  return (looks[preset] ?? (side === 'light' ? light.porcelain : dark.midnight)).palette;
}

/** The looks of a side, "Adaptive" last; those of 2.x only for a vault that `wears` one. */
export function looksOf(side: 'light' | 'dark', wears: ThemePreset): [ThemePreset, string][] {
  const own = Object.entries(side === 'light' ? light : dark) as [ThemePreset, Look][];
  return [...own.filter(([id, look]) => !look.legacy || id === wears).map(([id, look]): [ThemePreset, string] => [id, look.name]), ['adaptive', mark('Uyumlu')]];
}

export const surfacesOf = (p: Palette): readonly string[] => [p.ground, p.surface, p.raised];

const blend = (top: string, under: string, share: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(top.slice(i, i + 2), 16) * share + parseInt(under.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('');

/** The window's frame (tab strip, status bar), as surfaces.css mixes it. */
export const frameOf = (p: Palette, side: 'light' | 'dark') => (side === 'light' ? blend(p.ink, p.ground, 0.065) : blend('#000000', p.ground, 0.24));

/** Where the dim text has to read as well: key labels and chosen rows, on the frame and on a menu. */
export const washesOf = (p: Palette, side: 'light' | 'dark') => [frameOf(p, side), p.raised].map((under) => blend(side === 'light' ? '#000000' : '#ffffff', under, 0.07));

/** The quietest text that still reads (4.5:1) on every surface and on the frame: the dim text, moved towards the ground. */
export function faintOf(p: Palette): string {
  const grounds = [...surfacesOf(p), frameOf(p, luminance(p.ground) > 0.4 ? 'light' : 'dark')];
  let best = p.dim;
  for (let share = 0.02; share < 0.4; share += 0.02) {
    const next = blend(p.ground, p.dim, share);
    if (grounds.some((s) => contrastRatio(next, s) < 4.6)) break;
    best = next;
  }
  return best;
}
