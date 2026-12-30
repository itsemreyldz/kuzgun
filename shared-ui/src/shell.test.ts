import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync('src/index.css', 'utf8').replace(/\r\n/g, '\n');

// The hidden radio button of a choice stood below the window's edge, and focusing it scrolled the whole shell away.
it('the window never scrolls, and what stands in a scrolled box belongs to that box', () => {
  expect(css).toMatch(/#root \{\n {2}position: relative;\n {2}overflow: clip;\n\}/);
  expect(css).toMatch(/@layer base \{\n {2}:where\(\.overflow-auto, \.overflow-y-auto, \.overflow-x-auto\) \{\n {4}position: relative;/);
});
