import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Profiler } from 'react';
import { TitleStrip } from './Chrome';
import { windowControls } from '../lib/bridge';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import { moved, NewsCard, quickLinks, QuickAccess, QuickNote } from './HomeCards';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
const b = vi.mocked(bridge);
const pins = [
  { url: 'https://bir.example/', title: 'Bir' },
  { url: 'https://iki.example/', title: 'İki' },
];

function unlocked(extra: Record<string, unknown> = {}) {
  const vault = makeVault();
  useUI.setState({ phase: 'unlocked', vault: { ...vault, data: { ...vault.data, ...extra } }, tabs: [makeTab({ id: 'a' })], activeTabId: 'a' });
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('pinned sites', () => {
  it('stops reading bookmarks and history when all slots are full', () => {
    const bookmarks = Array.from({ length: 8 }, (_, i) => ({ url: 'https://site' + i + '.example', title: 'site' }));
    const read = vi.fn(() => 'https://unused.example');
    const extra = { get url() { return read(); }, title: 'extra', visits: 10 };
    expect(quickLinks([...bookmarks, extra], [extra])).toHaveLength(8);
    expect(read).not.toHaveBeenCalled();
  });

  it('does not redraw links on unrelated vault writes', () => {
    unlocked();
    const rendered = vi.fn();
    render(<Profiler id="links" onRender={rendered}><QuickAccess /></Profiler>);
    rendered.mockClear();
    const vault = useUI.getState().vault!;
    act(() => useUI.setState({ vault: { ...vault, data: { ...vault.data } } }));
    expect(rendered).not.toHaveBeenCalled();
  });

  it('coalesces a resize burst and cancels queued work on unmount', async () => {
    vi.useFakeTimers();
    try {
      const controls = vi.mocked(windowControls);
      const view = render(<TitleStrip />);
      await act(async () => {});
      const resize = controls.onResized.mock.calls.at(-1)![0];
      controls.isMaximized.mockClear();
      for (let i = 0; i < 60; i++) resize();
      await act(async () => { await vi.advanceTimersByTimeAsync(20); });
      expect(controls.isMaximized).toHaveBeenCalledTimes(1);
      resize();
      view.unmount();
      await vi.advanceTimersByTimeAsync(20);
      expect(controls.isMaximized).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it('come first in the user order and are not repeated', () => {
    const links = quickLinks([{ url: 'https://iki.example/baska', title: 'Aynı site' }, { url: 'https://uc.example/', title: 'Üç' }], [], pins);
    expect(links.map((l) => [l.title, l.source])).toEqual([['Bir', 'Sabitli'], ['İki', 'Sabitli'], ['Üç', 'Yer imi']]);
    expect(moved([1, 2, 3], 2, 0)).toEqual([3, 1, 2]);
    expect(moved([1, 2], 0, 5)).toEqual([1, 2]);
  });

  it('are reordered by dragging or with Alt and the arrow keys', async () => {
    unlocked({ pins, bookmarks: [] });
    b.pinsSet.mockResolvedValue(makeVault());
    render(<QuickAccess />);
    const card = (name: RegExp) => screen.getByRole('button', { name });
    fireEvent.keyDown(card(/Bir\s*Sabitli/), { key: 'ArrowRight', altKey: true });
    expect(b.pinsSet).toHaveBeenLastCalledWith([pins[1], pins[0]]);

    const items = screen.getAllByRole('listitem');
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(items[1]!, { dataTransfer });
    fireEvent.drop(items[0]!, { dataTransfer });
    await waitFor(() => expect(b.pinsSet).toHaveBeenCalledTimes(2));
  });

  it('can be pinned and unpinned from the card', async () => {
    unlocked({ pins: [pins[0]], bookmarks: [{ id: '1', url: 'https://uc.example/', title: 'Üç', folder: '', created_ms: 0, updated_ms: 0 }] });
    b.pinsSet.mockResolvedValue(makeVault());
    render(<QuickAccess />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Sabitle: Üç' }));
    expect(b.pinsSet).toHaveBeenLastCalledWith([pins[0], { url: 'https://uc.example/', title: 'Üç' }]);
  });
});

describe('news and notes', () => {
  it('fetch headlines only when asked and show the newest first', async () => {
    unlocked({ feeds: [{ url: 'https://h.example/rss', title: 'Haber' }] });
    b.feedNews.mockResolvedValue({
      items: [
        { feed: 'Haber', title: 'Eski', url: 'https://h.example/1', published: '2026-12-01T10:00:00Z' },
        { feed: 'Haber', title: 'Yeni', url: 'https://h.example/2', published: 'Mon, 07 Dec 2026 10:00:00 GMT' },
      ],
      failed: ['Bozuk'],
    });
    render(<NewsCard />);
    expect(b.feedNews).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Haberleri getir' }));
    const titles = (await screen.findAllByText(/^(Eski|Yeni)$/)).map((e) => e.textContent);
    expect(titles).toEqual(['Yeni', 'Eski']);
    expect(screen.getByRole('status')).toHaveTextContent('Bozuk');
  });

  it('adds a feed by its address', async () => {
    unlocked({ feeds: [] });
    b.feedAdd.mockResolvedValue(makeVault());
    render(<NewsCard />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Haber akışı adresi (RSS)'), 'h.example/rss');
    await user.click(screen.getByRole('button', { name: 'Ekle' }));
    expect(b.feedAdd).toHaveBeenCalledWith('h.example/rss');
  });

  it('saves a quick note under its first line', async () => {
    unlocked();
    b.notesSave.mockResolvedValue('n1');
    render(<QuickNote />);
    const user = userEvent.setup();
    await user.type(screen.getByRole('textbox', { name: 'Hızlı not' }), 'Süt al{enter}ve ekmek');
    await user.click(screen.getByRole('button', { name: 'Notu kaydet' }));
    expect(b.notesSave).toHaveBeenCalledWith(null, 'Süt al', 'Süt al\nve ekmek');
    expect(await screen.findByText('Not şifreli kasaya kaydedildi.')).toBeInTheDocument();
  });
});
