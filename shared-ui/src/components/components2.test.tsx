import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { bridge } from '../lib/bridge';
import { panes } from '../lib/panes';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS, NO_UPDATE } from '../test/bridgeMock';
import type { Tab } from '../lib/types';
import { isGhostHotkey } from '../lib/shortcuts';
import { SplitViewManager } from './SplitViewManager';
import { SummaryPanel } from './SummaryPanel';
import { ThemeStudioModal } from './ThemeStudioModal';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const sleep = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const tab = (id: string, url = '', isPrivate = false): Tab => makeTab({ id, url, isPrivate, title: url || 'Yeni Sekme' });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  document.documentElement.removeAttribute('style');
});

// ───────────────────────────── onboarding ─────────────────────────────

describe('SplitViewManager', () => {
  beforeEach(() => {
    useUI.setState({
      vault: makeVault(),
      tabs: [tab('a', 'https://a.example/'), tab('b', 'https://b.example/', true)],
      activeTabId: 'a',
    });
  });

  it('single pane: a native-page placeholder, never an iframe', () => {
    const { container } = render(<SplitViewManager />);
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.getByTestId('native-pane')).toHaveAttribute('data-pane-id', 'a');
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('an empty tab shows the start page instead of a page placeholder', () => {
    useUI.setState({ tabs: [tab('a')], activeTabId: 'a', stats: STATS });
    render(<SplitViewManager />);
    expect(screen.queryByTestId('native-pane')).toBeNull();
    expect(screen.getByTestId('start-page')).toBeInTheDocument();
  });

  it('searching from the new-tab page goes to KUZGUN Search in that tab', async () => {
    const user = userEvent.setup();
    useUI.setState({ tabs: [tab('a')], activeTabId: 'a', stats: STATS, vault: makeVault() });
    render(<SplitViewManager />);
    await user.type(screen.getByRole('combobox', { name: 'KUZGUN Arama' }), 'kara kuzgun{Enter}');
    await waitFor(() => expect(useUI.getState().tabs[0]?.url).toBe('https://www.google.com/search?udm=14&q=kara%20kuzgun'));
  });

  it('reports its box to the shell and withdraws it when the placeholder goes away', () => {
    const spy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ left: 0, top: 96.4, width: 1280, height: 600, right: 1280, bottom: 696.4, x: 0, y: 96.4, toJSON: () => ({}) });
    const { unmount } = render(<SplitViewManager />);
    expect(panes.rectOf('a')).toEqual({ x: 0, y: 96, w: 1280, h: 600 });
    unmount();
    expect(panes.rectOf('a')).toBeUndefined();
    spy.mockRestore();
  });

  it('a zero-sized placeholder is "not on screen"', () => {
    render(<SplitViewManager />); // jsdom lays everything out as 0×0
    expect(panes.rectOf('a')).toBeUndefined();
  });

  it('two panes with a keyboard-operable divider', async () => {
    const user = userEvent.setup();
    useUI.getState().toggleSplit();
    const { container } = render(<SplitViewManager />);
    expect(container.querySelectorAll('iframe')).toHaveLength(0);
    expect(screen.getAllByTestId('native-pane')).toHaveLength(2);

    const sep = screen.getByRole('separator', { name: 'Bölme genişliği' });
    expect(sep).toHaveAttribute('aria-orientation', 'vertical');
    expect(sep).toHaveAttribute('aria-valuenow', '50');
    sep.focus();
    await user.keyboard('{ArrowRight}');
    expect(useUI.getState().split.ratio).toBeCloseTo(0.52);
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(useUI.getState().split.ratio).toBeCloseTo(0.48);
    await user.keyboard('{Home}');
    expect(useUI.getState().split.ratio).toBe(0.3);
    await user.keyboard('{End}');
    expect(useUI.getState().split.ratio).toBe(0.7);
    await user.keyboard('{Enter}');
    expect(useUI.getState().split.ratio).toBe(0.5);
  });

  it('the second pane can be closed', async () => {
    const user = userEvent.setup();
    useUI.getState().toggleSplit();
    render(<SplitViewManager />);
    await user.click(screen.getByRole('button', { name: 'Bölmeyi kapat' }));
    expect(useUI.getState().split.enabled).toBe(false);
  });

  it('marks private tabs in their pane header', () => {
    useUI.getState().toggleSplit();
    render(<SplitViewManager />);
    const second = screen.getByRole('region', { name: 'İkinci bölme' });
    expect(second.querySelector('.bg-private')).not.toBeNull();
  });
});

