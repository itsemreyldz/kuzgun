import { ATMOSPHERES, NO_ATMOSPHERE } from './atmosphere';
import { isHexColor } from './color';
import { NO_MOVES } from './moves';
import { DEFAULT_THEME } from './theme';
import { looksOf } from './themes';
import type { AtmosphereChoice, Moves, Theme, WallpaperChoice } from './types';
import { NO_WALLPAPER, WALLPAPERS } from './wallpapers';

// A look as a file: a list of named choices, nothing else. It cannot carry styles, scripts or addresses, because only
// the fields below are read and each one must be a value KUZGUN itself could have written.

const KIND = 'kuzgun-theme';
const VERSION = 1;
export const MAX_THEME_BYTES = 16 * 1024;

export function writeTheme(theme: Theme): string {
  // The user's own picture stays in the vault.
  const wallpaper = theme.wallpaper.id === 'own' ? NO_WALLPAPER : theme.wallpaper;
  const { hue: _hue, light: _light, ...choice } = wallpaper;
  return JSON.stringify({ kind: KIND, version: VERSION, theme: { ...theme, wallpaper: choice } }, null, 2);
}

type Check = (value: unknown) => boolean;
const flag: Check = (v) => typeof v === 'boolean';
const colour: Check = (v) => typeof v === 'string' && isHexColor(v);
const among = (...values: string[]): Check => (v) => typeof v === 'string' && values.includes(v);
const within = (low: number, high: number, whole = true): Check => (v) => typeof v === 'number' && v >= low && v <= high && (!whole || Number.isInteger(v));

const FIELDS: Record<Exclude<keyof Theme, 'wallpaper' | 'atmosphere' | 'moves'>, Check> = {
  preset: (v) => looksOf('dark', v as Theme['preset']).some(([id]) => id === v),
  light_preset: (v) => looksOf('light', v as Theme['light_preset']).some(([id]) => id === v),
  mode: among('light', 'obsidian', 'system'),
  accent_auto: flag,
  accent: colour,
  ghost_accent: colour,
  glass_opacity: within(0.3, 0.95, false),
  glass_blur: within(0, 48),
  site_tint: flag,
  tone: among('site', 'wallpaper', 'space'),
  motion: among('off', 'minimal', 'balanced', 'expressive'),
  density: among('compact', 'balanced', 'roomy'),
  corners: among('crisp', 'soft', 'round'),
  text_size: within(85, 130),
};
const PICTURE: Record<Exclude<keyof WallpaperChoice, 'hue' | 'light'>, Check> = {
  id: (v) => v === '' || WALLPAPERS.some((w) => w.id === v),
  x: within(0, 100),
  y: within(0, 100),
  scale: within(100, 300),
  brightness: within(50, 150),
  dim: within(0, 80),
  saturation: within(0, 200),
  blur: within(0, 40),
};

const SCENE: Record<keyof AtmosphereChoice, Check> = {
  id: (v) => v === '' || ATMOSPHERES.some((a) => a.id === v),
  density: within(0, 100),
  speed: within(0, 100),
  wind: within(-100, 100),
  touch: flag,
  play: flag,
  pile: within(0, 100),
  melt: within(0, 100),
  grain: within(0, 100),
  quality: among('auto', 'low', 'balanced', 'high'),
};

const MOVES: Record<keyof Moves, Check> = {
  profile: among('', 'system', 'fast', 'custom'),
  speed: within(50, 200),
  distance: within(0, 200),
  spring: within(0, 100),
  light: within(0, 100),
  tabs: flag,
  panels: flag,
  trace: flag,
  veil: within(50, 150),
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Known fields only. One that is missing takes its default; one that is wrong refuses the file. */
function take<T extends object>(from: unknown, checks: Record<string, Check>, base: T): T | null {
  if (!isRecord(from)) return null;
  const out = { ...base } as Record<string, unknown>;
  for (const [key, ok] of Object.entries(checks)) {
    if (!Object.hasOwn(from, key)) continue;
    if (!ok(from[key])) return null;
    out[key] = from[key];
  }
  return out as T;
}

/** The look in a file, or null when it is not one this version can read. */
export function readTheme(text: string): Theme | null {
  if (text.length > MAX_THEME_BYTES) return null;
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(file) || file.kind !== KIND || file.version !== VERSION || !isRecord(file.theme)) return null;
  const theme = take(file.theme, FIELDS, DEFAULT_THEME);
  const wallpaper = file.theme.wallpaper === undefined ? NO_WALLPAPER : take(file.theme.wallpaper, PICTURE, NO_WALLPAPER);
  const atmosphere = file.theme.atmosphere === undefined ? NO_ATMOSPHERE : take(file.theme.atmosphere, SCENE, NO_ATMOSPHERE);
  // A file from before there were profiles means the word it holds.
  const moves = file.theme.moves === undefined ? { ...NO_MOVES, profile: '' as const } : take(file.theme.moves, MOVES, NO_MOVES);
  return theme && wallpaper && atmosphere && moves && { ...theme, wallpaper, atmosphere, moves };
}
