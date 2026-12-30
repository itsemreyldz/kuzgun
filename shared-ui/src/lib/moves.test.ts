import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DROP_EASE, motionNow, motionOf, NO_MOVES, PROFILES, profileOf, withProfile } from './moves';
import { applyTheme, DEFAULT_THEME } from './theme';
import type { Motion } from './types';

const root = document.documentElement;
const css = readFileSync('src/index.css', 'utf8');

describe('the seven profiles', () => {
  it.each(PROFILES.map(([id]) => id))('%s is read as it was chosen, with a word an older KUZGUN knows', (id) => {
    const theme = withProfile(DEFAULT_THEME, id);
    expect(profileOf(theme)).toBe(id);
    expect(['off', 'minimal', 'balanced', 'expressive']).toContain(theme.motion);
  });

  it('starts with the system, and a word chosen elsewhere since then wins', () => {
    expect(profileOf(DEFAULT_THEME)).toBe('system');
    const own = withProfile(DEFAULT_THEME, 'custom');
    expect((['off', 'minimal', 'expressive'] as Motion[]).map((motion) => profileOf({ ...own, motion }))).toEqual(['off', 'calm', 'lively']);
  });

  it('is calmer by half the way, faster by 0.72 and swings only where it is lively', () => {
    const of = (id: (typeof PROFILES)[number][0]) => motionOf(withProfile(DEFAULT_THEME, id));
    expect(of('calm').far).toBe(of('balanced').far / 2);
    expect([of('fast').pace, of('fast').spring]).toEqual([0.72, 0]);
    expect(PROFILES.map(([id]) => id).filter((id) => of(id).spring > 0)).toEqual(['lively']);
  });

  it('takes the user’s own numbers only in the user’s own profile', () => {
    const moves = { ...NO_MOVES, speed: 200, distance: 50, spring: 100, light: 0 };
    const own = motionOf(withProfile({ ...DEFAULT_THEME, moves }, 'custom'));
    expect([own.pace, own.far, own.spring, own.light]).toEqual([0.5, 0.5, 1, 0]);
    expect(motionOf(withProfile({ ...DEFAULT_THEME, moves }, 'fast'))).toMatchObject({ pace: 0.72, light: 1 });
  });

  it('puts them on the page in one step with the colours', () => {
    applyTheme({ ...withProfile(DEFAULT_THEME, 'fast'), moves: { ...NO_MOVES, profile: 'fast', tabs: false, veil: 150 } }, root);
    expect(root.style.getPropertyValue('--kz-pace')).toBe('0.72');
    expect(root.style.getPropertyValue('--kz-veil')).toBe('1.5');
    expect(root.hasAttribute('data-still-tabs')).toBe(true);
    expect(motionNow).toMatchObject({ pace: 0.72, tabs: false });
    applyTheme(DEFAULT_THEME, root);
    expect(root.hasAttribute('data-still-tabs')).toBe(false);
  });

  it('swings past the place only where it was asked to', () => {
    expect(DROP_EASE(0)).toBe('cubic-bezier(0.2, 0.75, 0.22, 1)');
    expect(DROP_EASE(1)).toMatch(/, 1\.4, /);
  });

  it('ends together what comes in together', () => {
    // The window and its tabs, a dialog and its shade. A tab that ended a few frames after the window left the engine, once
    // in some forty starts, without the top quarter of the window: no bar, half a mark, until something was drawn anew.
    const time = (name: string) => new RegExp(`animation: ${name} (var\\(--[\\w-]+\\))`).exec(css)?.[1];
    expect(time('kz-tab')).toBe('var(--kz-enter)');
    expect([time('kz-fade'), time('kz-pop')]).toEqual([time('kz-tab'), time('kz-tab')]);
  });
});
