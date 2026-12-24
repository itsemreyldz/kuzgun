import { beforeEach, expect, it, vi } from 'vitest';
import { thumbs } from './thumbs';
import { bridge } from './bridge';
import { panes } from './panes';
import { toCover } from './cover';

vi.mock('./bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
vi.mock('./cover', () => ({ pngBlob: () => new Blob(), toCover: vi.fn() }));

beforeEach(() => {
  thumbs.clear();
  panes.reset();
  vi.mocked(toCover).mockReset().mockResolvedValue('thumbnail');
});

function show(ids: string[], isPrivate = false) {
  panes.setTabs(ids.map(id => ({ id, url: 'https://example.test/', isPrivate })));
  for (const id of ids) panes.setRect(id, { x: 0, y: 0, w: 800, h: 600 });
}

it('never requests a thumbnail for a visible private tab', async () => {
  show(['private'], true);
  vi.mocked(bridge.paneScreenshot).mockClear();
  await thumbs.capture('private');
  expect(bridge.paneScreenshot).not.toHaveBeenCalled();
  expect(thumbs.get('private')).toBeUndefined();
});

it('discards screenshots returned after their tabs close before decoding', async () => {
  let finish!: (value: string) => void;
  const pending = new Promise<string>(resolve => { finish = resolve; });
  vi.mocked(bridge.paneScreenshot).mockReturnValue(pending);
  const ids = Array.from({ length: 100 }, (_, i) => String(i));
  show(ids);
  const captures = ids.map(id => thumbs.capture(id));
  ids.forEach(id => thumbs.forget(id));
  finish('image');
  await Promise.all(captures);
  expect(ids.filter(id => thumbs.get(id)).length).toBe(0);
  expect(toCover).not.toHaveBeenCalled();
});

it('keeps the latest capture when an older conversion completes later', async () => {
  show(['page']);
  vi.mocked(bridge.paneScreenshot).mockResolvedValue('image');
  let finish!: (value: string) => void;
  vi.mocked(toCover).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const old = thumbs.capture('page');
  await Promise.resolve();
  await thumbs.capture('page');
  finish('outdated');
  await old;
  expect(thumbs.get('page')).toBe('thumbnail');
});
