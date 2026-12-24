import { inkOver, NO_WALLPAPER, shownPicture } from './wallpapers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { announceTheme, applyTheme, DEFAULT_THEME, resolvedMode } from './theme';
import { adaptivePalette, faintOf, looksOf, paletteOf, surfacesOf, frameOf, washesOf } from './themes';
import { contrastRatio, PRESETS } from './color';
import type { Theme } from './types';

// The stylesheet itself: vitest is set to drop CSS, which also empties a ?raw import.
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

const base: Theme = { ...DEFAULT_THEME, preset: 'onyx', light_preset: 'white', mode: 'obsidian', accent_auto: false, accent: '#10B981' };

/** A fake `prefers-color-scheme: light` the test can flip. */
function osScheme(light: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: light,
    media: '(prefers-color-scheme: light)',
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.spyOn(window, 'matchMedia').mockReturnValue(query as unknown as MediaQueryList);
  return {
    flip(next: boolean) {
      query.matches = next;
      listeners.forEach((fn) => fn());
    },
    listening: () => listeners.size,
  };
}

/** The `--name: value` pairs of the rule whose selector is `selector`. */
function rule(selector: string): Record<string, string> {
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} is in index.css`).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim().replace(/\s*\/\*.*$/, '')]));
}

beforeEach(() => {
  document.documentElement.removeAttribute('data-mode');
  document.documentElement.removeAttribute('style');
});
afterEach(() => vi.restoreAllMocks());

describe('theme mode', () => {
  it('light and dark are fixed, whatever the system says', () => {
    osScheme(true);
    applyTheme({ ...base, mode: 'obsidian' });
    expect(document.documentElement.dataset.mode).toBe('dark');
    osScheme(false);
    applyTheme({ ...base, mode: 'light' });
    expect(document.documentElement.dataset.mode).toBe('light');
  });

  it('Follow system takes the system look now and when it changes, without a timer', () => {
    const os = osScheme(false);
    applyTheme({ ...base, mode: 'system' });
    expect(document.documentElement.dataset.mode).toBe('dark');
    os.flip(true);
    expect(document.documentElement.dataset.mode).toBe('light');
    os.flip(false);
    expect(document.documentElement.dataset.mode).toBe('dark');
    // Leaving "system" stops listening: a later flip must not change a fixed look.
    applyTheme({ ...base, mode: 'obsidian' });
    expect(os.listening()).toBe(0);
    os.flip(true);
    expect(document.documentElement.dataset.mode).toBe('dark');
  });

  it('listens once however often the theme is applied', () => {
    const os = osScheme(false);
    for (let i = 0; i < 5; i++) applyTheme({ ...base, mode: 'system' });
    expect(os.listening()).toBe(1);
  });

  it('resolvedMode tells what is shown', () => {
    osScheme(true);
    expect(resolvedMode('system')).toBe('light');
    expect(resolvedMode('obsidian')).toBe('dark');
    expect(resolvedMode('light')).toBe('light');
  });

  it('on a light look an accent is darkened until text in it can be read, and left alone on Obsidian', () => {
    for (const accent of [...PRESETS.map((p) => p.accent), '#FFFF00', '#00FFB4', '#FFFFFF']) {
      applyTheme({ ...base, mode: 'light', accent });
      const effective = document.documentElement.style.getPropertyValue('--kz-accent-ink');
      for (const surface of surfacesOf(paletteOf('light', 'white'))) {
        expect(contrastRatio(effective, surface), `${accent} → ${effective} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
      const on = document.documentElement.style.getPropertyValue('--kz-on-accent');
      expect(contrastRatio(on, effective), `${on} on ${effective}`).toBeGreaterThanOrEqual(4.5);
    }
    applyTheme({ ...base, mode: 'obsidian', accent: '#10B981' });
    expect(document.documentElement.style.getPropertyValue('--kz-accent-ink')).toBe('#10B981');
  });
});

