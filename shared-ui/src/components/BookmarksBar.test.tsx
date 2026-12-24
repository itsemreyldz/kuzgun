import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { shortcutFor, SHORTCUTS } from '../lib/shortcuts';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import type { VaultData } from '../lib/types';
import { BookmarksBar } from './BookmarksBar';
import { TopBar } from './Chrome';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const bm = (id: string, title: string, url: string, folder = '') => ({ id, title, url, folder, created_ms: 1 });

function unlocked(on: boolean, data: Partial<VaultData> = {}, url = 'https://site.example/') {
  const base = makeVault();
  useUI.setState({
    phase: 'unlocked',
    vault: makeVault({
      settings: { ...base.data.settings, bookmarks_bar: on },
      bookmarks: [bm('1', 'Posta', 'https://posta.example/'), bm('2', 'Haber', 'https://haber.example/', 'Okuma'), bm('3', 'Blog', 'https://blog.example/', 'Okuma')],
      ...data,
    }),
    tabs: [makeTab({ id: 'a', url, title: 'Site' })],
    activeTabId: 'a',
  });
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
});

describe('the bookmarks bar', () => {
  it('is not there while it is off', () => {
    unlocked(false);
    const { container } = render(<TopBar />);
    expect(container.querySelector('[data-testid="bookmarks-bar"]')).toBeNull();
  });

  it('sits in the header under the toolbar when on, so drawers and pages start below it', () => {
    unlocked(true);
    const { container } = render(<TopBar />);
    const bar = container.querySelector('header [data-testid="bookmarks-bar"]');
    expect(bar).not.toBeNull();
    expect(bar!.getAttribute('aria-label')).toBe('Yer imleri çubuğu');
  });

  it('shows the top-level bookmarks and the folders; a click opens the page in this tab', async () => {
    unlocked(true);
    const user = userEvent.setup();
    render(<BookmarksBar />);
    const bar = screen.getByRole('toolbar', { name: 'Yer imleri çubuğu' });
    expect(within(bar).getByRole('button', { name: 'Posta' })).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Okuma' })).toHaveAttribute('aria-haspopup', 'menu');
    expect(within(bar).queryByRole('button', { name: 'Haber' })).toBeNull();
    await user.click(within(bar).getByRole('button', { name: 'Posta' }));
    expect(useUI.getState().tabs).toHaveLength(1);
    expect(useUI.getState().tabs[0]!.url).toBe('https://posta.example/');
  });

  it('opens a folder as a menu of its pages', async () => {
    unlocked(true);
    const user = userEvent.setup();
    render(<BookmarksBar />);
    await user.click(screen.getByRole('button', { name: 'Okuma' }));
    const menu = await screen.findByRole('menu', { name: 'Okuma' });
    await user.click(within(menu).getByRole('menuitem', { name: 'Blog' }));
    expect(useUI.getState().tabs[0]!.url).toBe('https://blog.example/');
  });

  it('opens a new tab with Ctrl-click and keeps the current page', async () => {
    unlocked(true);
    const user = userEvent.setup();
    render(<BookmarksBar />);
    await user.keyboard('{Control>}');
    await user.click(screen.getByRole('button', { name: 'Posta' }));
    await user.keyboard('{/Control}');
    expect(useUI.getState().tabs).toHaveLength(2);
    expect(useUI.getState().tabs[0]!.url).toBe('https://site.example/');
  });

  it('has a button that adds the page that is open', async () => {
    unlocked(true);
    b.addBookmark.mockResolvedValue(makeVault());
    const user = userEvent.setup();
    render(<BookmarksBar />);
    await user.click(screen.getByRole('button', { name: 'Bu sayfayı yer imlerine ekle' }));
    await waitFor(() => expect(b.addBookmark).toHaveBeenCalled());
  });

  it('has no add button to press without a page to add', () => {
    unlocked(true, {}, '');
    render(<BookmarksBar />);
    expect(screen.getByRole('button', { name: 'Bu sayfayı yer imlerine ekle' })).toBeDisabled();
  });

  it('says so when there is nothing in it yet', () => {
    unlocked(true, { bookmarks: [] });
    render(<BookmarksBar />);
    expect(screen.getByText('Henüz yer imi yok: adres çubuğundaki ★ ile ekleyin.')).toBeInTheDocument();
  });

  it('removes a bookmark from its right-click menu', async () => {
    unlocked(true);
    b.removeBookmark.mockResolvedValue(makeVault());
    const user = userEvent.setup();
    render(<BookmarksBar />);
    await user.pointer({ keys: '[MouseRight]', target: screen.getByRole('button', { name: 'Posta' }) });
    await user.click(await screen.findByRole('menuitem', { name: 'Sil' }));
    await waitFor(() => expect(b.removeBookmark).toHaveBeenCalledWith('1'));
  });
});

describe('turning it on and off', () => {
  it('Ctrl+Shift+B is the shortcut, listed with the others', () => {
    expect(shortcutFor({ key: 'B', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false })).toBe('bookmarks_bar');
    expect(SHORTCUTS.find(([a]) => a === 'bookmarks_bar')?.[1]).toBe('ctrl+shift+b');
    // The plain Ctrl+B still opens the list.
    expect(shortcutFor({ key: 'b', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false })).toBe('bookmarks');
  });

  it('the shortcut saves the opposite of what is shown, at once', () => {
    unlocked(false);
    act(() => useUI.getState().runShortcut('bookmarks_bar'));
    expect(useUI.getState().vault!.data.settings.bookmarks_bar).toBe(true);
    expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ bookmarks_bar: true }));
    act(() => useUI.getState().runShortcut('bookmarks_bar'));
    expect(useUI.getState().vault!.data.settings.bookmarks_bar).toBe(false);
  });

  it('inside a workspace that has its own choice, the shortcut changes that choice only', () => {
    unlocked(false);
    const base = useUI.getState().vault!.data.settings;
    useUI.setState({
      space: 'work',
      vault: makeVault({ settings: { ...base, workspaces: { work: { bookmarks_bar: true, accent: null, isolated: false } } } }),
    });
    act(() => useUI.getState().runShortcut('bookmarks_bar'));
    const s = useUI.getState().vault!.data.settings;
    expect(s.workspaces.work!.bookmarks_bar).toBe(false);
    expect(s.bookmarks_bar).toBe(false);
  });

  it('is a checked entry in the More menu', async () => {
    unlocked(true);
    const user = userEvent.setup();
    render(<TopBar />);
    await user.click(screen.getByRole('button', { name: 'Diğer araçlar' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Görünüm' }));
    const item = await screen.findByRole('menuitemcheckbox', { name: /^Yer imleri çubuğu/ });
    expect(item).toHaveAttribute('aria-checked', 'true');
    await user.click(item);
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ bookmarks_bar: false })));
  });
});
