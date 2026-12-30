import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import { NavigationButtons } from './chromeParts';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const TRAIL = [
  { entry: 4, title: 'Baş', url: 'https://a.example/', away: -2 },
  { entry: 6, title: '', url: 'https://b.example/liste', away: -1 },
  { entry: 9, title: 'Şimdi', url: 'https://c.example/', away: 0 },
  { entry: 11, title: 'Sonra', url: 'https://d.example/', away: 1 },
];
const settle = () => act(async () => {});

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.paneTrail.mockResolvedValue(TRAIL);
  b.paneTrailGo.mockResolvedValue(undefined);
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a', url: 'https://c.example/' }), makeTab({ id: 'b', url: 'https://z.example/' })], activeTabId: 'a' });
});
afterEach(() => vi.useRealTimers());

describe('the pages a tab came through', () => {
  it('opens on a right click, nearest first, and goes to the chosen entry of that tab', async () => {
    render(<NavigationButtons />);
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Geri' }));
    await settle();
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['b.example/listeb.example', 'Başa.example']);
    fireEvent.click(items[1]!);
    await settle();
    expect(b.paneTrailGo).toHaveBeenCalledWith('a', 4);
    expect(b.paneHistory).not.toHaveBeenCalled();
  });

  it('opens when the button is held, and letting go is then no step back', async () => {
    vi.useFakeTimers();
    render(<NavigationButtons />);
    const forward = screen.getByRole('button', { name: 'İleri' });
    fireEvent.pointerDown(forward, { button: 0 });
    await act(() => vi.advanceTimersByTimeAsync(500));
    fireEvent.pointerUp(forward);
    fireEvent.click(forward);
    expect(screen.getAllByRole('menuitem')).toHaveLength(1);
    expect(b.paneHistory).not.toHaveBeenCalled();
  });

  it('a short press is one step, and asks for no list', async () => {
    render(<NavigationButtons />);
    const back = screen.getByRole('button', { name: 'Geri' });
    fireEvent.pointerDown(back, { button: 0 });
    fireEvent.pointerUp(back);
    fireEvent.click(back);
    await settle();
    expect(b.paneHistory).toHaveBeenCalledWith('a', 'back');
    expect(b.paneTrail).not.toHaveBeenCalled();
  });

  it('a list that arrives after the tab was left is never shown', async () => {
    let answer: (v: typeof TRAIL) => void = () => {};
    b.paneTrail.mockReturnValue(new Promise((r) => (answer = r)));
    render(<NavigationButtons />);
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Geri' }));
    act(() => useUI.setState({ activeTabId: 'b' }));
    await act(async () => answer(TRAIL));
    expect(screen.queryByRole('menuitem')).toBeNull();
  });
});
