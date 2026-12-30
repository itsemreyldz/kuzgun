import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { bridge, windowControls } from '../lib/bridge';
import { buildSpecs, panes } from '../lib/panes';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { Tab, VaultData } from '../lib/types';
import { StatusBar, TopBar } from './Chrome';
import { moreItems } from './MoreMenu';
import { paletteItems, searchPalette } from './CommandPalette';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const wc = vi.mocked(windowControls);
const tab = (id: string, url = '', over: Partial<Tab> = {}) => makeTab({ id, url, ...over });

// The settings are a part of their own: how long the first import takes on a busy computer is not what is tested here.
beforeAll(() => import('../features/settings/SettingsPage'));

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  wc.minimize.mockClear();
  wc.toggleMaximize.mockClear();
  wc.close.mockClear();
  wc.isMaximized.mockResolvedValue(false);
});

function unlocked(tabs: Tab[], data: Partial<VaultData> = {}, activeTabId = tabs[0]!.id) {
  useUI.setState({ vault: makeVault(data), phase: 'unlocked', tabs, activeTabId, stats: STATS });
}

/** The whole app, already unlocked. */
async function bootApp(data: Partial<VaultData> = {}) {
  b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
  b.vaultSnapshot.mockResolvedValue(makeVault(data));
  render(<App />);
  await screen.findByTestId('browser');
  return userEvent.setup();
}

const bm = (id: string, title: string, url: string, folder = '') => ({ id, title, url, folder, created_ms: 1 });
const visit = (url: string, title: string) => ({ url, title, last_visit_ms: Date.now(), visits: 3 });

