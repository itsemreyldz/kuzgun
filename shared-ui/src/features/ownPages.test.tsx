import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AddressBar } from '../components/AddressBar';
import { TopBar } from '../components/Chrome';
import { SplitViewManager } from '../components/SplitViewManager';
import { bridge } from '../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
vi.mock('../lib/nativeShell', () => ({ isNativeShell: () => false }));

const b = vi.mocked(bridge);
const page = (id: string) => makeTab({ id, url: `https://${id}.example/`, title: id });
const views = () => useUI.getState().tabs.filter((t) => t.view);

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
  b.downloadsList.mockResolvedValue([]);
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [page('bir')], activeTabId: 'bir' });
});

describe('History and Downloads are pages of their own, like Settings', () => {
  it('opens History in a tab and goes back to the same tab the next time', () => {
    useUI.getState().openHistory();
    expect(views().map((t) => [t.view, t.title])).toEqual([['history', 'Geçmiş']]);
    expect(useUI.getState().activeTabId).toBe(views()[0]!.id);
    useUI.getState().selectTab('bir');
    useUI.getState().openHistory();
    expect(views()).toHaveLength(1);
    expect(useUI.getState().activeTabId).toBe(views()[0]!.id);
  });

  it('opens Downloads in a tab and refreshes the list', () => {
    useUI.getState().openDownloads();
    expect(views().map((t) => [t.view, t.title])).toEqual([['downloads', 'İndirmeler']]);
    expect(b.downloadsList).toHaveBeenCalled();
  });

  it('closing one returns to the tab it was asked from', () => {
    useUI.getState().openHistory();
    useUI.getState().closeTab(views()[0]!.id);
    expect(useUI.getState().activeTabId).toBe('bir');
  });

  it('draws the history inside the tab, not as a side panel', async () => {
    useUI.setState({ vault: makeVault({ history: [{ url: 'https://docs.example/', title: 'Belgeler', last_visit_ms: Date.now(), visits: 1 }] }) });
    useUI.getState().openHistory();
    render(<SplitViewManager />);
    const history = await screen.findByTestId('history-page');
    expect(await within(history).findByText('Belgeler')).toBeInTheDocument();
    expect(useUI.getState().panel).toBeNull();
  });

  it('draws the downloads inside the tab', async () => {
    b.downloadsList.mockResolvedValue([{ id: 7, pane: 'x', file_name: 'rapor.pdf', host: 'f.example', received: 10, total: 10, state: 'ready', parts: 0 }]);
    useUI.getState().openDownloads();
    await useUI.getState().refreshDownloads();
    render(<SplitViewManager />);
    const downloads = await screen.findByTestId('downloads-page');
    expect(await within(downloads).findByText('rapor.pdf')).toBeInTheDocument();
  });

  it('the shortcuts and the toolbar button open the tab, and press it while it is the one in view', async () => {
    render(<TopBar />);
    useUI.getState().runShortcut('history');
    expect(views()[0]?.view).toBe('history');
    useUI.getState().runShortcut('downloads');
    expect(views().map((t) => t.view)).toEqual(['history', 'downloads']);
    const button = await screen.findByRole('button', { name: 'İndirmeler' });
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
    // Pressing it again while it is shown closes it, as the panel used to.
    await userEvent.click(button);
    expect(views().map((t) => t.view)).toEqual(['history']);
  });

  it('are opened by typing their KUZGUN address, never searched for', async () => {
    render(<AddressBar />);
    const input = screen.getByRole('combobox');
    await userEvent.clear(input);
    await userEvent.type(input, 'kuzgun://history{Enter}');
    expect(views().map((t) => t.view)).toEqual(['history']);
    await userEvent.clear(input);
    await userEvent.type(input, 'kuzgun://downloads{Enter}');
    expect(views().map((t) => t.view)).toEqual(['history', 'downloads']);
    expect(b.shieldCheck).not.toHaveBeenCalled();
  });
});

describe('the Downloads tab hands a file to the page it was opened from', () => {
  it('offers the upload for that page, and the shelf gets its id', async () => {
    b.downloadsList.mockResolvedValue([{ id: 7, pane: 'bir', file_name: 'rapor.pdf', host: 'f.example', received: 10, total: 10, state: 'ready', parts: 0 }]);
    useUI.getState().openDownloads();
    await useUI.getState().refreshDownloads();
    render(<SplitViewManager />);
    await userEvent.click(await screen.findByRole('button', { name: 'rapor.pdf dosyasını sayfaya yükle' }));
    expect(b.shelfUpload).toHaveBeenCalledWith('bir', 7);
  });

  it('offers nothing when it was opened from a tab that is not a web page', async () => {
    useUI.setState({ tabs: [makeTab({ id: 'bos' })], activeTabId: 'bos' });
    b.downloadsList.mockResolvedValue([{ id: 7, pane: 'x', file_name: 'rapor.pdf', host: 'f.example', received: 10, total: 10, state: 'ready', parts: 0 }]);
    useUI.getState().openDownloads();
    await useUI.getState().refreshDownloads();
    render(<SplitViewManager />);
    await screen.findByText('rapor.pdf');
    expect(screen.queryByRole('button', { name: 'rapor.pdf dosyasını sayfaya yükle' })).toBeNull();
  });
});
