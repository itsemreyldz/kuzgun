import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CanvasPage from './CanvasPage';
import { addToBoard } from './add';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import type { Board } from '../../lib/types';
import { newCard } from './model';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const board = (over: Partial<Board> = {}): Board => ({ id: 'p1', name: 'Tatil', cards: [], links: [], updated_ms: 5, ...over });
const saved = () => b.boardSave.mock.calls.at(-1)![0];

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.boardsList.mockResolvedValue([]);
  b.boardSave.mockResolvedValue(undefined);
  b.boardRemove.mockResolvedValue(undefined);
  useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs: [makeTab({ id: 't', view: 'canvas' })], activeTabId: 't' });
});

describe('canvas page', () => {
  it('makes a board, adds and joins cards, saves after the changes stop and on leaving', async () => {
    const user = userEvent.setup();
    const view = render(<CanvasPage />);
    await user.click(await screen.findByRole('button', { name: 'Yeni pano' }));
    expect(saved().name).toBe('Pano 1');
    await user.click(screen.getByRole('button', { name: 'Not kartı' }));
    await user.click(screen.getByRole('button', { name: 'Tablo kartı' }));
    const [first, second] = screen.getAllByRole('button', { name: 'Bağla' });
    await user.click(first!);
    await user.click(second!);
    expect(screen.getAllByTestId('canvas-link')).toHaveLength(1);
    await user.type(screen.getByLabelText('Not metni'), 'bilet al');
    await waitFor(() => expect(saved().cards.find((c) => c.kind === 'note')?.text).toBe('bilet al'), { timeout: 2000 });
    expect(saved().links).toHaveLength(1);

    // Removing a card takes its line; leaving writes what is pending.
    await user.click(screen.getAllByRole('button', { name: 'Kartı sil' })[0]!);
    expect(screen.queryByTestId('canvas-link')).toBeNull();
    view.unmount();
    expect(saved().cards).toHaveLength(1);
    expect(saved().links).toEqual([]);
  });

  it('moves a card with the arrow keys and deletes a board only after asking', async () => {
    b.boardsList.mockResolvedValue([board({ cards: [{ ...newCard('note', 100, 100), id: 'n1' }] })]);
    render(<CanvasPage />);
    const bar = await screen.findByLabelText('Not: ok tuşlarıyla taşıyın');
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    await waitFor(() => expect(saved().cards[0]).toMatchObject({ x: 120, y: 100 }), { timeout: 2000 });
    await userEvent.click(screen.getByRole('button', { name: 'Panoyu sil' }));
    expect(b.boardRemove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Sil' }));
    expect(b.boardRemove).toHaveBeenCalledWith('p1');
    expect(screen.getByText(/Henüz pano yok/)).toBeInTheDocument();
  });

  it('takes steps back and forward, one for each pause, and keeps places through zooming', async () => {
    const user = userEvent.setup();
    b.boardsList.mockResolvedValue([board({ cards: [{ ...newCard('note', 100, 100), id: 'n1' }] })]);
    const view = render(<CanvasPage />);
    const bar = await screen.findByLabelText('Not: ok tuşlarıyla taşıyın');
    expect(screen.getByRole('button', { name: 'Geri al' })).toBeDisabled();
    // Three presses in a row are one move.
    for (let i = 0; i < 3; i++) fireEvent.keyDown(bar, { key: 'ArrowRight' });
    await waitFor(() => expect(saved().cards[0]).toMatchObject({ x: 160, y: 100 }), { timeout: 2000 });
    await user.click(screen.getByRole('button', { name: 'Kartı sil' }));
    expect(screen.queryByLabelText('Not metni')).toBeNull();
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(screen.getByLabelText('Not metni')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Uzaklaştır' }));
    await user.click(screen.getByRole('button', { name: 'Yakınlaştır' }));
    await user.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(saved().cards[0]).toMatchObject({ x: 100, y: 100 }), { timeout: 2000 });
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    await waitFor(() => expect(saved().cards[0]).toMatchObject({ x: 160, y: 100 }), { timeout: 2000 });
    // Typing belongs to its own field.
    fireEvent.keyDown(screen.getByLabelText('Not metni'), { key: 'z', ctrlKey: true });
    view.unmount();
    expect(saved().cards[0]).toMatchObject({ x: 160, y: 100 });
  });

  it('asks the window for a page for a web card that fits, and gives it back on leaving', async () => {
    const wide = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    const high = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
    b.boardsList.mockResolvedValue([board({ cards: [{ ...newCard('web', 0, 0), id: 'w1' }] })]);
    const view = render(<CanvasPage />);
    await userEvent.type(await screen.findByLabelText('Kartın adresi'), 'ornek.com{Enter}');
    await waitFor(() => expect(useUI.getState().canvasPages).toEqual([{ id: 'card-w1', url: 'https://ornek.com/' }]));
    expect(screen.getByTestId('canvas-live')).toHaveAttribute('data-pane-id', 'card-w1');
    // Smaller than full size: the picture goes, the loaded page stays.
    await userEvent.click(screen.getByRole('button', { name: 'Uzaklaştır' }));
    expect(screen.queryByTestId('canvas-live')).toBeNull();
    expect(useUI.getState().canvasPages).toHaveLength(1);
    act(() => view.unmount());
    expect(useUI.getState().canvasPages).toEqual([]);
    wide.mockRestore();
    high.mockRestore();
  });

  it('receives quotes from elsewhere on the board worked on last', async () => {
    b.boardsList.mockResolvedValue([board({ updated_ms: 1 }), board({ id: 'p2', name: 'İş', updated_ms: 9, cards: [{ ...newCard('note', 0, 0), w: 300 }] })]);
    expect(await addToBoard('quote', { text: 'alıntı' })).toBe('İş');
    expect(saved().id).toBe('p2');
    expect(saved().cards.at(-1)).toMatchObject({ kind: 'quote', text: 'alıntı', x: 324 });
  });
});
