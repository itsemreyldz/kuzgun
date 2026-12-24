import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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

it.each(['b', 'c'])('never leaves private or cancelled tab copies (%s)', id => {
  const animation = {} as Animation;
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate');
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: () => animation });
  try {
    render(<TabStrip />);
    act(() => useUI.setState(s => ({ tabs: s.tabs.filter(t => t.id !== id) })));
    if (id === 'c') {
      expect(document.querySelector('[inert].kz-tab')).toBeTruthy();
      animation.oncancel?.(new Event('cancel') as AnimationPlaybackEvent);
    }
    expect(document.querySelector('[inert].kz-tab')).toBeNull();
  } finally {
    if (original) Object.defineProperty(HTMLElement.prototype, 'animate', original);
    else Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  }
});
