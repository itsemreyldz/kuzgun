import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookmarksDrawer } from './BookmarksDrawer';
import { Dock } from './Dock';
import { SweepDialog } from './SweepDialog';
import { StartPage } from './StartPage';
import { bridge } from '../lib/bridge';
import { savedData, savedTime, sessionLine } from '../lib/digest';
import { dockPaneId, isDockPane } from '../lib/dock';
import { sweepable } from '../lib/sweep';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { Bookmark, Tab, VaultView } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
// jsdom draws nothing.
vi.mock('../lib/cover', async (original) => ({
  ...(await original<typeof import('../lib/cover')>()),
  toCover: vi.fn(async () => 'data:image/jpeg;base64,AAAA'),
}));

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const tab = (id: string, url: string, title = id, over: Partial<Tab> = {}) => makeTab({ id, url, title, ...over });

function unlocked(tabs: Tab[], change: (v: VaultView) => void = () => {}) {
  const vault = makeVault();
  change(vault);
  useUI.setState({ vault, phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
  return vault;
}

const card = (over: Partial<Bookmark> = {}): Bookmark => ({ id: 'b1', title: 'Örnek', url: 'https://a.example/', created_ms: 1, folder: '', ...over });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('the tab sweeper', () => {
  const tabs = [
    tab('main', 'https://kus.example/kuzgun', 'Kuzgun zekası araştırması'),
    tab('same', 'https://www.kus.example/alet', 'Alet kullanımı'),
    tab('child', 'https://baska.example/', 'Bambaşka', { from: 'main' }),
    tab('grandchild', 'https://ucuncu.example/', 'Daha da başka', { from: 'child' }),
    tab('words', 'https://ansiklopedi.example/', 'Kuzgun zekası ne kadar yüksek'),
    tab('other', 'https://haber.example/', 'Bugünün haberleri'),
    tab('pinned', 'https://kus.example/p', 'Sabit', { pinned: true }),
    tab('private', 'https://kus.example/g', 'Gizli', { isPrivate: true }),
    tab('empty', '', 'Yeni Sekme'),
  ];

  it('finds the same research and leaves everything else', () => {
    expect(sweepable(tabs, 'main').map((t) => t.id)).toEqual(['same', 'child', 'grandchild', 'words']);
    expect(sweepable(tabs, 'empty')).toEqual([]);
    // Country domains and addresses do not make everything one site.
    const local = [tab('a', 'https://bir.com.tr/'), tab('b', 'https://iki.com.tr/'), tab('c', 'http://10.0.0.1/'), tab('d', 'http://10.0.1.1/')];
    expect(sweepable(local, 'a')).toEqual([]);
    expect(sweepable(local, 'c')).toEqual([]);
  });

  it('asks first, spares what the user unticks and keeps the main tab', async () => {
    const user = userEvent.setup();
    unlocked(tabs);
    act(() => ui().openSweep('main'));
    render(<SweepDialog keep="main" />);
    expect(screen.getByRole('button', { name: '4 sekmeyi kapat' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Alet kullanımı/ }));
    await user.click(screen.getByRole('button', { name: '3 sekmeyi kapat' }));
    expect(ui().tabs.map((t) => t.id)).toEqual(['main', 'same', 'other', 'pinned', 'private', 'empty']);
    expect(ui().activeTabId).toBe('main');
    expect(ui().sweeping).toBeNull();
  });

  it('needs a page to start from', () => {
    unlocked([tab('empty', '', 'Yeni Sekme')]);
    act(() => ui().openSweep());
    expect(ui().sweeping).toBeNull();
    expect(ui().toast).toMatch(/Süpürge/);
  });
});

describe('the quick dock', () => {
  const app = { url: 'https://mesaj.example/', title: 'Mesajlar' };

  it('stays out of the way until something is pinned', () => {
    unlocked([tab('a', 'https://a.example/')]);
    const { container } = render(<Dock />);
    expect(container).toBeEmptyDOMElement();
  });

  it('opens a pinned app beside the page and keeps it alive when closed', async () => {
    const user = userEvent.setup();
    unlocked([tab('a', 'https://a.example/')], (v) => (v.data.dock = [app]));
    render(<Dock />);
    await user.click(screen.getByRole('button', { name: 'Mesajlar uygulamasını aç' }));
    expect(screen.getByRole('region', { name: 'Mesajlar yan bölmesi' })).toBeInTheDocument();
    expect(screen.getByTestId('native-pane')).toHaveAttribute('data-pane-id', dockPaneId(app.url));
    await user.click(screen.getByRole('button', { name: 'Yan bölmeyi kapat' }));
    expect(screen.queryByTestId('native-pane')).toBeNull();
    expect(ui().dockLive).toEqual([app.url]);
    expect(isDockPane(dockPaneId(app.url))).toBe(true);
  });

  it('opens links from the app in a tab and closes the pane on Ctrl+W', () => {
    unlocked([tab('a', 'https://a.example/')], (v) => (v.data.dock = [app]));
    act(() => ui().openDock(app.url));
    act(() => ui().applyPaneEvent({ kind: 'shortcut', id: dockPaneId(app.url), action: 'close_tab' }));
    expect(ui().dockOpen).toBeNull();
    expect(ui().tabs).toHaveLength(1);
    act(() => ui().applyPaneEvent({ kind: 'open_tab', id: dockPaneId(app.url), url: 'https://b.example/' }));
    expect(ui().tabs.map((t) => t.url)).toContain('https://b.example/');
  });

  it('pins a page, refuses a fifth one and forgets everything on lock', async () => {
    const vault = unlocked([tab('a', 'https://a.example/', 'A')]);
    b.dockAdd.mockResolvedValue(vault);
    await act(() => ui().pinToDock('a'));
    expect(b.dockAdd).toHaveBeenCalledWith('A', 'https://a.example/');

    const full = makeVault();
    full.data.dock = [1, 2, 3, 4].map((n) => ({ url: `https://${n}.example/`, title: `${n}` }));
    act(() => useUI.setState({ vault: full }));
    await act(() => ui().pinToDock('a'));
    expect(b.dockAdd).toHaveBeenCalledTimes(1);
    expect(ui().toast).toMatch(/dolu/);

    act(() => ui().openDock('https://1.example/'));
    await act(() => ui().lock());
    expect([ui().dockOpen, ui().dockLive]).toEqual([null, []]);
  });
});

describe('bookmark cards', () => {
  it('shows pictures and notes, and saves both', async () => {
    const user = userEvent.setup();
    const vault = unlocked([tab('a', 'https://a.example/')], (v) => (v.data.bookmarks = [card({ note: 'okunacak' })]));
    b.updateBookmark.mockResolvedValue(vault);
    b.describeBookmark.mockResolvedValue(vault);
    render(<BookmarksDrawer />);
    await user.click(screen.getByRole('button', { name: 'Kart görünümü' }));
    expect(screen.getByText('okunacak')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Örnek yer imini düzenle' }));
    const form = screen.getByRole('form', { name: 'Yer imini düzenle' });
    await user.clear(within(form).getByRole('textbox', { name: 'Not' }));
    await user.type(within(form).getByRole('textbox', { name: 'Not' }), 'okundu');
    fireEvent.change(within(form).getByLabelText('Kapak resmi seç'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
    await within(form).findByRole('img', { name: 'Seçilen kapak' });
    await user.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(b.describeBookmark).toHaveBeenCalledWith('b1', 'okundu', 'data:image/jpeg;base64,AAAA'));
  });

  it('offers the page picture only for the page that is open', async () => {
    const user = userEvent.setup();
    unlocked([tab('a', 'https://elsewhere.example/')], (v) => (v.data.bookmarks = [card()]));
    useUI.setState({ editingBookmark: 'b1' });
    render(<BookmarksDrawer />);
    expect(screen.getByRole('button', { name: 'Sayfanın görüntüsünü kullan' })).toBeDisabled();
    act(() => useUI.setState({ tabs: [tab('a', 'https://a.example/')] }));
    b.paneScreenshot.mockResolvedValue('iVBORw0KGgo=');
    await user.click(screen.getByRole('button', { name: 'Sayfanın görüntüsünü kullan' }));
    await screen.findByRole('img', { name: 'Seçilen kapak' });
    expect(b.paneScreenshot).toHaveBeenCalledWith('a', false);
  });
});

describe('where was I, and this week', () => {
  it('sums the last session up in one line', () => {
    expect(sessionLine([{ title: 'Kuzgunlar - Vikipedi' }])).toBe('Kuzgunlar');
    expect(sessionLine(['A | X', 'A | Y', 'B', 'C', 'D'].map((title) => ({ title })))).toBe('A, B ve 2 konu daha');
  });

  it('turns the count into estimates', () => {
    expect([savedData(10), savedData(1000), savedData(20_000)]).toEqual(['0,6 MB', '60 MB', '1,2 GB']);
    expect([savedTime(100), savedTime(12_000), savedTime(150_000)]).toEqual(['5 sn', '10 dk', '2 sa 5 dk']);
  });

  it('shows the weekly card only when there is something to tell', async () => {
    unlocked([tab('a', '')]);
    b.privacySummary.mockResolvedValue({ today: 0, week: 0 });
    const first = render(<StartPage tabId="a" />);
    await waitFor(() => expect(b.privacySummary).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'BUGÜN KORUNAN GİZLİLİK' })).toBeNull();
    first.unmount();

    b.privacySummary.mockResolvedValue({ today: 40, week: 1200 });
    render(<StartPage tabId="a" />);
    const week = await screen.findByRole('region', { name: 'BUGÜN KORUNAN GİZLİLİK' });
    expect(week).toHaveTextContent('40');
    expect(week).toHaveTextContent('1.200');
    expect(week).toHaveTextContent('KOTA (TAHMİNİ)');
    expect(week).toHaveTextContent('72 MB');
  });
});
