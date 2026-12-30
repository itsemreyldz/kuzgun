import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetUIForTests, useUI } from '../../store';
import { makeTab } from '../../store/model';
import { resetBridgeMock } from '../../test/bridgeMock';
import { makeVault } from '../../test/vaultFixture';
import { DropZones, HOLD_MS } from './DropZones';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const ui = () => useUI.getState();
const tab = (id: string, isPrivate = false) => ({ ...makeTab({ id, isPrivate }), id, url: `https://${id}.example/`, title: id });
beforeEach(() => {
  vi.useFakeTimers();
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [tab('a'), tab('b'), tab('gizli', true)], activeTabId: 'a' });
  render(<DropZones />);
});
afterEach(() => vi.useRealTimers());

const lift = (id: string) => {
  act(() => ui().setDragTab(id));
  const zone = screen.getByTestId('drop-zones');
  zone.getBoundingClientRect = () => ({ left: 0, width: 1000 }) as DOMRect;
  return zone;
};
const over = (zone: HTMLElement, x: number) => {
  const e = createEvent.dragOver(zone);
  Object.defineProperty(e, 'clientX', { value: x });
  fireEvent(zone, e);
};
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

it('opens beside the page when a tab is held at the edge', () => {
  const zone = lift('b');
  over(zone, 950);
  wait(HOLD_MS - 50);
  over(zone, 960);
  expect(screen.queryByText('Sağda aç')).toBeNull();
  wait(60);
  expect(screen.getByText('Sağda aç')).toBeInTheDocument();
  fireEvent.drop(zone);
  expect(ui().split).toMatchObject({ enabled: true, left: 'a', right: 'b' });
  expect(ui().tabs.map((t) => t.id)).toEqual(['a', 'b', 'gizli']);
  expect(ui().dragTab).toBeNull();
});

it('does nothing for a tab that passes by, is dropped in the middle, or is let go with Esc', () => {
  let zone = lift('b');
  over(zone, 20);
  wait(200);
  over(zone, 500);
  wait(1000);
  fireEvent.drop(zone);
  expect(ui().split.enabled).toBe(false);
  zone = lift('b');
  over(zone, 20);
  wait(100);
  fireEvent.drop(zone);
  expect(ui().split.enabled).toBe(false);
  zone = lift('b');
  over(zone, 20);
  // Esc: the engine ends the drag without a drop.
  act(() => ui().setDragTab(null));
  wait(1000);
  expect(screen.queryByTestId('drop-zones')).toBeNull();
  expect(ui().split.enabled).toBe(false);
});

it('never sets a private page beside an ordinary one', () => {
  act(() => ui().splitWith('gizli', 'right'));
  const other = ui().tabs.find((t) => t.id === ui().split.left)!;
  expect(other).toMatchObject({ isPrivate: true, url: '' });
  act(() => ui().selectTab('a'));
  expect(ui().split.enabled).toBe(false);
  act(() => ui().splitWith('b', 'right'));
  expect(ui().split).toMatchObject({ enabled: true, left: 'a', right: 'b' });
});
