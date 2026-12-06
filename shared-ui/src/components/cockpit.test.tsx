import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge, windowControls } from '../lib/bridge';
import { panes } from '../lib/panes';
import { resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { Tab } from '../lib/types';
import { TopBar } from './Chrome';
import { HudFrame } from './fx';
import { StartPage } from './StartPage';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const wc = vi.mocked(windowControls);
const tab = (id: string, url = '', isPrivate = false): Tab => ({ id, url, title: url || 'Yeni Sekme', isPrivate });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  wc.minimize.mockClear();
  wc.toggleMaximize.mockClear();
  wc.close.mockClear();
  wc.isMaximized.mockResolvedValue(false);
});

function unlocked(tabs: Tab[], activeTabId = tabs[0]!.id) {
  useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs, activeTabId, stats: STATS });
}

describe('frameless cockpit', () => {
  it('has a drag strip with the emblem, the tabs and the custom window controls', async () => {
    unlocked([tab('a')]);
    const { container } = render(<TopBar />);
    const strip = container.querySelector('[data-tauri-drag-region]');
    expect(strip).not.toBeNull();
    expect(screen.getByText('KUZGUN')).toBeInTheDocument();

    const controls = screen.getByRole('group', { name: 'Pencere denetimleri' });
    const user = userEvent.setup();
    await user.click(within(controls).getByRole('button', { name: 'Küçült' }));
    await user.click(within(controls).getByRole('button', { name: 'Büyüt' }));
    await user.click(within(controls).getByRole('button', { name: 'Pencereyi kapat' }));
    expect(wc.minimize).toHaveBeenCalledTimes(1);
    expect(wc.toggleMaximize).toHaveBeenCalledTimes(1);
    expect(wc.close).toHaveBeenCalledTimes(1);
  });

  it('shows the restore glyph label once the window is maximized', async () => {
    wc.isMaximized.mockResolvedValue(true);
    unlocked([tab('a')]);
    render(<TopBar />);
    expect(await screen.findByRole('button', { name: 'Eski boyuta getir' })).toBeInTheDocument();
  });

  it('keeps one tab selected and slides a single underline between tabs', async () => {
    unlocked([tab('a', 'https://a.example'), tab('b', 'https://b.example')]);
    const { container } = render(<TopBar />);
    const user = userEvent.setup();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(container.querySelectorAll('[aria-hidden="true"].absolute.h-0\\.5')).toHaveLength(1);

    await user.click(tabs[1]!);
    expect(screen.getAllByRole('tab')[1]).toHaveAttribute('aria-selected', 'true');
    expect(container.querySelectorAll('[aria-hidden="true"].absolute.h-0\\.5')).toHaveLength(1);
  });

  it('badges the address capsule with the live shield state', () => {
    unlocked([tab('a')]);
    const { rerender } = render(<TopBar />);
    expect(screen.getByText('SHIELD ON')).toBeInTheDocument();
    act(() => useUI.setState({ stats: { ...STATS, enabled: false } }));
    rerender(<TopBar />);
    expect(screen.getByText('SHIELD OFF')).toBeInTheDocument();
  });

  it('drives back / forward / reload of the active page, and disables them on the start page', async () => {
    b.paneHistory.mockResolvedValue(undefined);
    unlocked([tab('a')]);
    const { rerender } = render(<TopBar />);
    expect(screen.getByRole('button', { name: 'Geri' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Yenile' })).toBeDisabled();

    act(() => useUI.setState({ tabs: [tab('a', 'https://example.com')] }));
    rerender(<TopBar />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Geri' }));
    await user.click(screen.getByRole('button', { name: 'İleri' }));
    await user.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(b.paneHistory.mock.calls).toEqual([
      ['a', 'back'],
      ['a', 'forward'],
      ['a', 'reload'],
    ]);
  });

  it('reports a failed history call as a toast instead of throwing', async () => {
    b.paneHistory.mockRejectedValue({ code: 'not_found', message: 'sayfa açık değil' });
    unlocked([tab('a', 'https://example.com')]);
    render(<TopBar />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Geri' }));
    await waitFor(() => expect(useUI.getState().toast).toBe('sayfa açık değil'));
  });

  it('has the crimson RAM YAK switch in the deck', () => {
    unlocked([tab('a')]);
    render(<TopBar />);
    const sw = screen.getByRole('switch', { name: /Hayalet Mod/ });
    expect(sw).toHaveTextContent('RAM YAK');
  });
});

describe('Dynamic Island', () => {
  it('announces newly blocked items but not the first stats value', async () => {
    unlocked([tab('a')]);
    render(<TopBar />);
    expect(screen.queryByTestId('dynamic-island')).toBeNull();

    act(() => useUI.setState({ stats: { ...STATS, blocked_total: 3 } }));
    const island = await screen.findByTestId('dynamic-island');
    expect(await within(island).findByText('+3 ENGELLENDİ')).toBeInTheDocument();
    expect(within(island).getByText('3 TOPLAM')).toBeInTheDocument();
  });

  it('tracks a summary from working to ready', async () => {
    unlocked([tab('a', 'https://example.com')]);
    render(<TopBar />);
    act(() => useUI.setState({ summary: { status: 'loading', url: 'https://example.com', result: null, error: null } }));
    expect(await screen.findByText('ÖZETLENİYOR')).toBeInTheDocument();
    act(() =>
      useUI.setState({
        summary: {
          status: 'done',
          url: 'https://example.com',
          result: { title: 't', sentences: ['bir', 'iki'], word_count: 2 },
          error: null,
        },
      }),
    );
    expect(await screen.findByText('ÖZET HAZIR')).toBeInTheDocument();
    expect(screen.getByText('2 CÜMLE')).toBeInTheDocument();
  });

  it('offers an install action when an update is ready', async () => {
    const install = vi.fn(async () => {});
    unlocked([tab('a')]);
    useUI.setState({ installUpdate: install });
    render(<TopBar />);
    act(() => useUI.setState({ update: { version: '0.2.0', downloaded: true } as never }));
    await userEvent.setup().click(await screen.findByRole('button', { name: 'YÜKLE' }));
    expect(install).toHaveBeenCalledTimes(1);
  });
});

describe('HudFrame', () => {
  it('cuts only the requested corners and keeps a 1px stroke', () => {
    const { container } = render(<HudFrame chamfer={20} corners={['lt']}>x</HudFrame>);
    const frame = container.querySelector<HTMLElement>('[data-hud-frame]')!;
    expect(frame.style.padding).toBe('1px');
    expect(frame.style.clipPath).toContain('20px');
    expect(frame.style.clipPath).not.toContain('calc(100% - 20px)');
    expect(frame).toHaveTextContent('x');
  });
});

describe('start page backdrop', () => {
  it('renders the aurora layer behind the content without breaking the page', () => {
    unlocked([tab('a')]);
    render(<StartPage tabId="a" />);
    expect(screen.getByTestId('liquid-aurora')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('search')).toBeInTheDocument();
  });
});

describe('private-tab button', () => {
  it('is crimson and does not also carry the dim default colour', () => {
    unlocked([tab('a')]);
    render(<TopBar />);
    const btn = screen.getByRole('button', { name: 'Yeni gizli sekme' });
    expect(btn).toHaveClass('text-ghost');
    expect(btn).not.toHaveClass('text-ink-dim');
    expect(screen.getByRole('button', { name: 'Yeni sekme' })).toHaveClass('text-ink-dim');
  });
});