describe('the toolbar wearing the site colour', () => {
  const header = (container: HTMLElement) => container.querySelector('header') as HTMLElement;

  it('takes the colour a page names, and lets it go when the page names none', () => {
    unlocked([tab('a', 'https://site.example/')]);
    const { container } = render(<TopBar />);
    expect(header(container).style.getPropertyValue('--kz-bg')).toBe('');
    act(() => useUI.getState().applyPaneEvent({ kind: 'tint', id: 'a', color: '#1DA1F2' }));
    expect(header(container).style.getPropertyValue('--kz-bg')).toMatch(/^#[0-9a-f]{6}$/);
    expect(header(container).style.getPropertyValue('--kz-bg')).not.toBe('#09090b');
    act(() => useUI.getState().applyPaneEvent({ kind: 'tint', id: 'a', color: null }));
    expect(header(container).style.getPropertyValue('--kz-bg')).toBe('');
  });

  it('shows the colour of the tab on screen only', () => {
    unlocked([tab('a', 'https://a.example/'), tab('b', 'https://b.example/')], {}, 'a');
    const { container } = render(<TopBar />);
    act(() => useUI.getState().applyPaneEvent({ kind: 'tint', id: 'b', color: '#FF4500' }));
    expect(header(container).style.getPropertyValue('--kz-bg')).toBe('');
    act(() => useUI.setState({ activeTabId: 'b' }));
    expect(header(container).style.getPropertyValue('--kz-bg')).not.toBe('');
  });

  it('stays plain when the user turned the site tint off', () => {
    const base = makeVault().data.theme;
    unlocked([tab('a', 'https://site.example/')], { theme: { ...base, site_tint: false } });
    const { container } = render(<TopBar />);
    act(() => useUI.getState().applyPaneEvent({ kind: 'tint', id: 'a', color: '#1DA1F2' }));
    expect(header(container).style.getPropertyValue('--kz-bg')).toBe('');
  });

  it('forgets the colour when the tab goes to another site, but not within one', () => {
    unlocked([tab('a', 'https://site.example/one')]);
    act(() => useUI.getState().applyPaneEvent({ kind: 'tint', id: 'a', color: '#1DA1F2' }));
    act(() => useUI.getState().applyPaneEvent({ kind: 'location', id: 'a', url: 'https://site.example/two' }));
    expect(useUI.getState().tabs[0]!.tint).toBe('#1DA1F2');
    act(() => useUI.getState().applyPaneEvent({ kind: 'location', id: 'a', url: 'https://other.example/' }));
    expect(useUI.getState().tabs[0]!.tint ?? null).toBeNull();
  });

  it('ignores a colour that is not a #RRGGBB', () => {
    unlocked([tab('a', 'https://site.example/')]);
    act(() => useUI.getState().applyPaneEvent({ kind: 'tint', id: 'a', color: 'url(//evil)' }));
    expect(useUI.getState().tabs[0]!.tint ?? null).toBeNull();
  });
});

describe('the compact bar', () => {
  const compactVault = (on: boolean) => ({ settings: { ...makeVault().data.settings, compact_bar: on } });
  const rowOf = (el: HTMLElement) => el.closest('[data-tauri-drag-region]');

  it('is two rows by default: tabs above, address below', () => {
    unlocked([tab('a', 'https://site.example/')]);
    const { container } = render(<TopBar />);
    expect(container.querySelector('header')).not.toHaveAttribute('data-compact');
    expect(rowOf(screen.getByRole('combobox'))).toBeNull();
  });

  it('puts the address bar on the tab row when asked: one thin line', () => {
    unlocked([tab('a', 'https://site.example/')], compactVault(true));
    const { container } = render(<TopBar />);
    expect(container.querySelector('header')).toHaveAttribute('data-compact', 'true');
    const row = rowOf(screen.getByRole('combobox'))!;
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByRole('tablist')).toBeInTheDocument();
    expect(within(row as HTMLElement).getByRole('button', { name: 'Geri' })).toBeInTheDocument();
    expect(within(row as HTMLElement).getByRole('group', { name: 'Pencere denetimleri' })).toBeInTheDocument();
  });

  it('loses no tool: the ones that no longer fit are in the More menu', async () => {
    unlocked([tab('a', 'https://site.example/')], compactVault(true));
    const user = userEvent.setup();
    render(<TopBar />);
    for (const name of ['Bölünmüş görünüm', 'Tema Stüdyosu', 'Oyun Modu', 'Oturumu temizle']) expect(screen.queryByRole('button', { name })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Diğer araçlar' }));
    const menu = await screen.findByRole('menu', { name: 'Diğer araçlar' });
    const line = (name: string, role = 'menuitem') => within(menu).getByRole(role, { name });
    expect(line('Oturumu temizle')).toBeInTheDocument();
    // The two switches are checkable entries, each in its group.
    await user.click(line('Araçlar'));
    expect(line('Oyun Modu', 'menuitemcheckbox')).toBeInTheDocument();
    await user.click(line('Geri'));
    await user.click(line('Görünüm'));
    expect(line('Bölünmüş görünüm', 'menuitemcheckbox')).toBeInTheDocument();
    await user.click(line('Tema Stüdyosu'));
    expect(useUI.getState().themeOpen).toBe(true);
  });

  it('is short, and leads to every command it ever had', () => {
    unlocked([tab('a', 'https://site.example/')]);
    const items = moreItems({ compact: true });
    expect(items.length).toBeLessThanOrEqual(12);
    const all = items.flatMap((i) => i.items ?? [i]);
    expect(all.every((i) => i.run)).toBe(true);
    expect(all.map((i) => i.label)).toEqual(expect.arrayContaining([
      'Bölünmüş görünüm', 'Oyun Modu', 'Tema Stüdyosu', 'Oturumu temizle', 'Yer imleri', 'Yer imleri çubuğu', 'Geçmiş', 'X-Ray aç/kapat', 'Sayfa araçları', 'Sayfayı özetle',
      'Okuma görünümü', 'Yerel yardımcı', 'Sayfa ajanı', 'Medya ve sesli dinle', 'Sepet', 'Çevrimdışı çanta', 'Yerel hafıza', 'Çalışma tuvali', 'Stüdyo', 'Sistem Durumu', 'Takip ve makrolar',
      'Dosya istasyonu', 'Ekran görüntüsü', 'Komut halkası', 'Gece modu (bu sekme)', 'Alandan metin oku', 'QR ile aktar', 'Cihaz Eşitleme', 'Eklentiler', 'Ayarlar', 'Yeni gizli sekme', 'Sayfada bul', 'Yazdır', 'Sayfayı büyüt', 'Sayfayı küçült',
    ]));
  });

  it('keeps the lock, the passwords and the search on the line', () => {
    unlocked([tab('a', 'https://site.example/')], compactVault(true));
    render(<TopBar />);
    for (const name of ['Kasayı kilitle', 'Parolalar', 'Komut paleti']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });
});

describe('the address bar', () => {
  it('does not expose private tab metadata in ordinary suggestions or commands', async () => {
    await bootApp();
    act(() => unlocked([tab('a'), tab('b', 'https://private-only.example/', { title: 'private-only', isPrivate: true })]));
    fireEvent.change(screen.getByRole('combobox', { name: 'Adres çubuğu' }), { target: { value: 'private-only' } });
    // The only line is the user's own words.
    expect(screen.getAllByRole('option')).toEqual([screen.getByTestId('typed-line')]);
    expect(screen.queryByText(/private-only\.example/)).toBeNull();
    expect(paletteItems().some(item => item.id === 'tab:b')).toBe(false);
  });

  it('does not prefetch for a tunnel or after joining a public network', async () => {
    await bootApp();
    const edit = (value: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Adres çubuğu' }), { target: { value } });
    act(() => unlocked([tab('a', '', { tunnel: 'work' })]));
    b.netPrefetch.mockClear();
    edit('tunnel.example');
    await act(() => new Promise<void>(resolve => setTimeout(resolve, 180)));
    act(() => unlocked([tab('b')]));
    edit('public.example');
    act(() => useUI.setState({ openWifi: true }));
    await act(() => new Promise<void>(resolve => setTimeout(resolve, 180)));
    expect(b.netPrefetch).not.toHaveBeenCalled();
  });

  it('resolves once per origin while editing without sending paths or queries', async () => {
    await bootApp();
    b.netPrefetch.mockClear();
    for (const value of ['https://example.org/one?x=1', 'https://example.org/two']) {
      fireEvent.change(screen.getByRole('combobox', { name: 'Adres çubuğu' }), { target: { value } });
      await act(() => new Promise<void>(resolve => setTimeout(resolve, 180)));
    }
    expect(b.netPrefetch).toHaveBeenCalledTimes(1);
    expect(b.netPrefetch).toHaveBeenCalledWith('https://example.org', useUI.getState().activeTabId);
  });
  it('is centred, not a full-width box', () => {
    unlocked([tab('a', 'https://site.example/')]);
    render(<TopBar />);
    const form = screen.getByRole('search');
    // Its shape and its focus come from the tokens, on the whole field and not around the text.
    expect(form.className).toContain('kz-address');
    expect(form.parentElement!.className).toMatch(/max-w-2xl/);
    expect(form.parentElement!.className).toContain('mx-auto');
  });
});

describe('window chrome', () => {
  it('has a drag strip with the emblem, the tabs and the custom window controls', async () => {
    unlocked([tab('a')]);
    const { container } = render(<TopBar />);
    expect(container.querySelector('[data-tauri-drag-region]')).not.toBeNull();
    // The emblem alone, no wordmark; it opens the launcher.
    expect(screen.queryByText('KUZGUN')).toBeNull();
    expect(screen.getByRole('button', { name: 'KUZGUN başlatıcı' })).toHaveAttribute('aria-haspopup', 'menu');
    const controls = screen.getByRole('group', { name: 'Pencere denetimleri' });
    const user = userEvent.setup();
    await user.click(within(controls).getByRole('button', { name: 'Küçült' }));
    await user.click(within(controls).getByRole('button', { name: 'Büyüt' }));
    await user.click(within(controls).getByRole('button', { name: 'Pencereyi kapat' }));
    expect(wc.minimize).toHaveBeenCalledTimes(1);
    expect(wc.toggleMaximize).toHaveBeenCalledTimes(1);
    expect(wc.close).toHaveBeenCalledTimes(1);
  });

  it('shows the restore label once the window is maximized', async () => {
    wc.isMaximized.mockResolvedValue(true);
    unlocked([tab('a')]);
    render(<TopBar />);
    expect(await screen.findByRole('button', { name: 'Eski boyuta getir' })).toBeInTheDocument();
  });

  it('carries every command of the command bar', () => {
    unlocked([tab('a', 'https://site.example/')]);
    render(<TopBar />);
    for (const name of ['Geri', 'İleri', 'Yenile', 'Kalkan denetimi', 'Yer imi ekle', 'İndirmeler', 'Komut paleti', 'Diğer araçlar', 'Oturumu temizle', 'Kasayı kilitle']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('badges the address capsule with the shield state, global and per site', () => {
    unlocked([tab('a', 'https://news.example/')]);
    render(<TopBar />);
    expect(screen.getByText('Kalkan açık')).toBeInTheDocument();
    act(() => useUI.setState({ stats: { ...STATS, enabled: false } }));
    expect(screen.getByText('Kalkan kapalı')).toBeInTheDocument();
    act(() => useUI.setState({ stats: STATS, vault: makeVault({ shield_exceptions: ['news.example'] }) }));
    expect(screen.getByText('Kalkan kapalı')).toBeInTheDocument();
  });

  it('drives back / forward / reload, and disables them on the start page', async () => {
    unlocked([tab('a')]);
    render(<TopBar />);
    expect(screen.getByRole('button', { name: 'Geri' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Yenile' })).toBeDisabled();
    act(() => useUI.setState({ tabs: [tab('a', 'https://example.com/')] }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Geri' }));
    await user.click(screen.getByRole('button', { name: 'İleri' }));
    await user.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(b.paneHistory.mock.calls).toEqual([['a', 'back'], ['a', 'forward'], ['a', 'reload']]);
  });

  it('reports a failed history call as a toast instead of throwing', async () => {
    b.paneHistory.mockRejectedValue({ code: 'not_found', message: 'sayfa açık değil' });
    unlocked([tab('a', 'https://example.com/')]);
    render(<TopBar />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Geri' }));
    await waitFor(() => expect(useUI.getState().toast).toBe('sayfa açık değil'));
  });

  it('shows download progress on the toolbar', () => {
    unlocked([tab('a')]);
    render(<TopBar />);
    expect(screen.queryByTestId('download-badge')).toBeNull();
    act(() => useUI.setState({ downloads: [{ id: 1, pane: 'a', file_name: 'f', host: 'h', received: 25, total: 100, state: 'active' }] }));
    expect(screen.getByTestId('download-badge')).toHaveTextContent('%25');
    expect(screen.getByRole('button', { name: 'İndirmeler: 1 sürüyor, yüzde 25' })).toBeInTheDocument();
  });

  it('surfaces interrupted and failed transfers even during other progress', () => {
    unlocked([tab('a')]);
    const file = { id: 1, pane: 'a', file_name: 'f', host: 'h', received: 0, total: 100 };
    useUI.setState({ downloads: [{ ...file, state: 'interrupted' }] });
    render(<TopBar />);
    expect(screen.getByTestId('download-badge')).toHaveTextContent('!1');
    expect(screen.getByRole('button', { name: /İndirmeler.*1 yarıda kaldı/ })).toBeInTheDocument();
    act(() => useUI.setState({ downloads: [{ ...file, state: 'failed' }, { ...file, id: 2, state: 'active' }] }));
    expect(screen.getByRole('button', { name: /İndirmeler.*1 sürüyor.*1 başarısız/ })).toBeInTheDocument();
    expect(screen.getByTestId('download-badge')).toHaveTextContent('!1');
  });

  it('keeps a 26px status bar with counters and shortcut hints', () => {
    unlocked([tab('a'), tab('b', 'https://b.example/', { asleep: true })]);
    useUI.setState({ stats: { ...STATS, blocked_total: 7 } });
    const { container } = render(<StatusBar />);
    expect(container.querySelector('footer')).toHaveClass('h-[26px]');
    expect(screen.getByLabelText('Durum özeti')).toHaveTextContent('7 istek engellendi');
    expect(screen.getByTestId('tab-count')).toHaveTextContent('2 sekme • 1 uyuyor');
    expect(screen.getByLabelText('Klavye kısayolları')).toHaveTextContent('Komutlar');
  });
});

describe('screens without a toolbar', () => {
  const controls = () => screen.findByRole('group', { name: 'Pencere denetimleri' });

  it.each([
    ['setup', { vault_exists: false, unlocked: false }, /Başla/],
    ['lock', { vault_exists: true, unlocked: false }, /Kasayı aç/],
  ])('the %s screen can be dragged and closed', async (_, state, action) => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', lang: 'tr', ...state });
    const { container } = render(<App />);
    await screen.findByRole('button', { name: action }); // past the boot screen
    await userEvent.setup().click(within(await controls()).getByRole('button', { name: 'Pencereyi kapat' }));
    expect(wc.close).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-tauri-drag-region]')).not.toBeNull();
  });

  it('the panic screen keeps ordinary window controls', async () => {
    await bootApp();
    await act(() => useUI.getState().setGhost(true));
    expect(screen.getByTestId('ghost-decoy')).toBeInTheDocument();
    expect(await controls()).toBeInTheDocument();
  });
});

describe('tab strip', () => {
  it('keeps one tab selected and moves with the arrow keys', async () => {
    unlocked([tab('a', 'https://a.example/'), tab('b', 'https://b.example/')]);
    render(<TopBar />);
    const user = userEvent.setup();
    const [first] = screen.getAllByRole('tab');
    expect(first).toHaveAttribute('aria-selected', 'true');
    first!.focus();
    await user.keyboard('{ArrowRight}');
    expect(useUI.getState().activeTabId).toBe('b');
    expect(screen.getAllByRole('tab')[1]).toHaveFocus();
  });

  it('pins, labels and sleeps a tab from its context menu', async () => {
    unlocked([tab('a', 'https://a.example/'), tab('b', 'https://b.example/')]);
    render(<TopBar />);
    const user = userEvent.setup();
    const open = () => fireEvent.contextMenu(screen.getByRole('tab', { name: /^b\.example/ }));

    open();
    await user.click(screen.getByRole('menuitem', { name: /^Etiket/ }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Etiket: İş' }));
    expect(screen.getByRole('tab', { name: 'b.example, İş etiketi' })).toBeInTheDocument();

    open();
    await user.click(screen.getByRole('menuitem', { name: 'Sekmeyi uyut' }));
    expect(useUI.getState().tabs[1]!.asleep).toBe(true);

    open();
    await user.click(screen.getByRole('menuitem', { name: 'Sekmeyi sabitle' }));
    const pinned = screen.getAllByRole('tab')[0]!;
    expect(pinned).toHaveAccessibleName('b.example, sabitlenmiş, İş etiketi, uyuyor');
    // A pinned tab is a compact mark without a close button.
    expect(screen.queryByRole('button', { name: 'b.example sekmesini kapat' })).toBeNull();
  });
});

/** A hand that moves the mouse, which `fireEvent.mouseMove` does not say. */
const moved = () => Object.defineProperties(new MouseEvent('mousemove', { bubbles: true }), { movementX: { value: 1 }, movementY: { value: 0 } });

describe('address bar', () => {
  const data = { bookmarks: [bm('1', 'İstanbul Haber', 'https://haber.example/')], history: [visit('https://docs.example/guide', 'Rehber')] };

  it('suggests from tabs, bookmarks and history, with keyboard selection', async () => {
    const user = await bootApp(data);
    const input = screen.getByRole('combobox', { name: 'Adres çubuğu' });
    await user.clear(input);
    await user.type(input, 'istanbul');
    const list = await screen.findByRole('listbox', { name: 'Adres önerileri' });
    const [typed, found, ...more] = within(list).getAllByRole('option');
    expect(more).toEqual([]);
    // What Enter does is on the list, and chosen until an arrow leaves it; the arrows come back to it.
    expect(typed).toHaveTextContent('istanbulGoogle ile ara');
    expect(typed).toHaveAttribute('aria-selected', 'true');
    expect(found).toHaveTextContent('İstanbul Haber');
    // The list opened under a pointer at rest: the engine says it entered the line, but nobody pointed at it.
    fireEvent.mouseEnter(found!);
    fireEvent.mouseOver(found!);
    expect(typed).toHaveAttribute('aria-selected', 'true');
    // Nor does the move of no distance that the engine reports when a line comes under the pointer.
    fireEvent.mouseMove(found!);
    expect(typed).toHaveAttribute('aria-selected', 'true');
    fireEvent(found!, moved());
    expect(found).toHaveAttribute('aria-selected', 'true');
    fireEvent(typed!, moved());
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(typed).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowUp}{Enter}');
    await waitFor(() => expect(useUI.getState().tabs[0]!.url).toBe('https://haber.example/'));
    expect(screen.queryByRole('listbox', { name: 'Adres önerileri' })).toBeNull();
  });

  it('hides the native page while suggestions cover it', async () => {
    const user = await bootApp(data);
    act(() => useUI.setState({ tabs: [tab('a', 'https://a.example/')], activeTabId: 'a' }));
    panes.setRect('a', { x: 0, y: 81, w: 100, h: 100 });
    const input = screen.getByRole('combobox', { name: 'Adres çubuğu' });
    await user.clear(input);
    await user.type(input, 'reh');
    await screen.findByRole('listbox', { name: 'Adres önerileri' });
    expect(buildSpecs().every((s) => s.rect === null)).toBe(true);
  });

  it('resolves the likely host ahead of Enter, but never from a private tab', async () => {
    const user = await bootApp(data);
    const input = screen.getByRole('combobox', { name: 'Adres çubuğu' });
    await user.type(input, 'docs');
    await waitFor(() => expect(b.netPrefetch).toHaveBeenCalledWith('https://docs.example', useUI.getState().activeTabId));
    b.netPrefetch.mockClear();
    await user.keyboard('{Escape}');
    act(() => void useUI.getState().newTab({ isPrivate: true }));
    await user.type(screen.getByRole('combobox', { name: 'Adres çubuğu' }), 'docs.example');
    await act(() => new Promise<void>((r) => setTimeout(r, 200)));
    expect(b.netPrefetch).not.toHaveBeenCalled();
  });
});

describe('shield card', () => {
  it('lists what was blocked on this site and switches the shield per site', async () => {
    b.shieldSetSite.mockResolvedValue(makeVault({ shield_exceptions: ['news.example'] }));
    unlocked([tab('a', 'https://www.news.example/')]);
    useUI.setState({
      events: [
        { seq: 1, ts_ms: 1, kind: 'tracker', target: 'https://spy.example/p.js', source: 'https://www.news.example/', rule: 'r' },
        { seq: 2, ts_ms: 2, kind: 'ad', target: 'https://ads.example/a', source: 'https://other.example/', rule: 'r' },
      ],
    });
    render(<TopBar />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Kalkan denetimi' }));
    const card = screen.getByRole('dialog', { name: 'Kalkan denetimi' });
    expect(within(card).getByText('news.example')).toBeInTheDocument();
    expect(within(card).queryByText('spy.example')).toBeNull();
    await user.click(within(card).getByRole('button', { name: /^Engellenenler ve bağlantılar/ }));
    expect(within(card).getByText('spy.example')).toBeInTheDocument();
    expect(within(card).queryByText('ads.example')).toBeNull();
    await user.click(within(card).getByRole('switch', { name: 'Bu sitede Kalkan' }));
    expect(b.shieldSetSite).toHaveBeenCalledWith('https://www.news.example/', false);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Kalkan denetimi' })).toBeNull();
  });
});

describe('keyboard shortcuts', () => {
  const press = (key: string, shift = false) => fireEvent.keyDown(window, { key, ctrlKey: true, shiftKey: shift });

  it('opens, closes and cycles tabs, and always cancels the engine default', async () => {
    await bootApp();
    act(() => void press('t'));
    expect(useUI.getState().tabs).toHaveLength(2);
    act(() => void press('N', true));
    expect(useUI.getState().tabs[2]!.isPrivate).toBe(true);
    // A tap of Ctrl+Tab switches when Ctrl is let go.
    act(() => void press('Tab'));
    act(() => void fireEvent.keyUp(window, { key: 'Control' }));
    expect(useUI.getState().activeTabId).toBe(useUI.getState().tabs[0]!.id);
    act(() => void press('Tab', true));
    act(() => void fireEvent.keyUp(window, { key: 'Control' }));
    expect(useUI.getState().activeTabId).toBe(useUI.getState().tabs[2]!.id);
    act(() => void press('w'));
    expect(useUI.getState().tabs).toHaveLength(2);
    expect(fireEvent.keyDown(window, { key: 'F5' })).toBe(false); // the shell must never reload
  });

  it('Ctrl+L focuses the one field to type in; Ctrl+B and Ctrl+K open their surfaces', async () => {
    await bootApp();
    // A new tab has its search in the middle; on a page it is the address field.
    screen.getByRole('combobox', { name: 'Adres çubuğu' }).blur();
    act(() => void press('l'));
    expect(screen.getByRole('combobox', { name: 'KUZGUN Arama' })).toHaveFocus();
    const tabs = useUI.getState().tabs;
    act(() => useUI.setState({ tabs: [tab('a', 'https://site.example/')], activeTabId: 'a' }));
    act(() => void press('l'));
    expect(screen.getByRole('combobox', { name: 'Adres çubuğu' })).toHaveFocus();
    act(() => useUI.setState({ tabs, activeTabId: tabs[0]!.id }));
    act(() => void press('b'));
    expect(screen.getByRole('dialog', { name: 'Yer imleri' })).toBeInTheDocument();
    act(() => void press('k'));
    expect(screen.getByRole('dialog', { name: 'Komut paleti' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Yer imleri' })).toBeNull();
    act(() => void press('k'));
    expect(screen.queryByRole('dialog', { name: 'Komut paleti' })).toBeNull();
  });
});

describe('command palette', () => {
  it('searches tabs, bookmarks, history, commands and themes', () => {
    unlocked([tab('a', 'https://a.example/')], { bookmarks: [bm('1', 'Örnek Banka', 'https://bank.example/')], history: [visit('https://wiki.example/', 'Viki')] });
    const all = paletteItems();
    const groups = (q: string) => [...new Set(searchPalette(all, q).map((i) => i.group))];
    expect(groups('')).toEqual(['Açık sekmeler', 'Komutlar']);
    expect(groups('ornek')).toEqual(['Yer imleri']);
    expect(groups('viki')).toEqual(['Geçmiş']);
    expect(groups('celik')).toEqual(['Tema']);
    expect(searchPalette(all, 'yeni gizli')[0]!.title).toBe('Yeni gizli sekme');
  });

  it('runs the highlighted entry with Enter', async () => {
    b.updateTheme.mockResolvedValue(makeVault());
    const user = await bootApp();
    await user.click(screen.getByRole('button', { name: 'Komut paleti' }));
    await user.type(screen.getByRole('combobox', { name: /komut ara/i }), 'çelik{Enter}');
    expect(b.updateTheme).toHaveBeenCalledWith(expect.objectContaining({ accent: '#38BDF8' }));
    expect(screen.queryByRole('dialog', { name: 'Komut paleti' })).toBeNull();
  });
});

describe('drawers', () => {
  const data = { folders: ['İş'], bookmarks: [bm('1', 'Panel', 'https://panel.example/', 'İş'), bm('2', 'Günlük', 'https://gunluk.example/')] };

  it('bookmarks: search, edit, delete and folders', async () => {
    const user = await bootApp(data);
    act(() => useUI.getState().setPanel('bookmarks'));
    const drawer = screen.getByRole('dialog', { name: 'Yer imleri' });
    expect(within(drawer).getByRole('region', { name: 'İş' })).toHaveTextContent('Panel');

    await user.type(within(drawer).getByRole('searchbox'), 'gunluk');
    expect(within(drawer).queryByText('Panel')).toBeNull();
    await user.clear(within(drawer).getByRole('searchbox'));

    b.updateBookmark.mockResolvedValue(makeVault(data));
    await user.click(within(drawer).getByRole('button', { name: 'Panel yer imini düzenle' }));
    const title = within(drawer).getByLabelText('Başlık');
    await user.clear(title);
    await user.type(title, 'Yönetim');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(b.updateBookmark).toHaveBeenCalledWith('1', 'Yönetim', 'https://panel.example/', 'İş');

    b.createFolder.mockResolvedValue(makeVault(data));
    await user.click(within(drawer).getByRole('button', { name: 'Yeni klasör' }));
    await user.type(within(drawer).getByLabelText('Klasör adı'), 'Okuma{Enter}');
    expect(b.createFolder).toHaveBeenCalledWith('Okuma');

    b.removeBookmark.mockResolvedValue(makeVault());
    await user.click(await within(drawer).findByRole('button', { name: 'Günlük yer imini sil' }));
    expect(b.removeBookmark).toHaveBeenCalledWith('2');
  });

  it('history: clearing asks once, then wipes', async () => {
    b.historyClear.mockResolvedValue(makeVault());
    const user = await bootApp({ history: [visit('https://docs.example/', 'Belgeler')] });
    act(() => useUI.getState().openHistory());
    const drawer = await screen.findByTestId('history-page');
    expect(within(drawer).getByRole('region', { name: 'Bugün' })).toHaveTextContent('Belgeler');
    await user.click(within(drawer).getByRole('button', { name: 'Geçmişi temizle' }));
    expect(b.historyClear).not.toHaveBeenCalled();
    await user.click(within(drawer).getByRole('button', { name: 'Evet, hepsini sil' }));
    expect(b.historyClear).toHaveBeenCalled();
    expect(await within(drawer).findByText('Geçmiş boş')).toBeInTheDocument();
  });

  it('downloads: keeps a finished file only when asked', async () => {
    const item = { id: 7, pane: 'x', file_name: 'rapor.pdf', host: 'files.example', received: 2048, total: 2048, state: 'ready' as const };
    b.downloadsList.mockResolvedValue([item]);
    b.downloadSave.mockResolvedValue('C:/Downloads/rapor.pdf');
    const user = await bootApp();
    act(() => useUI.getState().openDownloads());
    const drawer = await screen.findByTestId('downloads-page');
    expect(await within(drawer).findByText('rapor.pdf')).toBeInTheDocument();
    expect(drawer).toHaveTextContent('2,0 KB');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(b.downloadSave).toHaveBeenCalledWith(7);
    await waitFor(() => expect(useUI.getState().toast).toContain('rapor.pdf'));
  });

  it('settings: writes changes to the vault and warns about the cookie restart', async () => {
    b.updateSettings.mockResolvedValue(makeVault());
    const user = await bootApp();
    act(() => useUI.getState().openSettings());
    const drawer = await screen.findByRole('region', { name: 'Ayarlar' });
    await user.click(within(drawer).getByRole('button', { name: 'Gizlilik ve güvenlik' }));
    expect(drawer).toHaveTextContent('yeniden başlatıldığında');
    await user.click(within(drawer).getByRole('button', { name: 'Performans' }));
    await user.click(within(drawer).getByRole('switch', { name: 'Sekme uyutma' }));
    expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ memory_saver: false }));
  });
});

describe('clearing the session', () => {
  it('asks first, then wipes with the chosen history option', async () => {
    b.sessionClear.mockResolvedValue(makeVault());
    const user = await bootApp();
    await user.click(screen.getByRole('button', { name: 'Oturumu temizle' }));
    const dialog = screen.getByRole('dialog', { name: 'Oturumu temizle' });
    expect(b.sessionClear).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Gezinme geçmişini de sil' }));
    await user.click(within(dialog).getByRole('button', { name: 'Temizle' }));
    expect(b.sessionClear).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('dialog', { name: 'Oturumu temizle' })).toBeNull();
  });
});
