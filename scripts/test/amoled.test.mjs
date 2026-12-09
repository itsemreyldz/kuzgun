import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// The Android night extension's content script, loaded as a module for its pure rule.
const night = createRequire(import.meta.url)('../../android-client/app/src/main/assets/amoled/night.js');

test('only an already dark page background is made pure black', () => {
  for (const dark of ['rgb(18, 18, 18)', 'rgb(32, 33, 36)', 'rgba(0, 0, 0, 1)', 'rgb(0, 0, 0)']) assert.equal(night.isDark(dark), true, dark);
  for (const light of ['rgb(255, 255, 255)', 'rgb(240, 240, 240)', 'rgb(0, 120, 255)', 'rgba(0, 0, 0, 0)', 'transparent', 'garbage', '']) assert.equal(night.isDark(light), false, light);
});

test('the script never inverts colours with a filter', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../android-client/app/src/main/assets/amoled/night.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /filter\s*:|invert\(/);
});
