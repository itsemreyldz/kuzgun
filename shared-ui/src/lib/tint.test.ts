import { describe, expect, it } from 'vitest';
import { contrastRatio } from './color';
import { mixHex, tintedSurfaces, TINT_MAX } from './tint';

const DARK = { bg: '#09090b', surface: '#0d0e12', raised: '#15161c', ink: '#ececef', faint: '#85858f' };
const LIGHT = { bg: '#ffffff', surface: '#f7f7f9', raised: '#ededf1', ink: '#111114', faint: '#62626c' };

/** Every corner and the middle of the colour cube: the colours a site is likeliest to name. */
const TINTS = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff', '#808080', '#1da1f2', '#ff4500', '#ffd600', '#10b981', '#e11d48'];

describe('mixing', () => {
  it('goes from the first colour to the second', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixHex('#102030', '#ffffff', 0)).toBe('#102030');
  });
});

describe('the toolbar colour taken from a site', () => {
  for (const [name, palette] of [['Obsidian', DARK], ['Pure White', LIGHT]] as const) {
    it(`${name}: text stays readable on every surface whatever colour the site names`, () => {
      for (const tint of TINTS) {
        const t = tintedSurfaces(palette, tint);
        for (const surface of [t.bg, t.surface, t.raised]) {
          expect(contrastRatio(palette.ink, surface), `${tint}: ink on ${surface}`).toBeGreaterThanOrEqual(7);
          expect(contrastRatio(palette.faint, surface), `${tint}: faint on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }

  it('a site colour shows, gently: some of it, never more than the cap', () => {
    const t = tintedSurfaces(DARK, '#1da1f2');
    expect(t.bg).not.toBe(DARK.bg);
    expect(t.share).toBeGreaterThan(0);
    expect(t.share).toBeLessThanOrEqual(TINT_MAX);
  });

  it('a colour that would hurt the faint text is shown less, not at full strength', () => {
    // White lifts a dark surface towards the faint text: only a little of it can be mixed in.
    const t = tintedSurfaces(DARK, '#ffffff');
    expect(t.share).toBeGreaterThan(0);
    expect(t.share).toBeLessThan(TINT_MAX);
    const free = tintedSurfaces(DARK, '#1da1f2');
    expect(free.share).toBeGreaterThan(t.share);
  });

  it('an unusable colour changes nothing', () => {
    for (const bad of ['', 'red', '#12', 'javascript:alert(1)', '#gggggg']) {
      expect(tintedSurfaces(DARK, bad).share, bad).toBe(0);
    }
  });
});
