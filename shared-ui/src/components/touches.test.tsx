import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import type { VaultData } from '../lib/types';
import { AddressBar } from './AddressBar';
import { DownloadsButton } from './chromeParts';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

const A = 'https://a.example/';
const B = 'https://b.example/';

describe('small answers of the top bar', () => {
  it('fills the star once when this page is kept, and not when a kept page comes forward', () => {
    const vault = makeVault();
    const mark = (url: string) => ({ ...makeVault().data.bookmarks[0], id: url, url, title: url }) as VaultData['bookmarks'][number];
    const keep = (...urls: string[]) => act(() => useUI.setState({ vault: { ...vault, data: { ...vault.data, bookmarks: urls.map(mark) } } }));
    const show = (id: string) => act(() => useUI.setState({ activeTabId: id }));
    useUI.setState({ phase: 'unlocked', vault, tabs: [makeTab({ id: 'a', url: A }), makeTab({ id: 'b', url: B })], activeTabId: 'a' });
    keep(B);
    const { container } = render(<AddressBar />);
    const moves = () => container.querySelectorAll('.kz-kept').length;
    expect(moves()).toBe(0);
    keep(A, B);
    expect(moves()).toBe(1);
    show('b');
    expect(moves()).toBe(0);
    show('a');
    expect(moves()).toBe(0);
    keep(B);
    expect(moves()).toBe(0);
  });

  it('lets the mark of a new download arrive once, one for several, and none for what was already there', () => {
    const file = (id: number, state: 'active' | 'ready' | 'failed') => ({ id, pane: 'a', file_name: 'f', host: 'h', received: 10, total: 100, state });
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a', url: A })], activeTabId: 'a', downloads: [file(1, 'active')] });
    render(<DownloadsButton />);
    const badge = () => screen.getByTestId('download-badge');
    expect(badge()).not.toHaveClass('kz-land');
    act(() => useUI.setState({ downloads: [file(1, 'active'), file(2, 'active')] }));
    const first = badge();
    expect(first).toHaveClass('kz-land');
    now.mockReturnValue(1_000_300);
    act(() => useUI.setState({ downloads: [file(1, 'active'), file(2, 'active'), file(3, 'active')] }));
    expect(badge()).toBe(first);
    act(() => useUI.setState({ downloads: [file(1, 'failed'), file(2, 'failed'), file(3, 'failed')] }));
    expect(badge()).not.toHaveClass('kz-land');
    now.mockRestore();
  });
});
