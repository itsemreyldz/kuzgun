import { expect, it } from 'vitest';
import { prefetchTarget } from './AddressBar';

it('only treats real addresses as prefetch targets', () => {
  expect(prefetchTarget('kuzgun nedir', undefined)).toBeNull();
  expect(prefetchTarget('do', undefined)).toBeNull();
  expect(prefetchTarget('example.org', undefined)).toBe('https://example.org/');
});
