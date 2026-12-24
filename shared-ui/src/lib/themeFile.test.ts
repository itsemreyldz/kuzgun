import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME } from './theme';
import { MAX_THEME_BYTES, readTheme, writeTheme } from './themeFile';
import type { Theme } from './types';

const worn: Theme = { ...DEFAULT_THEME, preset: 'ocean', mode: 'obsidian', accent_auto: false, accent: '#0E9AA7', density: 'compact', text_size: 110, wallpaper: { ...DEFAULT_THEME.wallpaper, id: 'aurora', dim: 20 } };
const file = (theme: object, more = {}) => JSON.stringify({ kind: 'kuzgun-theme', version: 1, theme, ...more });

describe('a theme file', () => {
  it('comes back as it was written', () => expect(readTheme(writeTheme(worn))).toEqual(worn));

  it('leaves the user’s own picture and its tone out', () => {
    const text = writeTheme({ ...worn, wallpaper: { ...worn.wallpaper, id: 'own', hue: 200, light: 10 } });
    expect(text).not.toMatch(/own|hue|light"/);
    expect(readTheme(text)?.wallpaper.id).toBe('');
  });

  it('fills in what is missing and drops what it does not know', () => {
    const read = readTheme(file({ preset: 'forest', css: 'body{display:none}', script: 'alert(1)', wallpaper: { id: 'wave', url: 'https://a.example/x.png' } }));
    expect(read).toEqual({ ...DEFAULT_THEME, preset: 'forest', wallpaper: { ...DEFAULT_THEME.wallpaper, id: 'wave' } });
  });

  it.each([
    ['no JSON', '{'],
    ['another kind', JSON.stringify({ kind: 'x', version: 1, theme: {} })],
    ['a later version', file({}, { version: 2 })],
    ['a colour that is code', file({ accent: 'url(https://a.example)' })],
    ['a number out of range', file({ text_size: 900 })],
    ['an unknown look', file({ preset: 'constructor' })],
    ['a picture from elsewhere', file({ wallpaper: { id: 'https://a.example/x.png' } })],
    ['too much', file({}, { pad: 'x'.repeat(MAX_THEME_BYTES) })],
  ])('refuses %s', (_, text) => expect(readTheme(text)).toBeNull());
});
