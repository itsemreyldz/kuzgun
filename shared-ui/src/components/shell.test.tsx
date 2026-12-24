import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hiddenIds, makeTab, resetUIForTests, useUI, wholeSession } from '../store';
import { sunsetState } from '../lib/ambient';
import { findParcel } from '../lib/parcel';
import { ParcelCard } from './ParcelCard';
import { MiniBar } from './MiniBar';
import { buildSpecs } from '../lib/panes';
import { LEVELS, levelOf, withLevel } from '../lib/privacyLevel';
import { companyOf } from '../lib/companies';
import { ShieldPopover } from './ShieldPopover';
import { OnboardingWizard } from '../features/onboarding/OnboardingWizard';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import { paletteItems } from './CommandPalette';
import { TabSwitcher } from './TabSwitcher';
import { bridge } from '../lib/bridge';
import { thumbs } from '../lib/thumbs';
import { panes } from '../lib/panes';
import type { Tab } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
// jsdom draws nothing.
vi.mock('../lib/cover', () => ({ pngBlob: vi.fn(() => new Blob()), toCover: vi.fn(async () => 'data:image/jpeg;base64,AAAA') }));

const ui = () => useUI.getState();
const tab = (id: string, over: Partial<Tab> = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });
const urls = () => ui().tabs.map((t) => t.url);

function unlocked(tabs: Tab[]) {
  panes.setTabs(tabs);
  useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  thumbs.clear();
});

describe('work spaces', () => {
  it('keep their own tabs and unload the ones left behind', () => {
    unlocked([tab('a'), tab('b')]);
    act(() => ui().selectTab('b'));
    act(() => ui().switchSpace('work'));
    expect(ui().space).toBe('work');
    expect(urls()).toEqual(['']);
    expect(ui().parked.daily?.tabs.every((t) => t.asleep)).toBe(true);

    act(() => void ui().newTab({ url: 'https://is.example/' }));
    act(() => ui().switchSpace('daily'));
    expect(urls()).toEqual(['https://a.example/', 'https://b.example/']);
    // The tab that was open loads again; the other one stays unloaded.
    expect(ui().activeTabId).toBe('b');
    expect(ui().tabs.map((t) => t.asleep)).toEqual([true, false]);
    // The empty start tab of the work space was not kept.
    expect(ui().parked.work?.tabs.map((t) => t.url)).toEqual(['https://is.example/']);
  });

  it('save every space, so a restart loses none of them', () => {
    unlocked([tab('a')]);
    act(() => ui().switchSpace('research'));
    act(() => void ui().newTab({ url: 'https://borsa.example/' }));
    expect(wholeSession(ui()).map((t) => [t.url, t.space])).toEqual([
      ['https://borsa.example/', 'research'],
      ['https://a.example/', undefined],
    ]);

    act(() => useUI.setState({ space: 'daily', parked: {}, tabs: [makeTab({ id: 'x' })], activeTabId: 'x', restore: [
      { url: 'https://a.example/', title: 'A', pinned: false, tag: null },
      { url: 'https://borsa.example/', title: 'B', pinned: false, tag: null, space: 'research' },
    ] }));
    act(() => ui().restoreSession());
    expect(urls()).toEqual(['https://a.example/']);
    expect(ui().parked.research?.tabs.map((t) => t.url)).toEqual(['https://borsa.example/']);
  });

  it('open only private tabs in the ghost window and forget them on leaving', () => {
    unlocked([tab('a')]);
    act(() => ui().switchSpace('ghost'));
    act(() => void ui().newTab({ url: 'https://gizli.example/' }));
    expect(ui().tabs.every((t) => t.isPrivate)).toBe(true);
    expect(wholeSession(ui()).map((t) => t.url)).toEqual(['https://a.example/']);
    act(() => ui().switchSpace('daily'));
    expect(ui().parked.ghost).toBeUndefined();
    act(() => ui().switchSpace('ghost'));
    expect(urls()).toEqual(['']);
  });

  it('bring a space forward when one of its countdowns ends', () => {
    unlocked([tab('a')]);
    act(() => useUI.setState({ tabs: [tab('a', { alarmAt: Date.now() - 1 })] }));
    act(() => ui().switchSpace('game'));
    act(() => ui().fireAlarms());
    expect([ui().space, ui().activeTabId, ui().tabs[0]!.alarmAt]).toEqual(['daily', 'a', null]);
  });

  it('offers the previous session from the palette only while there is one', () => {
    unlocked([tab('a')]);
    const titles = () => paletteItems().map((i) => i.title);
    expect(titles()).not.toContain('Oturumu Geri Yükle');
    act(() => useUI.setState({ restore: [{ url: 'https://eski.example/', title: 'Eski', pinned: false, tag: null }] }));
    expect(titles()).toContain('Oturumu Geri Yükle');
  });

  it('close with the vault and are reachable from the palette', async () => {
    unlocked([tab('a')]);
    const names = paletteItems().map((i) => i.title);
    for (const name of ['İş', 'Üniversite', 'Araştırma', 'Oyun']) expect(names).toContain(`Çalışma alanına geç: ${name}`);
    expect(names).not.toContain('Çalışma alanına geç: Kişisel');
    act(() => ui().switchSpace('work'));
    await act(() => ui().lock());
    expect([ui().space, ui().parked]).toEqual(['daily', {}]);
  });
});

