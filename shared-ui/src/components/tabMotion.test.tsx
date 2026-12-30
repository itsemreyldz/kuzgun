import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TabStrip } from './TabStrip';
import { Profiler } from 'react';
import { SplitViewManager } from './SplitViewManager';
import { makeTab, resetUIForTests, useUI } from '../store';
import { resetBridgeMock } from '../test/bridgeMock';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({
    phase: 'unlocked',
    activeTabId: 'a',
    tabs: [
      makeTab({ id: 'a', title: 'First' }),
      makeTab({ id: 'b', title: 'Hidden', url: 'https://youtube.com/', isPrivate: true }),
      makeTab({ id: 'c', title: 'Last' }),
    ],
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.querySelectorAll('[inert].kz-tab').forEach(node => node.remove());
  delete document.documentElement.dataset.effects;
});

it('keeps the visible page stable across background tab updates', () => {
  const draw = vi.fn();
  render(<Profiler id="visible" onRender={draw}><SplitViewManager /></Profiler>);
  draw.mockClear();
  act(() => useUI.setState(s => ({ tabs: s.tabs.map(t => t.id === 'b' ? { ...t, title: 'changed' } : t) })));
  expect(draw).not.toHaveBeenCalled();
  act(() => useUI.setState({ activeTabId: 'b' }));
  expect(draw).toHaveBeenCalled();
});

it.each([false, true])('navigates only rendered tabs (vertical=%s)', vertical => {
  useUI.setState({ ambient: 'library' });
  render(<TabStrip vertical={vertical} />);
  expect(screen.getAllByRole('tab')).toHaveLength(2);
  fireEvent.keyDown(screen.getAllByRole('tab')[0]!, { key: vertical ? 'ArrowDown' : 'ArrowRight' });
  expect(useUI.getState().activeTabId).toBe('c');
  expect(screen.getAllByRole('tab')[1]).toHaveFocus();
});

it('does not measure animated tab positions with effects disabled', () => {
  document.documentElement.dataset.effects = 'off';
  const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
  render(<TabStrip />);
  expect(measure.mock.contexts.filter(el => el instanceof HTMLElement && el.hasAttribute('data-flip'))).toHaveLength(0);
});

it.each(['b', 'c'])('leaves no picture of a closed tab (%s)', (id) => {
  const before = document.body.querySelectorAll('.kz-tab').length;
  render(<TabStrip />);
  act(() => useUI.setState((s) => ({ tabs: s.tabs.filter((t) => t.id !== id) })));
  expect(document.body.querySelectorAll('.kz-tab')).toHaveLength(before + 2);
  expect(document.querySelector('[inert].kz-tab')).toBeNull();
});