describe('glass', () => {
  it('takes its blur from the theme, in px', () => {
    applyTheme({ ...base, glass_blur: 0 });
    expect(document.documentElement.style.getPropertyValue('--kz-glass-blur')).toBe('0px');
    applyTheme({ ...base, glass_blur: 36 });
    expect(document.documentElement.style.getPropertyValue('--kz-glass-blur')).toBe('36px');
    applyTheme({ ...base, glass_blur: 400 });
    expect(document.documentElement.style.getPropertyValue('--kz-glass-blur')).toBe('48px');
  });

  it('is built from blur and saturation, a specular edge and the panel opacity, all in index.css', () => {
    const glass = css.slice(css.indexOf('.glass {'), css.indexOf('}', css.indexOf('.glass {')));
    expect(glass).toMatch(/backdrop-filter:\s*blur\(var\(--kz-glass-blur\)\)\s*saturate\(180%\)/);
    expect(glass).toMatch(/--kz-glass-a/);
    expect(glass).toMatch(/inset 0 1px 0 var\(--kz-spec\)/);
    expect(rule(':root')['--kz-spec']).toBeTruthy();
    expect(rule(":root[data-mode='light']")['--kz-spec']).toBeTruthy();
  });
});

describe('telling the window which look is shown', () => {
  it('says it once per change, and again when the system flips under "system"', () => {
    const os = osScheme(false);
    const heard: [string, boolean][] = [];
    announceTheme(({ mode, light }) => heard.push([mode, light]));
    applyTheme({ ...base, mode: 'system' });
    applyTheme({ ...base, mode: 'system', accent: '#38BDF8' });
    expect(heard).toEqual([['system', false]]);
    os.flip(true);
    expect(heard.at(-1)).toEqual(['system', true]);
    applyTheme({ ...base, mode: 'obsidian' });
    expect(heard.at(-1)).toEqual(['obsidian', false]);
    announceTheme(null);
    applyTheme({ ...base, mode: 'light' });
    expect(heard).toHaveLength(3);
  });
});

