import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from '../audit.mjs';
import { inspect } from '../doctor.mjs';

test('the repository passes its own audit: sizes, secrets, paths, unfinished code', () => {
  assert.deepEqual(audit(), []);
});

test('the doctor reports every group it promises', () => {
  const rows = inspect();
  assert.deepEqual([...new Set(rows.map((r) => r[0]))], ['desktop', 'e2e', 'android', 'video']);
  for (const [, name, found, hint] of rows) assert.ok(found || hint, name);
});
