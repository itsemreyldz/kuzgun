import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/surfaces.css', 'utf8');
const page = readFileSync('src/components/StartPage.tsx', 'utf8');

/** How far below its sheet the shadow is drawn: the engine takes three deviations, and one is half the blur. */
function reach(selector: string): number {
  const cast = css.split(selector).slice(1).map((after) => /^ \{[^}]*--kz-cast: (-?\d+)px (-?\d+)px (-?\d+)px;/.exec(after)).find(Boolean)!;
  const [down, blur, spread] = cast.slice(1).map(Number) as [number, number, number];
  return down + 1.5 * blur + spread;
}

describe('the shadows of the glass on the start page', () => {
  // Where one reached the sheet below, the engine painted that strip of glass twice.
  it('end before the next sheet', () => {
    expect(page).toContain('flex-col gap-6'); // 24px
    expect(reach('\n:root')).toBeLessThan(24);
    expect(css).toMatch(/\.kz-modules \{[^}]*gap: 14px/);
    expect(reach('\n.kz-modules')).toBeLessThan(14);
  });
});
