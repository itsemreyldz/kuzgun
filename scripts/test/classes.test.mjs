import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name) => readFileSync(new URL(`../../shared-ui/src/${name}`, import.meta.url), 'utf8').replace(/\r/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
/** Classes a stylesheet gives a rule of their own; a later one would quietly change the earlier one's elements. */
const owned = (css) => [...css.matchAll(/(?<=^|[}\n]\n?)(\.kz-[\w-]+) \{/g)].filter((m) => !/,\s*$/.test(css.slice(0, m.index))).map((m) => m[1]);

test('every class of ours is defined in one place', () => {
  const all = [...owned(read('index.css')), ...owned(read('surfaces.css'))];
  assert.ok(all.length > 40, String(all.length));
  assert.deepEqual(all.filter((name, i) => all.indexOf(name) !== i), []);
});
