import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TabOverview } from './TabOverview';
import { TabStrip } from './TabStrip';
import { thumbs } from '../lib/thumbs';
import { makeTab, resetUIForTests, useUI } from '../store';
import { resetBridgeMock } from '../test/bridgeMock';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  thumbs.clear();
  useUI.setState({
    phase: 'unlocked',
    tabs: [
      makeTab({ id: 'a', url: 'https://a.example/', title: 'Birinci' }),
      makeTab({ id: 'b', url: 'https://b.example/', title: 'İkinci' }),
      makeTab({ id: 'c', url: 'https://c.example/', title: 'Gizli', isPrivate: true }),
    ],
    activeTabId: 'a',
  });
});

describe('tab width', () => {
  it('never squeezes a tab below 120 px: the strip scrolls instead', () => {
    render(<TabStrip />);
    for (const tab of screen.getAllByRole('tab').map((t) => t.parentElement!)) expect(tab.className).toContain('min-w-[120px]');
    expect(screen.getByRole('tablist').className).toContain('overflow-x-auto');
  });
});

describe('the tab overview', () => {
  it('opens from the button on the strip and shows every tab as a card', async () => {
    const user = userEvent.setup();
    render(
      <>
        <TabStrip />
        <TabOverview />
      </>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Tüm sekmeleri göster' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tüm sekmeler' });
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(4); // three tabs and the card of a new one
    expect(within(dialog).getByRole('button', { name: /^Birinci/, current: true })).toBeInTheDocument();
  });

  it('jumps to the card that is clicked and closes', async () => {
    const user = userEvent.setup();
    act(() => useUI.getState().setOverviewOpen(true));
    render(<TabOverview />);
    const card = await screen.findByRole('button', { name: /^İkinci(?! sekmesini)/ });
    await user.click(card);
    expect(useUI.getState().activeTabId).toBe('b');
    expect(useUI.getState().overviewOpen).toBe(false);
  });

  it('closes a tab from its card without leaving the overview', async () => {
    const user = userEvent.setup();
    act(() => useUI.getState().setOverviewOpen(true));
    render(<TabOverview />);
    await user.click(await screen.findByRole('button', { name: 'İkinci sekmesini kapat' }));
    expect(useUI.getState().tabs.map((t) => t.id)).toEqual(['a', 'c']);
    expect(useUI.getState().overviewOpen).toBe(true);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('opens a new tab from its own card and closes', async () => {
    const user = userEvent.setup();
    act(() => useUI.getState().setOverviewOpen(true));
    render(<TabOverview />);
    await user.click(await screen.findByRole('button', { name: 'Yeni sekme' }));
    expect(useUI.getState().tabs).toHaveLength(4);
    expect(useUI.getState().overviewOpen).toBe(false);
  });

  it('never pictures a private tab', async () => {
    thumbs.clear();
    act(() => useUI.getState().setOverviewOpen(true));
    render(<TabOverview />);
    const card = await screen.findByRole('button', { name: /^Gizli(?!.*kapat)/ });
    expect(card.querySelector('img')).toBeNull();
  });

  it('closes with Escape', async () => {
    const user = userEvent.setup();
    act(() => useUI.getState().setOverviewOpen(true));
    render(<TabOverview />);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    expect(useUI.getState().overviewOpen).toBe(false);
  });
});
