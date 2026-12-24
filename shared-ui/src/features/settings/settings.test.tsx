import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { bridge } from '../../lib/bridge';
import { panes } from '../../lib/panes';
import { makeTab, resetUIForTests, sessionOf, useUI } from '../../store';
import { makeVault, resetBridgeMock, STATS } from '../../test/bridgeMock';
import { tx } from '../../lib/lang';
import { SECTIONS } from './sections';
import SettingsPage from './SettingsPage';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const section = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const settingsTabs = () => ui().tabs.filter((t) => t.view === 'settings');

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs: [makeTab({ id: 'a', url: 'https://a.example/' })], activeTabId: 'a', stats: STATS });
});

describe('kuzgun://settings', () => {
  it('is one tab: asking again goes back to it', () => {
    act(() => ui().openSettings());
    expect(settingsTabs()).toHaveLength(1);
    const id = ui().activeTabId;
    expect(settingsTabs()[0]!.id).toBe(id);
    act(() => ui().selectTab('a'));
    act(() => ui().openSettings());
    expect(settingsTabs()).toHaveLength(1);
    expect(ui().activeTabId).toBe(id);
  });

  it('takes over a blank tab, and is not saved with the session', () => {
    act(() => void ui().newTab());
    const blank = ui().activeTabId;
    act(() => ui().openSettings());
    expect(ui().activeTabId).toBe(blank);
    expect(ui().tabs).toHaveLength(2);
    expect(sessionOf(ui().tabs).map((t) => t.url)).toEqual(['https://a.example/']);
  });

  it('returns to the page it was opened from when closed', () => {
    useUI.setState({ tabs: [makeTab({ id: 'a', url: 'https://a.example/' }), makeTab({ id: 'b', url: 'https://b.example/' })], activeTabId: 'a' });
    act(() => ui().openSettings());
    act(() => ui().closeTab(ui().activeTabId!));
    expect(ui().activeTabId).toBe('a');
  });

  it('opens by its address and is left by typing another', async () => {
    await act(() => ui().navigate('a', 'kuzgun://settings'));
    expect(settingsTabs()).toHaveLength(1);
    const id = settingsTabs()[0]!.id;
    b.shieldCheck.mockResolvedValue({ action: 'allow' } as never);
    await act(() => ui().navigate(id, 'ornek.com'));
    expect(settingsTabs()).toHaveLength(0);
    expect(ui().tabs.find((t) => t.id === id)!.url).toBe('https://ornek.com/');
  });

  it('shows in the window without a native page, with its address in the bar', async () => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '1.0.1', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    b.snoozeWakeDue.mockResolvedValue({ tabs: [], view: makeVault() });
    useUI.setState({ phase: 'booting' });
    render(<App />);
    await screen.findByTestId('browser');
    act(() => ui().openSettings());
    expect(await screen.findByRole('region', { name: 'Ayarlar' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Adres çubuğu' })).toHaveValue('kuzgun://settings');
    expect(screen.queryByTestId('native-pane')).toBeNull();
  });

  it('narrows to what the search box says, across sections', async () => {
    render(<SettingsPage />);
    const user = userEvent.setup();
    await user.type(screen.getByRole('searchbox', { name: 'Ayarlarda ara' }), 'Çerez');
    const page = screen.getByRole('region', { name: 'Ayarlar' });
    expect(within(page).getAllByRole('switch').map((s) => s.getAttribute('aria-labelledby') && document.getElementById(s.getAttribute('aria-labelledby')!)!.textContent)).toEqual([
      'Üçüncü taraf çerezleri engelle',
      'Çerez kutularını reddet',
    ]);
    await user.clear(screen.getByRole('searchbox'));
    await user.type(screen.getByRole('searchbox'), 'hiçbiryerdeyok');
    expect(within(page).getByText('Aramanızla eşleşen ayar yok.')).toBeInTheDocument();
    // A section in the side list leaves the search.
    await user.click(within(page).getByRole('button', { name: 'Performans' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(within(page).getByRole('switch', { name: 'Sekme uyutma' })).toBeInTheDocument();
  });

  it('has a switch for the bookmarks bar', async () => {
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    render(<SettingsPage />);
    const user = userEvent.setup();
    await section('Sekmeler ve düzen');
    const sw = screen.getByRole('switch', { name: 'Yer imleri çubuğu' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await user.click(sw);
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ bookmarks_bar: true })));
  });

  it('has a switch for the one-line toolbar', async () => {
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    render(<SettingsPage />);
    const user = userEvent.setup();
    await section('Sekmeler ve düzen');
    const sw = screen.getByRole('switch', { name: 'Tek satırlı araç çubuğu' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await user.click(sw);
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ compact_bar: true })));
  });

  it('saves a choice from a list with its own type', async () => {
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    render(<SettingsPage />);
    const user = userEvent.setup();
    await section('Performans');
    await user.selectOptions(screen.getByRole('combobox', { name: /Uyutma süresi/ }), '60');
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ sleep_after_minutes: 60 })));
    await section('Görünüm');
    await user.selectOptions(screen.getByRole('combobox', { name: /Dijital gün batımı/ }), '20:00');
    expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ sunset_at: '20:00' }));
  });

  it('shows one section at a time, and every row of all of them can be reached', async () => {
    render(<SettingsPage />);
    for (const s of SECTIONS) {
      await section(tx(s.title));
      expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([s.title]);
      const switches = s.groups.flatMap((g) => g.rows).filter((r) => r.kind === 'switch').map((r) => r.label);
      for (const label of switches) expect(screen.getByRole('switch', { name: label })).toBeInTheDocument();
    }
    const keys = SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.rows.map((r) => (r.kind === 'custom' ? r.id : r.key))));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('changes the look in place, and keeps only the newest of many quick changes waiting', async () => {
    const answers: (() => void)[] = [];
    b.updateTheme.mockImplementation((theme) => new Promise((done) => answers.push(() => done(makeVault({ theme })))));
    render(<SettingsPage />);
    const size = screen.getByRole('slider', { name: /Yazı boyutu/ });
    for (const value of ['105', '110', '120']) fireEvent.change(size, { target: { value } });
    expect(ui().vault!.data.theme.text_size).toBe(120);
    expect(b.updateTheme).toHaveBeenCalledTimes(1);
    await act(async () => answers[0]!());
    expect(ui().vault!.data.theme.text_size).toBe(120);
    await waitFor(() => expect(b.updateTheme).toHaveBeenCalledTimes(2));
    expect(b.updateTheme).toHaveBeenLastCalledWith(expect.objectContaining({ text_size: 120 }));
    await act(async () => answers[1]!());
    expect(ui().vault!.data.theme.text_size).toBe(120);
  });

  it('goes back to the look that is kept when a change cannot be saved', async () => {
    b.updateTheme.mockRejectedValue({ code: 'io', message: 'disk dolu' });
    render(<SettingsPage />);
    const before = ui().vault!.data.theme.density;
    await userEvent.click(within(screen.getByRole('group', { name: 'Yoğunluk' })).getByRole('radio', { name: 'Ferah' }));
    await waitFor(() => expect(ui().vault!.data.theme.density).toBe(before));
    expect(document.documentElement.dataset.density).toBe(before);
  });

  it('says exactly which copy this is, and leaves the default browser to Windows', async () => {
    b.defaultAppsOpen.mockResolvedValue(undefined);
    const copy = { name: 'KUZGUN', version: '3.0.0-alpha.1', portable: false, data_dir: 'C:/veri', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' };
    act(() => useUI.setState({ info: copy as never }));
    render(<SettingsPage />);
    await section('Hakkında');
    const about = screen.getByTestId('about');
    expect(within(about).getByText('3.0.0-alpha.1').closest('details')).toBeInTheDocument();
    expect(within(about).getByRole('heading', { name: 'KUZGUN Lykia' })).toBeInTheDocument();
    expect(about).toHaveTextContent('Ön sürüm');
    expect(about).toHaveTextContent('Bu bilgisayara kurulu');
    await section('Uygulama');
    await userEvent.click(screen.getByRole('button', { name: 'Windows ayarını aç' }));
    expect(b.defaultAppsOpen).toHaveBeenCalledTimes(1);
    act(() => useUI.setState({ info: { ...copy, version: '3.0.0', portable: true } as never }));
    expect(screen.queryByRole('button', { name: 'Windows ayarını aç' })).toBeNull();
    await section('Hakkında');
    expect(screen.getByTestId('about')).not.toHaveTextContent('Ön sürüm');
    expect(screen.getByTestId('about')).toHaveTextContent('Kararlı');
    expect(screen.getByTestId('about')).toHaveTextContent('Taşınabilir');
  });

  it('a ready layout sets its switches, and any other mix is called your own', async () => {
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    b.updateTheme.mockImplementation(async (theme) => ({ ...ui().vault!, data: { ...ui().vault!.data, theme } }));
    render(<SettingsPage />);
    await section('Sekmeler ve düzen');
    await userEvent.click(screen.getByRole('radio', { name: 'Verimlilik' }));
    await waitFor(() => expect(ui().vault!.data.theme.density).toBe('compact'));
    expect(ui().vault!.data.settings).toMatchObject({ vertical_tabs: true, group_tabs: true, bookmarks_bar: true, compact_bar: false });
    expect(screen.getByRole('radio', { name: 'Verimlilik' })).toBeChecked();
    await userEvent.click(screen.getByRole('switch', { name: 'Aynı siteyi grupla' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Verimlilik' })).not.toBeChecked());
    expect(screen.getByText('Özel düzen: aşağıdaki seçimler size ait.')).toBeInTheDocument();
  });
});
