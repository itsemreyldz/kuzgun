import { mark } from './lang';
import type { WallpaperChoice } from './types';

export interface WallpaperInfo {
  id: string;
  name: string;
  /** OKLCH hue the "Adaptive" look takes from it; null for a grey picture. */
  hue: number | null;
  /** How light it is behind the logo: relative luminance, 0 to 1, measured on the drawing. */
  light: number;
  /** The same for its own dark-side picture (day and dusk). */
  dusk?: number;
}

/** The pictures of the package: our own drawings (scripts/wallpapers.mjs), stored as vectors. */
export const WALLPAPERS: readonly WallpaperInfo[] = [
  { id: 'lykia', name: mark('Lykia kıyısı'), hue: 215, light: 0.85, dusk: 0.06 },
  { id: 'horizon', name: mark('Ufuk'), hue: 290, light: 0.77, dusk: 0.02 },
  { id: 'minimal', name: mark('Sade'), hue: 262, light: 0.82 },
  { id: 'abstract', name: mark('Soyut'), hue: 282, light: 0.09 },
  { id: 'glass', name: mark('Cam'), hue: 235, light: 0.61 },
  { id: 'pastel', name: mark('Pastel'), hue: 350, light: 0.81 },
  { id: 'aurora', name: mark('Kutup ışığı'), hue: 170, light: 0.07 },
  { id: 'ocean', name: mark('Derin okyanus'), hue: 232, light: 0.35 },
  { id: 'mountain', name: mark('Dağ'), hue: 258, light: 0.69 },
  { id: 'landscape', name: mark('Ova'), hue: 95, light: 0.8 },
  { id: 'mono', name: mark('Tek renk'), hue: null, light: 0.82 },
  { id: 'night', name: mark('Gece göğü'), hue: 275, light: 0.01 },
  { id: 'metal', name: mark('Metalik'), hue: null, light: 0.47 },
  { id: 'wave', name: mark('Yumuşak dalga'), hue: 205, light: 0.91 },
];

export const NO_WALLPAPER: WallpaperChoice = { id: '', x: 50, y: 50, scale: 100, brightness: 100, dim: 0, saturation: 100, blur: 0, hue: null, light: 50 };

/** Position and light as they come, keeping what was measured on the user's own picture. */
export const plain = (choice: WallpaperChoice, id: string): WallpaperChoice => ({ ...NO_WALLPAPER, id, hue: choice.hue, light: choice.light });

/** The picture that is drawn. A name this version does not have (a vault or theme file from another one) is no picture: what
 * stands on it must not take its colour from something that is not there. */
export const shownPicture = (choice: WallpaperChoice | undefined): WallpaperChoice | null => (choice && (choice.id === 'own' || WALLPAPERS.some((w) => w.id === choice.id)) ? choice : null);

export function wallpaperHue(choice: WallpaperChoice | undefined): number | null {
  if (!choice?.id) return null;
  return choice.id === 'own' ? choice.hue : (WALLPAPERS.find((w) => w.id === choice.id)?.hue ?? null);
}

/** Whether what stands straight on the picture is drawn dark or light. */
export function inkOver(choice: WallpaperChoice, side: 'light' | 'dark'): 'dark' | 'light' {
  const known = WALLPAPERS.find((w) => w.id === choice.id);
  const own = (side === 'dark' ? known?.dusk : undefined) ?? known?.light ?? choice.light / 100;
  // The brightness filter works on the encoded value, so it counts more than once in the light itself.
  const light = own * (choice.brightness / 100) ** 2.2 * (1 - choice.dim / 100) ** 2.2;
  return light > 0.18 ? 'dark' : 'light';
}
