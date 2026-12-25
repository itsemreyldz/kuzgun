import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from './bridge';
import { resetBridgeMock } from '../test/bridgeMock';
import { buildSpecs, panes } from './panes';
import { useFrozen } from './freeze';

vi.mock('./bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
vi.mock('./nativeShell', () => ({ isNativeShell: () => true }));

const b = vi.mocked(bridge);
const shown = () => buildSpecs().find((s) => s.id === 't1')!.rect !== null;
const settle = () => vi.advanceTimersByTimeAsync(10);

beforeEach(() => {
  vi.useFakeTimers();
  resetBridgeMock();
  panes.reset();
  useFrozen.setState({}, true);
  b.paneScreenshot.mockResolvedValue('AAAA');
  panes.setTabs([{ id: 't1', url: 'https://a.test/', isPrivate: false }]);
  panes.setRect('t1', { x: 0, y: 80, w: 800, h: 500 });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('covering the pages while something is shown over them', () => {
  it('hides private pages without taking a picture', async () => {
    panes.setTabs([{ id: 't1', url: 'https://a.test/', isPrivate: true }]);
    b.paneScreenshot.mockClear();
    const release = panes.cover('modal');
    try {
      await settle();
      expect(b.paneScreenshot).not.toHaveBeenCalled();
      expect(useFrozen.getState()).toEqual({});
      expect(shown()).toBe(false);
    } finally {
      release();
    }
  });

  it('leaves a picture of the page where it was instead of a blank hole', async () => {
    const release = panes.cover('modal');
    await settle();
    expect(useFrozen.getState()['t1']).toBe('data:image/png;base64,AAAA');
    expect(shown()).toBe(false);
    release();
  });

  it('brings the page back and drops the picture once the cover is lifted', async () => {
    const release = panes.cover('modal');
    await settle();
    release();
    expect(shown()).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(useFrozen.getState()).toEqual({});
  });

  it('pictures the page once for covers that overlap, and keeps it until the last one lifts', async () => {
    const first = panes.cover('modal');
    await settle();
    const second = panes.cover('suggest');
    await settle();
    expect(b.paneScreenshot).toHaveBeenCalledTimes(1);
    first();
    await vi.advanceTimersByTimeAsync(200);
    expect(shown()).toBe(false);
    expect(useFrozen.getState()['t1']).toBeDefined();
    second();
    expect(shown()).toBe(true);
  });

  it('does not hide the page while its picture is still being taken for an earlier cover', async () => {
    // A tool is covered by the window and, a moment later, by its own dialog. A hidden page cannot be pictured.
    let finish: () => void = () => {};
    b.paneScreenshot.mockReturnValue(new Promise<string>((done, fail) => (finish = () => (shown() ? done('AAAA') : fail(new Error('hidden'))))));
    const tool = panes.cover('tool');
    const dialog = panes.cover('modal');
    await settle();
    finish();
    await settle();
    expect(useFrozen.getState()['t1']).toBe('data:image/png;base64,AAAA');
    expect(shown()).toBe(false);
    tool();
    expect(shown()).toBe(false);
    dialog();
    expect(shown()).toBe(true);
  });

  it('hides the page for the second cover too when the picture for the first one fails', async () => {
    b.paneScreenshot.mockRejectedValue(new Error('no picture'));
    const tool = panes.cover('tool');
    const dialog = panes.cover('modal');
    await settle();
    tool();
    expect(shown()).toBe(false);
    dialog();
    expect(shown()).toBe(true);
  });

  it('hides the page the plain way when it cannot be pictured', async () => {
    b.paneScreenshot.mockRejectedValue(new Error('no picture'));
    const release = panes.cover('modal');
    await settle();
    expect(useFrozen.getState()).toEqual({});
    expect(shown()).toBe(false);
    release();
    expect(shown()).toBe(true);
  });

  it('leaves nothing hidden when it is lifted before the picture is ready', async () => {
    let finish: (png: string) => void = () => {};
    b.paneScreenshot.mockReturnValue(new Promise<string>((done) => (finish = done)));
    const release = panes.cover('modal');
    release();
    finish('AAAA');
    await vi.advanceTimersByTimeAsync(300);
    expect(shown()).toBe(true);
    expect(useFrozen.getState()).toEqual({});
  });

  it('does nothing to a page that is not on screen', async () => {
    panes.setRect('t1', null);
    const release = panes.cover('modal');
    await settle();
    expect(b.paneScreenshot).not.toHaveBeenCalled();
    release();
  });
});