describe('the palettes', () => {
  const sides = ['light', 'dark'] as const;
  const names = { light: ['porcelain', 'glacier', 'lavender', 'champagne', 'rose_quartz', 'adaptive'], dark: ['graphite', 'midnight', 'ocean', 'forest', 'obsidian', 'titanium', 'adaptive'] };

  it('are the twelve of Lykia, and an older look only for the one who wears it', () => {
    for (const side of sides) expect(looksOf(side, 'adaptive').map(([id]) => id)).toEqual(names[side]);
    expect(new Set([...names.light, ...names.dark]).size).toBe(12);
    expect(looksOf('dark', 'frost').map(([id]) => id)).toContain('frost');
  });

  it.each(sides)('read at 4.5:1 or better on every surface: %s', (side) => {
    const hues = Array.from({ length: 24 }, (_, i) => i * 15);
    const old = side === 'light' ? (['white'] as const) : (['onyx', 'frost', 'emerald', 'oled'] as const);
    const all = [...looksOf(side, 'adaptive').map(([id]) => [id, paletteOf(side, id)] as const), ...old.map((id) => [id, paletteOf(side, id)] as const), ...hues.map((h) => [`adaptive ${h}`, adaptivePalette(side, h)] as const)];
    for (const [id, p] of all) {
      for (const surface of washesOf(p, side)) expect(contrastRatio(p.dim, surface), `${id}: dim on a key label ${surface}`).toBeGreaterThanOrEqual(4.5);
      for (const surface of [...surfacesOf(p), frameOf(p, side)]) {
        for (const [what, colour] of [['ink', p.ink], ['dim', p.dim], ['faint', faintOf(p)], ['accent', p.accent]] as const) {
          // On the frame the accent only colours icons, never words.
          if (what === 'accent' && surface === frameOf(p, side)) { expect(contrastRatio(colour, surface)).toBeGreaterThanOrEqual(3); continue; }
          expect(contrastRatio(colour, surface), `${id}: ${what} on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('match index.css for the pair a new vault starts with, so the first frame is already right', () => {
    for (const [selector, p] of [[':root', paletteOf('dark', DEFAULT_THEME.preset)], [":root[data-mode='light']", paletteOf('light', DEFAULT_THEME.light_preset)]] as const) {
      const written = rule(selector);
      expect([written['--kz-bg'], written['--kz-surface'], written['--kz-raised'], written['--kz-ink'], written['--kz-ink-dim']].map((c) => c?.toUpperCase())).toEqual([p.ground, p.surface, p.raised, p.ink, p.dim].map((c) => c.toUpperCase()));
    }
  });

  it('use the colour scheme the engine uses for scrollbars and form controls', () => {
    expect(css).toMatch(/:root\[data-mode='light'\][^}]*color-scheme:\s*light/);
  });
});

describe('what stands on a wallpaper', () => {
  const choice = (id: string, more = {}) => ({ ...NO_WALLPAPER, id, ...more });
  it('is drawn light on a dark picture and dark on a light one', () => {
    expect(inkOver(choice('lykia'), 'light')).toBe('dark');
    expect(inkOver(choice('lykia'), 'dark')).toBe('light');
    expect(inkOver(choice('aurora'), 'light')).toBe('light');
    expect(inkOver(choice('wave'), 'dark')).toBe('dark');
  });
  it('follows the darkening the user adds', () => expect(inkOver(choice('wave', { dim: 80 }), 'light')).toBe('light'));
});

describe('going between light and dark', () => {
  it('holds the fades of the controls only while the colours are put in place', () => {
    const root = document.createElement('div');
    const held: [string, boolean][] = [];
    const watch = new Proxy(root.style, {
      get: (style, key) => {
        const v = Reflect.get(style, key) as unknown;
        if (key !== 'setProperty') return typeof v === 'function' ? v.bind(style) : v;
        return (name: string, value: string) => (held.push([name, 'flipping' in root.dataset]), style.setProperty(name, value));
      },
    });
    Object.defineProperty(root, 'style', { value: watch });
    applyTheme({ ...base, mode: 'obsidian' }, root);
    expect(held.length).toBeGreaterThan(0);
    expect(held.some(([, on]) => on)).toBe(false);
    held.length = 0;
    applyTheme({ ...base, mode: 'light' }, root);
    expect(held.length).toBeGreaterThan(0);
    expect(held.every(([, on]) => on)).toBe(true);
    expect('flipping' in root.dataset).toBe(false);
  });

  it('dissolves once when a choice is applied and then saved, into the newest theme', () => {
    const waiting: (() => void)[] = [];
    const start = vi.fn((update: () => void) => (waiting.push(update), { ready: Promise.resolve() }));
    Object.defineProperty(document, 'startViewTransition', { value: start, configurable: true });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    try {
      const root = document.createElement('div');
      applyTheme({ ...base, mode: 'obsidian' }, root);
      applyTheme({ ...base, mode: 'light' }, root);
      applyTheme({ ...base, mode: 'light', accent: '#345FE5' }, root);
      expect(start).toHaveBeenCalledTimes(1);
      waiting[0]!();
      expect(root.dataset.mode).toBe('light');
      expect(root.style.getPropertyValue('--kz-accent')).toBe('#345FE5');
      applyTheme({ ...base, mode: 'obsidian' }, root);
      expect(start).toHaveBeenCalledTimes(2);
      waiting[1]!();
      expect(root.dataset.mode).toBe('dark');
    } finally {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(document, 'startViewTransition');
    }
  });
});

it('a wallpaper this version does not have is no picture', () => {
  expect(shownPicture({ ...NO_WALLPAPER, id: 'lykia' })?.id).toBe('lykia');
  expect(shownPicture({ ...NO_WALLPAPER, id: 'own' })?.id).toBe('own');
  for (const id of ['', 'lykia-dusk', 'from-a-later-one']) expect(shownPicture({ ...NO_WALLPAPER, id })).toBeNull();
});
