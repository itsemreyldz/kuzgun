import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from './bridge';
import { buildSpecs, panes } from './panes';
import { resetBridgeMock } from '../test/bridgeMock';

vi.mock('./bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const box = { x: 0, y: 96, w: 1000, h: 500 };
const frame = () => new Promise<void>((r) => setTimeout(r, 40));

beforeEach(() => {
  resetBridgeMock();
  panes.reset();
});

describe('panes controller', () => {
  it('sends only live pages even with 100 placeholders, then closes the last page', async () => {
    const idle = Array.from({ length: 100 }, (_, i) => ({ id: String(i), url: '', isPrivate: false }));
    panes.setTabs([...idle, { id: 'live', url: 'https://a.example/', isPrivate: false }]);
    panes.setRect('live', box);
    await frame();
    expect(b.panesSync).toHaveBeenLastCalledWith([{ id: 'live', url: 'https://a.example/', private: false, rect: box }]);
    panes.setTabs(idle);
    await frame();
    expect(b.panesSync).toHaveBeenLastCalledWith([]);
  });

  it('recovers a dropped layout without needing a second user action', async () => {
    b.panesSync.mockRejectedValueOnce(new Error('transient'));
    panes.setTabs([{ id: 'a', url: 'https://a.example/', isPrivate: false }]);
    await vi.waitFor(() => expect(b.panesSync).toHaveBeenCalledTimes(2));
    expect(b.panesSync.mock.calls[1]).toEqual(b.panesSync.mock.calls[0]);
  });

  it('describes visible, hidden and start-page tabs', () => {
    panes.setTabs([
      { id: 'a', url: 'https://a.example/', isPrivate: false },
      { id: 'b', url: 'https://b.example/', isPrivate: true },
      { id: 'c', url: '', isPrivate: false },
    ]);
    panes.setRect('a', box);
    expect(buildSpecs()).toEqual([
      { id: 'a', url: 'https://a.example/', private: false, rect: box },
      { id: 'b', url: 'https://b.example/', private: true, rect: null },
      { id: 'c', url: '', private: false, rect: null },
    ]);
  });

  it('rounds fractional boxes so layout jitter does not spam the shell', () => {
    panes.setTabs([{ id: 'a', url: 'https://a.example/', isPrivate: false }]);
    panes.setRect('a', { x: 0.4, y: 95.6, w: 999.5, h: 500.2 });
    expect(buildSpecs()[0]!.rect).toEqual({ x: 0, y: 96, w: 1000, h: 500 });
  });

  it('stops automatic retries and reports a persistent failure, then accepts the next layout', async () => {
    const report = vi.fn();
    const off = panes.onSyncFailure(report);
    b.panesSync.mockRejectedValueOnce(new Error('first')).mockRejectedValueOnce(new Error('second'));
    panes.setTabs([{ id: 'a', url: 'https://a.example/', isPrivate: false }]);
    await vi.waitFor(() => expect(report).toHaveBeenCalledOnce());
    await new Promise((r) => setTimeout(r, 300));
    expect(b.panesSync).toHaveBeenCalledTimes(2);
    panes.setTabs([]);
    await frame();
    expect(b.panesSync).toHaveBeenLastCalledWith([]);
    off();
  });

  it('ignores an obsolete frame on reset and lets the user retry a failed layout', async () => {
    const tab = { id: 'a', url: 'https://a.example/', isPrivate: false };
    panes.setTabs([tab]);
    panes.reset();
    await frame();
    expect(b.panesSync).not.toHaveBeenCalled();
    const report = vi.fn();
    const off = panes.onSyncFailure(report);
    b.panesSync.mockRejectedValueOnce(new Error('first')).mockRejectedValueOnce(new Error('second'));
    panes.setTabs([tab]);
    await vi.waitFor(() => expect(report).toHaveBeenCalledOnce());
    panes.setTabs([{ ...tab }]);
    await frame();
    expect(b.panesSync).toHaveBeenCalledTimes(2);
    expect(panes.retryFailed()).toBe(true);
    await vi.waitFor(() => expect(b.panesSync).toHaveBeenCalledTimes(3));
    expect(panes.retryFailed()).toBe(false);
    off();
  });

  it('any open overlay hides every page; closing the last one restores them', () => {
    panes.setTabs([{ id: 'a', url: 'https://a.example/', isPrivate: false }]);
    panes.setRect('a', box);
    panes.suspend('xray', true);
    panes.suspend('ring', true);
    expect(buildSpecs()[0]!.rect).toBeNull();
    panes.suspend('xray', false);
    expect(buildSpecs()[0]!.rect).toBeNull(); // the ring is still open
    panes.suspend('ring', false);
    expect(buildSpecs()[0]!.rect).toEqual(box);
  });

  it('coalesces bursts into one call and skips identical states', async () => {
    panes.setTabs([{ id: 'a', url: 'https://a.example/', isPrivate: false }]);
    panes.setRect('a', box);
    panes.setRect('a', { ...box, w: 900 });
    await frame();
    expect(b.panesSync).toHaveBeenCalledTimes(1);
    expect(b.panesSync.mock.calls[0]![0]).toEqual([{ id: 'a', url: 'https://a.example/', private: false, rect: { ...box, w: 900 } }]);

    panes.setRect('a', { ...box, w: 900 }); // same box again
    await frame();
    expect(b.panesSync).toHaveBeenCalledTimes(1);
  });

  it('sends one call at a time and re-sends the newest state afterwards', async () => {
    let release!: () => void;
    b.panesSync.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    panes.setTabs([{ id: 'a', url: 'https://a.example/', isPrivate: false }]);
    panes.setRect('a', box);
    await frame();
    panes.suspend('theme', true); // arrives while the first call is in flight
    await frame();
    expect(b.panesSync).toHaveBeenCalledTimes(1);
    release();
    await frame();
    expect(b.panesSync).toHaveBeenCalledTimes(2);
    expect(b.panesSync.mock.calls[1]![0][0]!.rect).toBeNull();
  });

  it('retries the same state after a failed sync', async () => {
    b.panesSync.mockRejectedValueOnce(new Error('boom'));
    panes.setTabs([{ id: 'a', url: 'https://a.example/', isPrivate: false }]);
    await frame();
    panes.setRect('a', box);
    await frame();
    expect(b.panesSync).toHaveBeenCalledTimes(2);
  });

  it('forgets boxes of tabs that no longer exist', () => {
    panes.setTabs([{ id: 'a', url: 'https://a.example/', isPrivate: false }]);
    panes.setRect('a', box);
    panes.setTabs([]);
    expect(panes.rectOf('a')).toBeUndefined();
  });
});