// ───────────────────────────── theme studio ─────────────────────────────

describe('ThemeStudioModal', () => {
  beforeEach(() => {
    useUI.setState({ vault: makeVault(), phase: 'unlocked', themeOpen: true });
  });

  it('is a labelled modal dialog with Save disabled until something changes', async () => {
    render(<ThemeStudioModal />);
    const dialog = await screen.findByRole('dialog', { name: 'Tema Stüdyosu' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  });

  it('previews live, validates hex input, and saves through the bridge', async () => {
    const saved = makeVault({ theme: { ...makeVault().data.theme, accent: '#FFB400', accent_auto: false } });
    b.updateTheme.mockResolvedValue(saved);
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    const hex = await screen.findByLabelText('Vurgu onaltılık değer');

    await user.clear(hex);
    await user.type(hex, '#12');
    expect(screen.getByText('Geçersiz')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();

    await user.clear(hex);
    await user.type(hex, '#ffb400');
    expect(document.documentElement.style.getPropertyValue('--kz-accent')).toBe('#FFB400');
    const save = screen.getByRole('button', { name: 'Kaydet' });
    expect(save).toBeEnabled();
    await user.click(save);

    await waitFor(() => expect(b.updateTheme).toHaveBeenCalledWith({ ...makeVault().data.theme, accent: '#FFB400', accent_auto: false }));
    await waitFor(() => expect(useUI.getState().themeOpen).toBe(false));
    expect(useUI.getState().vault?.data.theme.accent).toBe('#FFB400');
  });

  it('offers light, dark and follow system, previews the pick and saves it', async () => {
    const user = userEvent.setup();
    b.updateTheme.mockImplementation(async (theme) => makeVault({ theme }));
    render(<ThemeStudioModal />);
    const modes = within(await screen.findByRole('group', { name: 'Açık ya da koyu' }));
    expect(modes.getByRole('radio', { name: 'Koyu tema' })).toBeChecked();
    await user.click(modes.getByRole('radio', { name: 'Açık tema' }));
    expect(modes.getByRole('radio', { name: 'Açık tema' })).toBeChecked();
    expect(document.documentElement.dataset.mode).toBe('light');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(b.updateTheme).toHaveBeenCalledWith(expect.objectContaining({ mode: 'light' })));
    expect(useUI.getState().vault?.data.theme.mode).toBe('light');
  });

  it('puts the dark look back when the light preview is discarded', async () => {
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    await user.click(await screen.findByRole('radio', { name: 'Açık tema' }));
    expect(document.documentElement.dataset.mode).toBe('light');
    await user.keyboard('{Escape}');
    expect(document.documentElement.dataset.mode).toBe('dark');
    expect(b.updateTheme).not.toHaveBeenCalled();
  });

  it('offers the looks of the side that can be seen, both when it follows the system', async () => {
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    const shown = () => ['Açık tema', 'Koyu tema'].filter((n) => screen.queryByRole('group', { name: new RegExp(n) }));
    await screen.findByRole('dialog');
    expect(shown()).toEqual(['Koyu tema']);
    await user.click(screen.getByRole('radio', { name: 'Açık tema' }));
    expect(shown()).toEqual(['Açık tema']);
    await user.click(screen.getByRole('radio', { name: 'Sistemi izle' }));
    expect(shown()).toEqual(['Açık tema', 'Koyu tema']);
  });

  it('has a blur slider that previews at once and saves with the theme', async () => {
    b.updateTheme.mockImplementation(async (theme) => makeVault({ theme }));
    render(<ThemeStudioModal />);
    const blur = await screen.findByRole('slider', { name: /Panel bulanıklığı/ });
    expect(blur).toHaveValue('24');
    expect(blur).toHaveAttribute('min', '0');
    expect(blur).toHaveAttribute('max', '48');
    fireEvent.change(blur, { target: { value: '40' } });
    expect(document.documentElement.style.getPropertyValue('--kz-glass-blur')).toBe('40px');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(b.updateTheme).toHaveBeenCalledWith(expect.objectContaining({ glass_blur: 40 })));
  });

  it('chooses where the toolbar takes its tone from, or none', async () => {
    const user = userEvent.setup();
    b.updateTheme.mockImplementation(async (theme) => makeVault({ theme }));
    render(<ThemeStudioModal />);
    const tone = within(await screen.findByRole('group', { name: 'Araç çubuğu tonu' }));
    expect(tone.getByRole('radio', { name: 'Site' })).toBeChecked();
    await user.click(tone.getByRole('radio', { name: 'Kapalı' }));
    expect(tone.getByRole('radio', { name: 'Kapalı' })).toBeChecked();
    await user.click(tone.getByRole('radio', { name: 'Duvar kâğıdı' }));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(b.updateTheme).toHaveBeenCalledWith(expect.objectContaining({ site_tint: true, tone: 'wallpaper' })));
    b.updateTheme.mockClear();
  });

  it('flags low contrast against the obsidian background', async () => {
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    const hex = await screen.findByLabelText('Vurgu onaltılık değer');
    await user.clear(hex);
    await user.type(hex, '#111111');
    expect(screen.getAllByText(/Zor okunur/).length).toBeGreaterThan(0);
  });

  it('Escape discards the preview and restores the saved theme', async () => {
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    await user.click(await screen.findByRole('radio', { name: 'Mor' }));
    expect(document.documentElement.style.getPropertyValue('--kz-accent')).toBe('#A78BFA'); // live preview
    await user.keyboard('{Escape}');
    expect(useUI.getState().themeOpen).toBe(false);
    expect(document.documentElement.style.getPropertyValue('--kz-accent')).toBe('#10B981');
    expect(b.updateTheme).not.toHaveBeenCalled();
  });

  it('takes back one step at a time, a drag being one step', async () => {
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    const undo = await screen.findByRole('button', { name: 'Geri al' });
    expect(undo).toBeDisabled();
    // An atmosphere bears the same name; the themes come first.
    await user.click(screen.getAllByRole('radio', { name: 'Okyanus' })[0]!);
    for (const value of ['30', '34', '40']) fireEvent.change(screen.getByRole('slider', { name: /Panel bulanıklığı/ }), { target: { value } });
    await user.click(undo);
    expect(screen.getByRole('slider', { name: /Panel bulanıklığı/ })).toHaveValue('24');
    expect(document.documentElement.dataset.theme).toBe('ocean');
    await user.click(undo);
    expect(document.documentElement.dataset.theme).toBe('onyx');
    expect(undo).toBeDisabled();
  });

  it('traps Tab inside the dialog', async () => {
    const user = userEvent.setup();
    render(<ThemeStudioModal />);
    const dialog = await screen.findByRole('dialog');
    const cancel = screen.getByRole('button', { name: 'Vazgeç' });
    cancel.focus();
    await user.tab(); // Kaydet is disabled → wraps to the first control
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

// ───────────────────────────── summary panel ─────────────────────────────

describe('SummaryPanel', () => {
  it('renders nothing when idle', () => {
    render(<SummaryPanel />);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('shows progress, then the sentences and the word count', async () => {
    useUI.setState({ summary: { status: 'loading', url: 'https://example.com/a', result: null, error: null } });
    render(<SummaryPanel />);
    expect(await screen.findByText(/okunuyor ve özetleniyor/)).toBeInTheDocument();
    act(() =>
      useUI.setState({
        summary: { status: 'done', url: 'https://example.com/a', error: null, result: { title: 'Başlık', sentences: ['Birinci cümle burada.', 'İkinci cümle burada.'], word_count: 321 } },
      }),
    );
    expect(await screen.findByText('Birinci cümle burada.')).toBeInTheDocument();
    expect(screen.getByText('321 kelime')).toBeInTheDocument();
    expect(screen.getByText('Cihaz içi özet')).toBeInTheDocument();
    expect(screen.getByText('Başlık')).toBeInTheDocument();
  });

  it('reports errors as alerts and an empty result honestly; closes on request', async () => {
    const user = userEvent.setup();
    useUI.setState({ summary: { status: 'error', url: '', result: null, error: 'bağlantı kurulamadı' } });
    render(<SummaryPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('bağlantı kurulamadı');
    act(() => useUI.setState({ summary: { status: 'done', url: 'https://e.com/', error: null, result: { title: null, sentences: [], word_count: 3 } } }));
    expect(await screen.findByText(/yeterli metin veya altyazı bulunamadı/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Paneli kapat' }));
    expect(useUI.getState().summary.status).toBe('idle');
  });
});

// ───────────────────────────── ghost mode (whole app) ─────────────────────────────

describe('Ghost Mode hotkey', () => {
  it('matches Ctrl/⌘+Shift+X and nothing else', () => {
    const k = (o: Partial<KeyboardEvent>) => ({ key: 'x', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });
    expect(isGhostHotkey(k({ ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isGhostHotkey(k({ ctrlKey: true, shiftKey: true, key: 'X' }))).toBe(true);
    expect(isGhostHotkey(k({ metaKey: true, shiftKey: true }))).toBe(true);
    expect(isGhostHotkey(k({ ctrlKey: true }))).toBe(false);
    expect(isGhostHotkey(k({ shiftKey: true }))).toBe(false);
    expect(isGhostHotkey(k({ ctrlKey: true, shiftKey: true, altKey: true }))).toBe(false);
    expect(isGhostHotkey(k({ ctrlKey: true, shiftKey: true, key: 'z' }))).toBe(false);
  });

  async function bootApp() {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    render(<App />);
    await screen.findByTestId('browser');
  }

  it('morphs the whole browser into the news decoy and back', async () => {
    await bootApp();
    act(() => void useUI.getState().newTab({ isPrivate: true, url: 'https://secret.example/' }));
    expect(screen.getAllByRole('tab')).toHaveLength(2);

    fireEvent.keyDown(window, { key: 'X', ctrlKey: true, shiftKey: true });
    const decoy = await screen.findByTestId('ghost-decoy', {}, { timeout: 1500 });
    expect(within(decoy).getByText('Günün Haberleri')).toBeInTheDocument();
    expect(screen.queryByTestId('browser')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(useUI.getState().tabs.every((t) => !t.isPrivate)).toBe(true);
    expect(b.ghostBurn).toHaveBeenCalledWith(false);

    fireEvent.keyDown(window, { key: 'X', ctrlKey: true, shiftKey: true });
    await screen.findByTestId('browser', {}, { timeout: 1500 });
    expect(screen.queryByTestId('ghost-decoy')).toBeNull();
  });

  it('uses the weather decoy when the vault says so', async () => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    const v = makeVault();
    v.data.settings.ghost_decoy = 'weather';
    b.vaultSnapshot.mockResolvedValue(v);
    render(<App />);
    await screen.findByTestId('browser');
    fireEvent.keyDown(window, { key: 'x', metaKey: true, shiftKey: true });
    const decoy = await screen.findByTestId('ghost-decoy', {}, { timeout: 1500 });
    expect(within(decoy).getByText('Hava Durumu')).toBeInTheDocument();
  });

  it('does nothing before the vault is unlocked (no decoy over the unlock screen)', async () => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: false, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(null);
    render(<App />);
    await screen.findByLabelText('Ana parola');
    fireEvent.keyDown(window, { key: 'X', ctrlKey: true, shiftKey: true });
    await sleep(300);
    expect(screen.queryByTestId('ghost-decoy')).toBeNull();
    expect(screen.getByLabelText('Ana parola')).toBeInTheDocument();
  });
});

describe('App phases', () => {
  it('first run shows onboarding', async () => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: true, data_dir: 'D:/KuzgunData', target: 'windows-x86_64', vault_exists: false, unlocked: false, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(null);
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Başla' })).toBeInTheDocument();
  });

  it('a portable copy offers the download page, never the installer', async () => {
    const user = userEvent.setup();
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: true, data_dir: 'D:/KuzgunData', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    render(<App />);
    await screen.findByLabelText('Durum özeti');
    act(() => useUI.setState({ updater: { ...NO_UPDATE, stage: 'found', version: '0.2.0' } }));
    await user.click(within(screen.getByTestId('update-card')).getByRole('button', { name: 'İndirme sayfasını aç' }));
    expect(b.updateInstall).not.toHaveBeenCalled();
    expect(useUI.getState().tabs.map((t) => t.url)).toContain('https://github.com/itsemreyldz/kuzgun/releases/latest');
  });

  it('the status bar shows live telemetry', async () => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: true, data_dir: 'D:/KuzgunData', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    b.shieldStats.mockResolvedValue({ ...STATS, blocked_total: 17 });
    render(<App />);
    const telemetry = await screen.findByLabelText('Durum özeti');
    await waitFor(() => expect(telemetry).toHaveTextContent('17 istek engellendi'));
    expect(telemetry).toHaveTextContent('Kasa şifreli');
  });

  it('locking returns to the unlock screen', async () => {
    const user = userEvent.setup();
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Kasayı kilitle' }));
    expect(await screen.findByRole('button', { name: 'Kasayı aç' })).toBeInTheDocument();
    expect(b.vaultLock).toHaveBeenCalled();
  });
});
