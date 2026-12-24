import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SplitViewManager } from '../../components/SplitViewManager';
import { TabStrip } from '../../components/TabStrip';
import { bridge } from '../../lib/bridge';
import { useFrozen } from '../../lib/freeze';
import { panes } from '../../lib/panes';
import { thumbs } from '../../lib/thumbs';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const tabButton = (name: RegExp) => screen.getByRole('tab', { name });

beforeEach(() => {
  vi.useFakeTimers();
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  thumbs.clear();
  useUI.setState({
    phase: 'unlocked',
    tabs: [
      makeTab({ id: 'a', url: 'https://a.example/yol', title: 'Birinci' }),
      makeTab({ id: 'b', url: 'https://b.example/', title: 'İkinci', asleep: true }),
      makeTab({ id: 'c', url: 'https://c.example/', title: 'Gizli', isPrivate: true }),
    ],
    activeTabId: 'a',
  });
  vi.mocked(bridge).paneScreenshot.mockResolvedValue('AAAA');
  vi.mocked(bridge).paneMemory.mockResolvedValue(50 * 1_048_576);
});

afterEach(() => {
  useFrozen.setState({}, true);
  vi.useRealTimers();
});

function shell() {
  panes.setTabs(useUI.getState().tabs);
  render(
    <>
      <TabStrip />
      <SplitViewManager />
    </>,
  );
  act(() => panes.setRect('a', { x: 0, y: 80, w: 800, h: 500 }));
}

describe('the card shown over a resting pointer', () => {
  it('waits, then puts the page’s picture where the page was and shows the card above it', async () => {
    shell();
    fireEvent.mouseEnter(tabButton(/Birinci/).parentElement!);
    await wait(300);
    expect(screen.queryByRole('tooltip')).toBeNull();
    await wait(400);
    const card = screen.getByRole('tooltip');
    expect(card).toHaveTextContent('Birinci');
    expect(card).toHaveTextContent('a.example/yol');
    expect(card).toHaveTextContent('Sürece ayrılan özel bellek 50 MiB. Süreç paylaşılabilir.');
    expect(panes.shows('a')).toBe(false);
    expect(screen.getByTestId('native-pane').querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AAAA');
  });

  it('moves to the next tab without letting the page flash back, and goes when the pointer does', async () => {
    shell();
    fireEvent.mouseEnter(tabButton(/Birinci/).parentElement!);
    await wait(700);
    fireEvent.mouseLeave(tabButton(/Birinci/).parentElement!);
    fireEvent.mouseEnter(tabButton(/İkinci/).parentElement!);
    await wait(20);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Uyuyor. Seçtiğinizde sayfa yeniden yüklenir.');
    expect(screen.getByRole('tooltip')).not.toHaveTextContent('bellek kullanmıyor');
    expect(panes.shows('a')).toBe(false);
    fireEvent.mouseLeave(tabButton(/İkinci/).parentElement!);
    await wait(500);
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(panes.shows('a')).toBe(true);
    expect(screen.getByTestId('native-pane').querySelector('img')).toBeNull();
  });

  it('keeps no picture of a private tab', async () => {
    shell();
    fireEvent.mouseEnter(tabButton(/Gizli/).parentElement!);
    await wait(700);
    const card = screen.getByRole('tooltip');
    expect(card.querySelector('img')).toBeNull();
    expect(card).toHaveTextContent('Gizli sekme: önizleme tutulmaz');
  });

  it('stays away when the page cannot be pictured, rather than hide under it', async () => {
    vi.mocked(bridge).paneScreenshot.mockRejectedValue(new Error('no'));
    shell();
    fireEvent.mouseEnter(tabButton(/Birinci/).parentElement!);
    await wait(700);
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(panes.shows('a')).toBe(true);
  });

  it('closes on a click', async () => {
    shell();
    fireEvent.mouseEnter(tabButton(/Birinci/).parentElement!);
    await wait(700);
    fireEvent.click(tabButton(/İkinci/));
    await wait(200);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
