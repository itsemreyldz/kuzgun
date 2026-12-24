import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { bridge, windowControls } from '../lib/bridge';
import { buildSpecs, panes } from '../lib/panes';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import type { Tab, VaultData } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const wc = vi.mocked(windowControls);
const tab = (id: string, url = '', over: Partial<Tab> = {}) => makeTab({ id, url, ...over });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  wc.minimize.mockClear();
  wc.toggleMaximize.mockClear();
  wc.close.mockClear();
  wc.isMaximized.mockResolvedValue(false);
});

/** The whole app, already unlocked. */
async function bootApp(data: Partial<VaultData> = {}) {
  b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
  b.vaultSnapshot.mockResolvedValue(makeVault(data));
  render(<App />);
  await screen.findByTestId('browser');
  return userEvent.setup();
}

const activeView = () => useUI.getState().tabs.find((t) => t.id === useUI.getState().activeTabId)?.view;
const bm = (id: string, title: string, url: string, folder = '') => ({ id, title, url, folder, created_ms: 1 });

describe('start and error pages', () => {
  it('offers the previous session and quick access cards', async () => {
    const user = await bootApp({
      bookmarks: [bm('1', 'Örnek', 'https://example.com/')],
      session: [{ url: 'https://old.example/', title: 'Eski sayfa', pinned: false, tag: null }],
    });
    const page = screen.getByTestId('start-page');
    expect(within(page).getByRole('region', { name: 'Neredeydim' })).toHaveTextContent('Eski sayfa');
    expect(within(page).getByRole('button', { name: /Örnek\s*Yer imi/ })).toBeInTheDocument();
    await user.click(within(page).getByRole('button', { name: 'Devam et' }));
    expect(useUI.getState().tabs.map((t) => t.title)).toEqual(['Eski sayfa']);
  });

  it('runs quick actions and puts sections away for good', async () => {
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    const user = await bootApp();
    const page = screen.getByTestId('start-page');
    expect(within(page).getByRole('region', { name: 'Hızlı not' })).toBeInTheDocument();
    await user.click(within(page).getByRole('button', { name: 'Sayfayı düzenle' }));
    await user.click(within(page).getByRole('switch', { name: 'Hızlı not' }));
    expect(within(page).queryByRole('region', { name: 'Hızlı not' })).toBeNull();
    expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ home_hidden: expect.arrayContaining(['note']) }));
    await user.click(within(page).getByRole('switch', { name: 'Hızlı not' }));
    expect(within(page).getByRole('region', { name: 'Hızlı not' })).toBeInTheDocument();
    // Order without dragging, and a width of its own.
    await user.click(within(page).getByRole('button', { name: 'Hızlı not: yukarı' }));
    const order = b.updateSettings.mock.lastCall![0].home_order;
    expect(order.indexOf('note')).toBe(order.indexOf('spaces') - 1);
    await user.click(within(page).getByRole('button', { name: 'Hızlı not: tam genişlik' }));
    expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ home_wide: ['note'] }));
    await user.click(within(page).getByRole('button', { name: 'Kapat' }));

    await user.click(within(page).getByRole('button', { name: 'İndirmeler' }));
    expect(activeView()).toBe('downloads');
  });

  it('reopens the previous session by itself when asked to', async () => {
    await bootApp({
      settings: { ...makeVault().data.settings, restore_session: true },
      session: [{ url: 'https://old.example/', title: 'Eski sayfa', pinned: false, tag: null }],
    });
    expect(useUI.getState().tabs.map((t) => t.title)).toEqual(['Eski sayfa']);
    expect(useUI.getState().restore).toBeNull();
  });

  it('explains a load error in Turkish and retries', async () => {
    const user = await bootApp();
    act(() => useUI.setState({ tabs: [tab('a', 'https://yok.example/')], activeTabId: 'a' }));
    act(() => useUI.getState().applyPaneEvent({ kind: 'load_error', id: 'a', url: 'https://yok.example/', code: 'dns' }));
    const error = screen.getByTestId('error-page');
    expect(error).toHaveTextContent('Sunucu bulunamadı');
    expect(screen.queryByTestId('native-pane')).toBeNull();
    await user.click(within(error).getByRole('button', { name: 'Yeniden dene' }));
    expect(b.paneHistory).toHaveBeenCalledWith('a', 'reload');
    expect(screen.getByTestId('native-pane')).toBeInTheDocument();
  });

  it('discards the webview of a sleeping tab by sending no address', async () => {
    await bootApp();
    act(() => useUI.setState({ tabs: [tab('a', 'https://a.example/'), tab('z', 'https://z.example/', { asleep: true })], activeTabId: 'a' }));
    expect(buildSpecs().map((s) => s.url)).toEqual(['https://a.example/', '']);
  });
});
