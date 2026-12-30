import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BagDrawer, { byPage } from './BagDrawer';
import AutomationDrawer from './AutomationDrawer';
import { bridge } from '../lib/bridge';
import { shortcutFor } from '../lib/shortcuts';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { Macro, SnapshotMeta, Tab, Watcher } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const tab = (id: string, over: Partial<Tab> = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });

function unlocked(tabs: Tab[], macros: Macro[] = []) {
  const vault = makeVault();
  vault.data.macros = macros;
  useUI.setState({ vault, phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('offline bag', () => {
  const copy = (id: string, url: string, saved_ms: number): SnapshotMeta => ({ id, url, title: 'Yazı', saved_ms, excerpt: 'İlk satır', bytes: 3 * 1024 });

  it('groups the copies of one page', () => {
    const grouped = byPage([copy('3', 'https://a.example/x', 3), copy('2', 'https://b.example/', 2), copy('1', 'https://a.example/x', 1)]);
    expect(grouped.map(([url, list]) => [url, list.map((c) => c.id)])).toEqual([
      ['https://a.example/x', ['3', '1']],
      ['https://b.example/', ['2']],
    ]);
  });

  it('saves the open page and reads a copy as plain text', async () => {
    unlocked([tab('a')]);
    b.bagList.mockResolvedValue([copy('c1', 'https://a.example/', 5)]);
    b.bagRead.mockResolvedValue({ url: 'https://a.example/', title: 'Yazı', saved_ms: 5, blocks: [{ tag: 'h2', text: 'Başlık' }, { tag: 'p', text: '<img src=x>' }] });
    let done = () => {};
    b.bagSave.mockReturnValue(new Promise<void>((r) => (done = r)));
    render(<BagDrawer />);
    expect(await screen.findByText('1 kopya bu bilgisayarda 3 KB yer tutuyor.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Bu sayfayı çantaya kaydet' }));
    expect(b.bagSave).toHaveBeenCalledWith('a');
    // It says that it is at work, and is not asked twice.
    expect(screen.getByRole('button', { name: 'Kaydediliyor…' })).toBeDisabled();
    await act(async () => done());
    expect(screen.getByRole('button', { name: 'Bu sayfayı çantaya kaydet' })).toBeEnabled();
    await userEvent.click(await screen.findByRole('button', { name: /kopyasını oku/ }));
    expect(await screen.findByRole('heading', { name: 'Başlık' })).toBeInTheDocument();
    // Saved text is text: nothing in it becomes markup.
    expect(screen.getByText('<img src=x>')).toBeInTheDocument();
  });
});

describe('a private tab', () => {
  it('puts nothing into the bag, and says why', async () => {
    unlocked([{ ...tab('a'), isPrivate: true }]);
    b.bagList.mockResolvedValue([]);
    render(<BagDrawer />);
    expect(screen.getByRole('button', { name: 'Bu sayfayı çantaya kaydet' })).toBeDisabled();
    expect(screen.getByText('Gizli sekmeden kalıcı kayıt yapılmaz.')).toBeInTheDocument();
  });
});

describe('saved copy against the page now', () => {
  const copy: SnapshotMeta = { id: 'c1', url: 'https://a.example/', title: 'Yazı', saved_ms: 5, excerpt: 'İlk satır', bytes: 2048 };

  it('marks added and removed lines apart', async () => {
    unlocked([tab('a')]);
    useUI.setState({ tabs: [makeTab({ id: 'a', url: 'https://a.example/' })] });
    b.bagList.mockResolvedValue([copy]);
    b.bagCompare.mockResolvedValue([
      { change: 'same', text: 'Başlık' },
      { change: 'removed', text: 'Fiyat 100' },
      { change: 'added', text: 'Fiyat 80' },
    ]);
    render(<BagDrawer />);
    await userEvent.click(await screen.findByRole('button', { name: /şimdiki sayfayla karşılaştır/ }));
    expect(b.bagCompare).toHaveBeenCalledWith('a', 'c1');
    expect(await screen.findByText('1 satır eklenmiş, 1 satır kaldırılmış')).toBeInTheDocument();
    expect(screen.getByText(/Fiyat 80/).closest('li')).toHaveAttribute('data-change', 'added');
    expect(screen.getByText(/Fiyat 100/).closest('li')).toHaveAttribute('data-change', 'removed');
  });

  it('waits for the saved page to be the one open', async () => {
    unlocked([tab('a')]);
    useUI.setState({ tabs: [makeTab({ id: 'a', url: 'https://elsewhere.example/' })] });
    b.bagList.mockResolvedValue([copy]);
    render(<BagDrawer />);
    expect(await screen.findByRole('button', { name: /şimdiki sayfayla karşılaştır/ })).toBeDisabled();
  });
});

describe('watching and macros', () => {
  const watcher: Watcher = {
    id: 'w1',
    url: 'https://magaza.example/urun',
    label: 'Kulaklık',
    selector: '#fiyat',
    value: '999 TL',
    previous: '1.200 TL',
    changed_ms: 4,
    checked_ms: 4,
    every_min: 60,
    only_drop: false,
    webhook: '',
  };

  it('starts watching the selected value', async () => {
    unlocked([tab('a')]);
    b.watchTarget.mockResolvedValue({ url: 'https://a.example/', title: 'a.example', selector: '#fiyat', value: '1.200 TL' });
    render(<AutomationDrawer />);
    await userEvent.click(screen.getByRole('button', { name: 'Seçili değeri takip et' }));
    await userEvent.click(await screen.findByRole('switch', { name: 'Yalnız fiyat düşünce haber ver' }));
    await userEvent.click(screen.getByRole('button', { name: 'Takibi başlat' }));
    expect(b.watchersAdd).toHaveBeenCalledWith({
      url: 'https://a.example/',
      selector: '#fiyat',
      value: '1.200 TL',
      label: 'a.example',
      every_min: 60,
      only_drop: true,
      webhook: '',
    });
  });

  it('says why a value cannot be watched', async () => {
    unlocked([tab('a')]);
    b.watchTarget.mockRejectedValue({ code: 'not_watchable', message: 'x' });
    render(<AutomationDrawer />);
    await userEvent.click(screen.getByRole('button', { name: 'Seçili değeri takip et' }));
    await waitFor(() => expect(ui().toast).toContain('takip kurulamıyor'));
  });

  it('shows the old and new value and checks on request', async () => {
    unlocked([tab('a')]);
    b.watchersList.mockResolvedValue([watcher]);
    b.watchersCheck.mockResolvedValue([{ ...watcher, value: '950 TL', previous: '999 TL' }]);
    render(<AutomationDrawer />);
    await userEvent.click(await screen.findByRole('button', { name: 'Kulaklık değerini şimdi denetle' }));
    expect(await screen.findByText('950 TL')).toBeInTheDocument();
  });

  it('saves the open pages as a macro, without private ones', async () => {
    unlocked([tab('a'), tab('b'), tab('g', { isPrivate: true })]);
    b.macroSave.mockResolvedValue(makeVault());
    render(<AutomationDrawer />);
    await userEvent.type(screen.getByLabelText(/makro olarak kaydet/), 'Sabah');
    await userEvent.click(screen.getByRole('button', { name: 'Makroyu kaydet' }));
    expect(b.macroSave).toHaveBeenCalledWith({ name: 'Sabah', urls: ['https://a.example/', 'https://b.example/'], split: false, screen: '' });
  });

  it('opens a macro side by side on the chosen screen with Alt+Shift+1', () => {
    unlocked([tab('a')], [{ name: 'Sabah', urls: ['https://x.example/', 'https://y.example/'], split: true, screen: '0' }]);
    const action = shortcutFor({ key: '!', code: 'Digit1', altKey: true, shiftKey: true, ctrlKey: false, metaKey: false });
    expect(action).toBe('macro1');
    ui().runShortcut('macro1');
    const { tabs, split } = ui();
    expect(tabs.map((t) => t.url)).toContain('https://y.example/');
    expect(split.enabled).toBe(true);
    expect(tabs.find((t) => t.id === split.left)?.url).toBe('https://x.example/');
    expect(b.windowPlace).toHaveBeenCalledWith('0');
    // AltGr (Ctrl+Alt) still types symbols.
    expect(shortcutFor({ key: '#', code: 'Digit3', altKey: true, shiftKey: true, ctrlKey: true, metaKey: false })).toBeNull();
  });
});
