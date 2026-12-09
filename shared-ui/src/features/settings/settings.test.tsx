import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { bridge } from '../../lib/bridge';
import { panes } from '../../lib/panes';
import { makeTab, resetUIForTests, sessionOf, useUI } from '../../store';
import { makeVault, resetBridgeMock, STATS } from '../../test/bridgeMock';
import SettingsPage from './SettingsPage';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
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
    await user.type(screen.getByRole('searchbox', { name: 'Ayarlarda ara' }), 'ÇEREZ');
    const page = screen.getByRole('region', { name: 'Ayarlar' });
    expect(within(page).getAllByRole('switch').map((s) => s.getAttribute('aria-labelledby') && document.getElementById(s.getAttribute('aria-labelledby')!)!.textContent)).toEqual([
      'Üçüncü taraf çerezleri engelle',
      'Çerez kutularını reddet',
    ]);
    await user.clear(screen.getByRole('searchbox'));
    await user.type(screen.getByRole('searchbox'), 'hiçbiryerdeyok');
    expect(within(page).getByText('Aramanızla eşleşen ayar yok.')).toBeInTheDocument();
    // A section in the side list brings everything back.
    await user.click(within(page).getByRole('button', { name: 'Performans' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(within(page).getByRole('switch', { name: 'Sekme uyutma' })).toBeInTheDocument();
  });

  it('has a switch for the bookmarks bar', async () => {
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    render(<SettingsPage />);
    const user = userEvent.setup();
    const sw = screen.getByRole('switch', { name: 'Yer imleri çubuğu' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await user.click(sw);
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ bookmarks_bar: true })));
  });

  it('has a switch for the one-line toolbar', async () => {
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    render(<SettingsPage />);
    const user = userEvent.setup();
    const sw = screen.getByRole('switch', { name: 'Tek satırlı araç çubuğu' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await user.click(sw);
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ compact_bar: true })));
  });

  it('saves a choice from a list with its own type', async () => {
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    render(<SettingsPage />);
    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole('combobox', { name: /Uyutma süresi/ }), '60');
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ sleep_after_minutes: 60 })));
    await user.selectOptions(screen.getByRole('combobox', { name: /Dijital gün batımı/ }), '20:00');
    expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ sunset_at: '20:00' }));
  });
});