describe('the slide of the tabs', () => {
  // A strip 100 wide with tabs of 40: the third stands half out of it, the fourth is scrolled away.
  let widths: Record<string, number>;
  let scrolled: number;
  /** How far a slide under way has the tabs from their place. */
  let sliding: number;
  let slid: [string, string][];
  const kept: [string, PropertyDescriptor | undefined][] = [];
  const put = (name: string, value: PropertyDescriptor) => {
    kept.push([name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)]);
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, ...value });
  };
  const left = (id: string) => Object.keys(widths).slice(0, Object.keys(widths).indexOf(id)).reduce((x, k) => x + widths[k]!, 0);

  beforeEach(() => {
    [widths, scrolled, sliding, slid] = [{ a: 40, b: 40, c: 40, d: 40 }, 0, 0, []];
    put('offsetLeft', { get(this: HTMLElement) { return this.dataset.flip ? left(this.dataset.flip) : 0; } });
    put('offsetWidth', { get(this: HTMLElement) { return this.dataset.flip ? widths[this.dataset.flip]! : 100; } });
    put('scrollLeft', { get: () => scrolled, set: (x: number) => (scrolled = x) });
    put('clientWidth', { get: () => 100 });
    put('animate', { value(this: HTMLElement, frames: Keyframe[]) { slid.push([this.dataset.flip ?? 'copy', String(frames[0]!.transform)]); return { cancel: () => undefined } as unknown as Animation; } });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const id = this.dataset.flip;
      return id ? new DOMRect(left(id) - scrolled + sliding, 0, widths[id]!, 32) : new DOMRect(0, 0, 100, 32);
    });
    useUI.setState({ tabs: ['a', 'b', 'c', 'd'].map((id) => makeTab({ id, title: id })) });
    render(<TabStrip />);
    slid.length = 0;
  });
  afterEach(() => {
    for (const [name, was] of kept.splice(0)) {
      if (was) Object.defineProperty(HTMLElement.prototype, name, was);
      else Reflect.deleteProperty(HTMLElement.prototype, name);
    }
  });
  const retitle = () => act(() => useUI.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === 'b' ? { ...t, title: `${t.title}+` } : t)) })));

  it('moves only the tabs somebody can see', () => {
    widths.a = 50;
    act(() => useUI.setState({ activeTabId: 'b' }));
    expect(slid).toEqual([['b', 'translate(-10px, 0px)'], ['c', 'translate(-10px, 0px)']]);
  });

  const closeKey = (id: string) => document.querySelector<HTMLElement>(`[data-flip="${id}"] [data-close]`)!;
  const ids = () => useUI.getState().tabs.map((t) => t.id);

  it('keeps the width of the tabs while the pointer closes them, and gives it back when it leaves', () => {
    const strip = screen.getByRole('tablist');
    fireEvent.click(closeKey('b'), { detail: 1 });
    expect(ids()).toEqual(['a', 'c', 'd']);
    expect(strip.style.getPropertyValue('--kz-tab')).toBe('40px');
    fireEvent.pointerLeave(strip);
    expect(strip.style.getPropertyValue('--kz-tab')).toBe('');
  });

  it('does not close a tab that has only just slid under a double click', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const key = closeKey('b');
    delete widths.b;
    fireEvent.click(key, { detail: 1 });
    fireEvent.click(closeKey('c'), { detail: 2 });
    const slidingClose = ids();
    now.mockReturnValue(1500);
    fireEvent.click(closeKey('c'), { detail: 1 });
    expect([slidingClose, ids()]).toEqual([['a', 'c', 'd'], ['a', 'd']]);
  });

  it('closes by the keyboard at once, whatever is moving', () => {
    fireEvent.click(closeKey('b'), { detail: 0 });
    fireEvent.click(closeKey('c'), { detail: 0 });
    expect(ids()).toEqual(['a', 'd']);
  });

  it('leaves no copy of a closed tab that nobody saw', () => {
    act(() => useUI.setState((s) => ({ tabs: s.tabs.filter((t) => t.id !== 'd') })));
    expect(slid).toEqual([]);
    expect(document.querySelector('[inert].kz-tab')).toBeNull();
  });

  it('does not take the scrolling of the strip for a move', () => {
    scrolled = 30;
    retitle();
    expect(slid).toEqual([]);
  });

  it('does not slide a second time when something is drawn during a slide', () => {
    widths.a = 50;
    retitle();
    slid.length = 0;
    sliding = -6;
    retitle();
    sliding = 0;
    retitle();
    expect(slid).toEqual([]);
  });

  it('goes on from where a tab is seen when it moves again during its slide', () => {
    widths.a = 50;
    retitle();
    slid.length = 0;
    sliding = -6;
    widths.a = 60;
    retitle();
    expect(slid[0]).toEqual(['b', 'translate(-16px, 0px)']);
  });
});

it('leaves the strip where it is when another tab is closed, and shows the open one when it changes', () => {
  const { container } = render(<TabStrip />);
  const list = container.querySelector<HTMLElement>('[role="tablist"]')!;
  Object.defineProperty(list, 'clientWidth', { value: 150 });
  const stand = () => list.querySelectorAll<HTMLElement>('[data-flip]').forEach((el, i) => { for (const [k, value] of [['offsetLeft', i * 100], ['offsetWidth', 100]] as const) Object.defineProperty(el, k, { configurable: true, value }); });
  stand();
  list.scrollLeft = 30;
  act(() => useUI.setState((s) => ({ tabs: s.tabs.filter((t) => t.id !== 'b') })));
  expect(list.scrollLeft).toBe(30);
  stand();
  act(() => useUI.setState({ activeTabId: 'c' }));
  expect(list.scrollLeft).toBe(50);
});
