import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { announceTheme, applyTheme, resolvedMode } from './theme';
import { contrastRatio, PRESETS } from './color';
import type { Theme } from './types';

// The stylesheet itself: vitest is set to drop CSS, which also empties a ?raw import.
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

const base: Theme = { preset: 'onyx', mode: 'obsidian', accent: '#10B981', ghost_accent: '#E11D48', glass_opacity: 0.92, glass_blur: 24, site_tint: true };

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
  it('Pure White and Obsidian are fixed, whatever the system says', () => {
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

  it('on Pure White an accent is darkened until text in it can be read, and left alone on Obsidian', () => {
    const light = rule(":root[data-mode='light']");
    for (const accent of [...PRESETS.map((p) => p.accent), '#FFFF00', '#00FFB4', '#FFFFFF']) {
      applyTheme({ ...base, mode: 'light', accent });
      const effective = document.documentElement.style.getPropertyValue('--kz-accent-ink');
      for (const surface of [light['--kz-bg']!, light['--kz-surface']!, light['--kz-raised']!]) {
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
    announceTheme((mode, light) => heard.push([mode, light]));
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

describe('the Pure White palette in index.css', () => {
  const light = rule(":root[data-mode='light']");
  const surfaces = ['--kz-bg', '--kz-surface', '--kz-raised'] as const;

  it('defines every colour the dark palette does', () => {
    for (const name of ['--kz-bg', '--kz-surface', '--kz-raised', '--kz-faint', '--kz-ink', '--kz-ink-dim', '--kz-wash']) {
      expect(light[name], name).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  it('reads at 4.5:1 or better: text, dim text and faint text on every surface', () => {
    for (const surface of surfaces) {
      for (const text of ['--kz-ink', '--kz-ink-dim', '--kz-faint'] as const) {
        expect(contrastRatio(light[text]!, light[surface]!), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps the same for the dark palette, so one bad edit cannot pass for the other', () => {
    const dark = rule(':root');
    for (const surface of surfaces) {
      for (const text of ['--kz-ink', '--kz-ink-dim', '--kz-faint'] as const) {
        expect(contrastRatio(dark[text]!, dark[surface]!), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('is pure white where it says so', () => {
    expect(light['--kz-bg']!.toLowerCase()).toBe('#ffffff');
  });

  it('uses the colour scheme the engine uses for scrollbars and form controls', () => {
    expect(css).toMatch(/:root\[data-mode='light'\][^}]*color-scheme:\s*light/);
  });
});