describe('the Ctrl+Tab grid', () => {
  const key = (k: string) => act(() => void fireEvent.keyDown(window, { key: k }));
  const release = () => act(() => void fireEvent.keyUp(window, { key: 'Control' }));
  const wait = () => act(() => new Promise<void>((done) => setTimeout(done, 260)));

  it('switches on a tap without ever showing', async () => {
    unlocked([tab('a'), tab('b')]);
    render(<TabSwitcher />);
    act(() => ui().openSwitcher(1));
    expect(screen.queryByRole('listbox')).toBeNull();
    release();
    expect(ui().activeTabId).toBe('b');
    await wait();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('opens the switcher without picturing a private page', async () => {
    unlocked([tab('a', { isPrivate: true }), tab('b')]);
    panes.setRect('a', { x: 0, y: 0, w: 800, h: 600 });
    render(<TabSwitcher />);
    act(() => ui().openSwitcher(1));
    await wait();
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(bridge.paneScreenshot).not.toHaveBeenCalled();
  });

  it('shows every tab while held and jumps where the arrows point', async () => {
    unlocked([tab('a'), tab('b'), tab('c', { isPrivate: true })]);
    panes.setRect('a', { x: 0, y: 0, w: 800, h: 600 });
    vi.mocked(bridge).paneScreenshot.mockResolvedValue('AAAA');
    render(<TabSwitcher />);
    act(() => ui().openSwitcher(1));
    await wait();
    expect(screen.getAllByRole('option').map((o) => o.getAttribute('aria-label'))).toEqual(['a', 'b', 'c']);
    // The tab in front was pictured just now; the others are shown by name.
    expect(bridge.paneScreenshot).toHaveBeenCalledWith('a', false);
    expect(thumbs.get('a')).toMatch(/^data:image/);
    expect(screen.getByRole('option', { name: 'b' })).toHaveAttribute('aria-selected', 'true');
    key('ArrowRight');
    expect(screen.getByRole('option', { name: 'c' })).toHaveAttribute('aria-selected', 'true');
    key('Enter');
    expect(ui().activeTabId).toBe('c');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('can be given up with Escape or taken with the mouse', async () => {
    unlocked([tab('a'), tab('b'), tab('c')]);
    render(<TabSwitcher />);
    act(() => ui().openSwitcher(1));
    await wait();
    key('Escape');
    expect(ui().activeTabId).toBe('a');
    act(() => ui().openSwitcher(1));
    await wait();
    fireEvent.click(screen.getByText('c'));
    expect(ui().activeTabId).toBe('c');
  });

  it('does not hang open when Ctrl was released inside a page', async () => {
    unlocked([tab('a'), tab('b')]);
    vi.mocked(bridge).controlHeld.mockResolvedValue(false);
    render(<TabSwitcher />);
    act(() => ui().applyPaneEvent({ kind: 'shortcut', id: 'a', action: 'next_tab' }));
    await wait();
    expect([ui().switcher, ui().activeTabId]).toEqual([null, 'b']);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('forgets the pictures when the vault locks', async () => {
    unlocked([tab('a'), tab('b')]);
    panes.setRect('a', { x: 0, y: 0, w: 800, h: 600 });
    vi.mocked(bridge).paneScreenshot.mockResolvedValue('AAAA');
    await act(() => thumbs.capture('a'));
    expect(thumbs.get('a')).toBeDefined();
    await act(() => ui().lock());
    expect(thumbs.get('a')).toBeUndefined();
  });
});

describe('ambient modes and the digital sunset', () => {
  it('silence, hide distracting tabs and give them back', () => {
    unlocked([tab('v', { url: 'https://www.youtube.com/watch?v=1' }), tab('a')]);
    act(() => ui().setAmbient('library'));
    expect(ui().activeTabId).toBe('a');
    expect(hiddenIds(ui())).toEqual(['v']);
    expect(bridge.noticesQuiet).toHaveBeenLastCalledWith(true);
    expect(bridge.paneTool).toHaveBeenCalledWith('a', 'warm', [12]);
    expect(bridge.paneSetAudio).toHaveBeenCalledWith('a', true, 100);
    act(() => ui().setAmbient('home'));
    expect(hiddenIds(ui())).toEqual([]);
    expect(bridge.noticesQuiet).toHaveBeenLastCalledWith(false);
    expect(bridge.paneSetAudio).toHaveBeenLastCalledWith(expect.any(String), false, 100);
  });

  it('does not take the engine echo of its own silence as the user muting', () => {
    unlocked([tab('a')]);
    act(() => ui().setAmbient('library'));
    act(() => ui().applyPaneEvent({ kind: 'audio', id: 'a', playing: false, muted: true }));
    act(() => ui().setAmbient('home'));
    expect(ui().tabs[0]!.muted).toBe(false);
    expect(bridge.paneSetAudio).toHaveBeenLastCalledWith('a', false, 100);
  });

  it('turns pages dark at night and back afterwards', () => {
    unlocked([tab('a')]);
    act(() => ui().setAmbient('night'));
    expect(bridge.paneForceDark).toHaveBeenLastCalledWith('a', true);
    act(() => ui().setAmbient('home'));
    expect(bridge.paneForceDark).toHaveBeenLastCalledWith('a', false);
    expect(ui().tabs[0]!.dark).toBe(false);
  });

  it('knows when the evening starts and ends', () => {
    const at = (h: number) => sunsetState('20:00', new Date(2026, 0, 5, h, 0))!;
    expect([at(12).on, at(21).on, at(3).on]).toEqual([false, true, true]);
    expect(at(21).next).toEqual(new Date(2026, 0, 6, 6, 0));
    expect(sunsetState('', new Date())).toBeNull();
    expect(sunsetState('03:00', new Date())).toBeNull();
  });
});

describe('the parcel card', () => {
  it('takes distinctive numbers, and plain digits only when the text speaks of a parcel', () => {
    expect(findParcel('1z999aa10123456784')?.carriers.map((c) => c.name)).toEqual(['UPS']);
    expect(findParcel('RR123456789TR')?.carriers[0]!.name).toBe('PTT Kargo');
    const aras = findParcel('Aras Kargo takip no: 1234567890123')!;
    expect([aras.number, aras.carriers.map((c) => c.name)]).toEqual(['1234567890123', ['Aras Kargo']]);
    expect(findParcel('Gönderiniz yola çıktı, kod 123456789012')!.carriers.length).toBeGreaterThan(1);
    // Phone, identity and account numbers on their own are left alone.
    for (const text of ['905321234567', '12345678901', 'TR330006100519786457841326', 'telefonum +905321234567', '']) {
      expect(findParcel(text)).toBeNull();
    }
  });

  it('reads the clipboard only when switched on, and opens the carrier page', async () => {
    unlocked([tab('a')]);
    vi.mocked(bridge).clipboardRead.mockResolvedValue('RR123456789TR');
    const off = render(<ParcelCard tabId="a" />);
    expect(bridge.clipboardRead).not.toHaveBeenCalled();
    off.unmount();

    const vault = makeVault();
    useUI.setState({ vault: { ...vault, data: { ...vault.data, settings: { ...vault.data.settings, parcel_card: true } } } });
    const navigate = vi.fn(async () => {});
    useUI.setState({ navigate });
    render(<ParcelCard tabId="a" />);
    fireEvent.click(await screen.findByRole('button', { name: 'PTT Kargo sayfasını aç' }));
    expect(navigate).toHaveBeenCalledWith('a', 'https://www.ptt.gov.tr/');
    fireEvent.click(screen.getByRole('button', { name: 'Gizle' }));
    expect(screen.queryByRole('region', { name: 'Kargo takibi' })).toBeNull();
  });
});

describe('mini mode', () => {
  it('shrinks the window, controls what is playing and comes back', async () => {
    unlocked([tab('a'), tab('m', { playing: true })]);
    vi.mocked(bridge).paneTool.mockImplementation((async (_id: string, name: string) => (name === 'media' ? [{ i: 0, paused: false }] : true)) as never);
    act(() => ui().setMini(true));
    expect(bridge.miniMode).toHaveBeenLastCalledWith(true, true);
    render(<MiniBar />);
    expect(screen.getByRole('toolbar', { name: 'Mini mod' })).toHaveTextContent('m');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Duraklat' })));
    expect(bridge.paneTool).toHaveBeenCalledWith('m', 'control', [0, 'pause']);
    expect(screen.getByRole('button', { name: 'Oynat' })).toBeInTheDocument();
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Her zaman üstte: açık' })));
    expect(bridge.miniMode).toHaveBeenLastCalledWith(true, false);
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Tam pencereye dön' })));
    expect([ui().mini, vi.mocked(bridge).miniMode.mock.lastCall![0]]).toEqual([false, false]);
  });

  it('gives the full window back when something needs it', async () => {
    unlocked([tab('a')]);
    act(() => ui().setMini(true));
    await act(() => ui().lock());
    expect(ui().mini).toBe(false);
    expect(bridge.miniMode).toHaveBeenLastCalledWith(false, true);
  });
});

describe('account containers', () => {
  it('open apart, follow links and survive a reopen, and the shell is told', () => {
    unlocked([tab('a')]);
    act(() => void ui().newTab({ url: 'https://mail.example/', container: 'work' }));
    const work = ui().tabs[1]!;
    expect([work.container, work.isPrivate]).toEqual(['work', false]);
    act(() => ui().applyPaneEvent({ kind: 'open_tab', id: work.id, url: 'https://mail.example/2' }));
    expect(ui().tabs[2]!.container).toBe('work');
    panes.setTabs(ui().tabs);
    expect(buildSpecs().map((p) => p.container)).toEqual([undefined, 'work', 'work']);
    expect(wholeSession(ui()).map((t) => t.container)).toEqual([undefined, 'work', 'work']);
    act(() => ui().closeTab(work.id));
    act(() => ui().reopenTab());
    expect(ui().tabs.find((t) => t.url === 'https://mail.example/')?.container).toBe('work');
  });

  it('leave nothing behind for a temporary tab', () => {
    unlocked([tab('a')]);
    act(() => void ui().newTab({ url: 'https://once.example/', container: 'temp' }));
    const temp = ui().tabs[1]!;
    expect(temp.isPrivate).toBe(true);
    expect(wholeSession(ui()).map((t) => t.url)).toEqual(['https://a.example/']);
    act(() => ui().closeTab(temp.id));
    act(() => ui().reopenTab());
    expect(urls()).toEqual(['https://a.example/']);
    expect(paletteItems().map((i) => i.title)).toContain('Geçici sekme aç');
  });
});

describe('first run and the shield card', () => {
  it('each privacy level is recognised again and never turns the shield off', () => {
    const base = makeVault().data.settings;
    for (const level of LEVELS) {
      const set = withLevel(base, level.id);
      expect([levelOf(set), set.shield_enabled, set.fingerprint_guard]).toEqual([level.id, true, true]);
    }
    expect(withLevel(base, 'ghost').save_history).toBe(false);
    expect(levelOf({ ...withLevel(base, 'strict'), preconnect: true })).toBeNull();
  });

  it('the wizard saves the chosen theme and level', async () => {
    const createVault = vi.fn(async () => true);
    useUI.setState({ createVault, phase: 'onboarding' });
    render(<OnboardingWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Başla' }));
    fireEvent.click(screen.getByRole('radio', { name: /^Hayalet/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Devam' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Koyu' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Okyanus' }));
    expect(document.documentElement.dataset.theme).toBe('ocean');
    fireEvent.click(screen.getByRole('switch', { name: 'Son sekmeleri geri aç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Devam' }));
    const pw = 'Zq7!mTr-4Vx#Lw9pRb2';
    fireEvent.change(screen.getByLabelText('Ana parola'), { target: { value: pw } });
    fireEvent.change(screen.getByLabelText('Parolayı doğrulayın'), { target: { value: pw } });
    fireEvent.click(screen.getByLabelText(/kurtarılamayacağını anlıyorum/));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Kasayı oluştur' })));
    expect(createVault).toHaveBeenCalledWith(pw, expect.objectContaining({ save_history: false, search_cockpit: false, restore_session: true }), expect.objectContaining({ preset: 'ocean', mode: 'obsidian' }), false);
  });

  it('names the companies it stopped', () => {
    expect([companyOf('www.google-analytics.com'), companyOf('connect.facebook.net'), companyOf('example.com')]).toEqual(['Google', 'Meta (Facebook)', null]);
    unlocked([tab('a')]);
    useUI.setState({
      events: [{ seq: 1, ts_ms: 1, kind: 'tracker', target: 'https://www.google-analytics.com/collect', source: 'https://a.example/', rule: 'r' }],
    });
    render(<ShieldPopover />);
    expect(screen.getByRole('status', { name: 'Gizlilik Kalkanı Durumu' })).toHaveTextContent('Korunuyorsunuz. Sizi izlemeye çalışanlar: Google.');
  });
});
