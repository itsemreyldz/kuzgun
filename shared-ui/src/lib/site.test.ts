import { expect, it, vi } from 'vitest';
import { hostKey } from './site';
import { groupTabs } from './groups';
import type { Tab } from './types';

it('matches the Rust site key and strips only the exact www label', () => {
  expect(hostKey('https://www.example.com')).toBe('example.com');
  expect(hostKey('https://www2.example.com')).toBe('www2.example.com');
  expect(hostKey('https://wwwxexample.com')).toBe('wwwxexample.com');
  expect(hostKey('about:blank')).toBe('');
  expect(hostKey('not a URL')).toBe('');
});

it('parses each unpinned address once and preserves same-site order', () => {
  const tabs = Array.from({ length: 100 }, (_, i) => ({ id: String(i), url: 'https://a.example/' + i, pinned: !i } as Tab));
  const parse = vi.fn(URL);
  vi.stubGlobal('URL', parse);
  try {
    const rows = groupTabs(tabs, true);
    expect(parse).toHaveBeenCalledTimes(99);
    expect(rows[0]).toEqual({ tab: tabs[0] });
    expect(rows[1]).toMatchObject({ group: { tabs: tabs.slice(1) } });
  } finally {
    vi.unstubAllGlobals();
  }
});
