import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StartPage } from '../../components/StartPage';
import { bridge } from '../../lib/bridge';
import { DEFAULT_THEME } from '../../lib/theme';
import { resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { DEFAULTS } from './defaults';
import { OnboardingWizard } from './OnboardingWizard';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);
const b = vi.mocked(bridge);

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
});

const info = (version: string) => ({ name: 'KUZGUN', version, portable: false, data_dir: '', target: '', vault_exists: false, unlocked: false, lang: 'tr' });

describe('the first run', () => {
  it('says when this is a preview, without a version number', () => {
    useUI.setState({ info: info('3.0.0-alpha.1') });
    const view = render(<OnboardingWizard />);
    expect(screen.getByText('Ön sürüm')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('3.0.0');
    expect(document.body).not.toHaveTextContent(/Görünmez|Zero Trace/);
    view.unmount();
    useUI.setState({ info: info('3.0.0') });
    render(<OnboardingWizard />);
    expect(screen.queryByText('Ön sürüm')).toBeNull();
  });

  it('shows the look being chosen in a small browser', async () => {
    const start = makeVault();
    useUI.setState({ phase: 'unlocked', welcome: true, vault: { ...start, data: { ...start.data, settings: DEFAULTS, theme: DEFAULT_THEME } } });
    b.updateSettings.mockImplementation(async (settings) => { const v = useUI.getState().vault!; return { ...v, data: { ...v.data, settings } }; });
    b.updateTheme.mockImplementation(async (theme) => { const v = useUI.getState().vault!; return { ...v, data: { ...v.data, theme } }; });
    render(<OnboardingWizard />);
    expect(screen.queryByTestId('small-browser')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Görünüm/ }));
    const small = screen.getByTestId('small-browser');
    // The plain single row is what a new profile starts with, on our own coast.
    expect(small.dataset.layout).toBe('one');
    expect(within(small).getByTestId('backdrop')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Üstte yatay' }));
    expect(small.dataset.layout).toBe('top');
    await userEvent.click(screen.getByRole('radio', { name: 'Solda dikey' }));
    expect(small.dataset.layout).toBe('side');
    await userEvent.click(screen.getByRole('radio', { name: 'Yok' }));
    expect(within(small).queryByTestId('backdrop')).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Lykia kıyısı' }));
    expect(within(small).getByTestId('backdrop')).toBeInTheDocument();
  });

  it('goes on with a vault that was made although the choices were not saved', async () => {
    b.vaultCreate.mockResolvedValue(makeVault());
    b.updateSettings.mockRejectedValue({ code: 'io', message: 'x' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    expect(await useUI.getState().createVault('p', makeVault().data.settings, DEFAULT_THEME, false)).toBe(true);
    expect(useUI.getState()).toMatchObject({ phase: 'unlocked', welcome: true });
    expect(useUI.getState().welcomeNote).toMatch(/seçimleriniz kaydedilemedi/);
  });
});

describe('what is new', () => {
  const open = (whats_new: boolean) => {
    const vault = makeVault();
    useUI.setState({ phase: 'unlocked', vault: { ...vault, data: { ...vault.data, whats_new } }, tabs: [], activeTabId: null });
    render(<StartPage tabId="x" />);
  };

  it('is not shown to someone who never knew the old one', () => {
    open(false);
    expect(screen.queryByTestId('whats-new')).toBeNull();
  });

  it('changes nothing by itself, and can be closed for good', async () => {
    open(true);
    b.whatsNewClose.mockResolvedValue(makeVault());
    await userEvent.click(within(screen.getByTestId('whats-new')).getByRole('button', { name: 'Kapat' }));
    expect(b.whatsNewClose).toHaveBeenCalled();
    expect(b.updateTheme).not.toHaveBeenCalled();
    expect(screen.queryByTestId('whats-new')).toBeNull();
  });

  it('puts the new look on when asked, with a way back', async () => {
    open(true);
    const before = useUI.getState().vault!.data.theme;
    b.updateTheme.mockImplementation(async (theme) => { const v = makeVault(); return { ...v, data: { ...v.data, theme } }; });
    b.whatsNewClose.mockImplementation(async () => { const v = useUI.getState().vault!; return { ...v, data: { ...v.data, whats_new: false } }; });
    await userEvent.click(screen.getByRole('button', { name: 'Lykia görünümüne geç' }));
    expect(b.updateTheme).toHaveBeenCalledWith(expect.objectContaining({ preset: 'graphite', light_preset: 'porcelain', wallpaper: expect.objectContaining({ id: 'lykia' }) }));
    useUI.getState().offer!.run();
    expect(b.updateTheme).toHaveBeenLastCalledWith(before);
  });
});
