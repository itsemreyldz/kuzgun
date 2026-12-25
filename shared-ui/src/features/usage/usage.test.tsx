import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GuestChip } from '../../components/chromeParts';
import { moreItems } from '../../components/MoreMenu';
import { StartPage } from '../../components/StartPage';
import { UnlockScreen } from '../../components/UnlockScreen';
import { bridge } from '../../lib/bridge';
import type { DownloadItem, UsageStatus } from '../../lib/types';
import { resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import DownloadsPage from '../downloads/DownloadsPage';
import { AtLockSetting } from '../downloads/AtLock';
import SettingsPage from '../settings/SettingsPage';
import { RecoveryCode, UsageSetting } from './UsageSetting';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);
const b = vi.mocked(bridge);

const STRONG = 'mavi-kuzgun gece yarisi 2026!';
const standard: UsageStatus = { mode: 'standard', offered: true, has_password: false, has_code: false };
const guarded: UsageStatus = { mode: 'protected', offered: true, has_password: true, has_code: false };
const info = { name: 'KUZGUN', version: '3.0.2', portable: false, data_dir: '', target: '', vault_exists: true, unlocked: false, lang: 'tr' };
const is = (usage: UsageStatus) => {
  b.usageStatus.mockResolvedValue(usage);
  useUI.setState({ usage });
};

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
  b.appInfo.mockResolvedValue(info);
  b.vaultSnapshot.mockResolvedValue(null);
  b.decoyStatus.mockResolvedValue(false);
});

describe('starting', () => {
  it('goes straight into the browser in Standart, without the lock screen in between', async () => {
    b.usageStatus.mockResolvedValue(standard);
    b.usageOpen.mockResolvedValue(makeVault());
    const phases: string[] = [];
    const stop = useUI.subscribe((s) => phases.push(s.phase));
    await act(() => useUI.getState().boot());
    stop();
    expect(useUI.getState().phase).toBe('unlocked');
    expect(phases).not.toContain('locked');
    expect(b.sessionUnlock).not.toHaveBeenCalled();
  });

  it('asks Korumalı for its password as before', async () => {
    b.sessionUnlock.mockRejectedValue({ code: 'not_found', message: '' });
    await act(() => useUI.getState().boot());
    expect(useUI.getState().phase).toBe('locked');
    expect(b.usageOpen).not.toHaveBeenCalled();
  });

  it('opens a guest session with private pages only', async () => {
    b.appInfo.mockResolvedValue({ ...info, vault_exists: false, guest: true });
    b.guestOpen.mockResolvedValue(makeVault());
    await act(() => useUI.getState().boot());
    useUI.getState().newTab({ url: 'https://a.example/' });
    expect(useUI.getState().tabs.every((t) => t.isPrivate)).toBe(true);
    render(<StartPage tabId={useUI.getState().tabs[0]!.id} />);
    expect(screen.getByRole('heading', { name: 'Misafir oturumu' })).toBeInTheDocument();
  });
});

describe('the lock screen', () => {
  it('is one button in Standart, and tells who can press it', async () => {
    is(standard);
    b.usageOpen.mockResolvedValue(makeVault());
    useUI.setState({ phase: 'locked' });
    render(<UnlockScreen />);
    expect(screen.queryByLabelText('Ana parola')).toBeNull();
    expect(screen.getByText(/bu Windows hesabını kullanan herkes/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'KUZGUN’u aç' }));
    expect(useUI.getState().phase).toBe('unlocked');
  });

  it('offers the password and the code when Windows does not give the key', async () => {
    is({ ...standard, has_password: true, has_code: true });
    useUI.setState({ phase: 'locked', error: { code: 'device_key', message: '' } });
    b.usageRecover.mockRejectedValueOnce({ code: 'code_typo', message: '' }).mockResolvedValue(makeVault());
    render(<UnlockScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent('başka bir Windows hesabından');
    expect(screen.getByLabelText('Ana parola')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Kurtarma koduyla aç' }));
    const open = screen.getByRole('button', { name: 'Kasayı aç' });
    expect(open).toBeDisabled();
    const code = 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789';
    await userEvent.type(screen.getByLabelText('Kurtarma kodu'), code);
    await userEvent.click(open);
    expect(await screen.findByText(/yazım hatası/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Kasayı aç' }));
    expect(b.usageRecover).toHaveBeenLastCalledWith(code, null);
    expect(useUI.getState().phase).toBe('unlocked');
  });

  it('keeps a vault nothing opens aside instead of deleting it, and only when told to', async () => {
    is(standard);
    useUI.setState({ phase: 'locked', error: { code: 'device_key', message: '' } });
    b.usageSetAside.mockResolvedValue(undefined);
    render(<UnlockScreen />);
    await userEvent.click(screen.getByRole('button', { name: /Kodum yok/ }));
    expect(b.usageSetAside).not.toHaveBeenCalled();
    expect(screen.getByText(/silinmez, kenara ayrılır/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Yeni kasayla başla' }));
    await waitFor(() => expect(useUI.getState().phase).toBe('onboarding'));
  });

  it('says why a password is asked on an account that was never allowed', async () => {
    useUI.setState({ usage: { ...standard, has_password: true }, phase: 'locked' });
    b.vaultUnlock.mockResolvedValue(makeVault());
    b.usageStatus.mockResolvedValue(guarded);
    await act(() => useUI.getState().unlock('x'));
    expect(useUI.getState().toast).toMatch(/Standart’ı seçin/);
  });
});

describe('changing the mode', () => {
  beforeEach(() => useUI.setState({ phase: 'unlocked', vault: makeVault() }));

  it('to Standart asks for the password, warns first, and stays as it was when that is wrong', async () => {
    is(guarded);
    b.decoyStatus.mockResolvedValue(true);
    b.usageToStandard.mockRejectedValueOnce({ code: 'wrong_password', message: '' });
    render(<UsageSetting />);
    await userEvent.click(screen.getByRole('radio', { name: 'Standart' }));
    expect(b.usageToStandard).not.toHaveBeenCalled();
    expect(screen.getByText(/parolalarınızı ve geçmişinizi görebilir/)).toHaveTextContent('İkinci parolanız da kullanılmaz');
    await userEvent.type(screen.getByLabelText('Onay için ana parolanız'), 'yanlis{Enter}');
    expect(await screen.findByText(/Parola yanlış/)).toBeInTheDocument();
    expect(screen.getByTestId('usage').dataset.mode).toBe('protected');
    b.usageToStandard.mockResolvedValue(standard);
    b.usageStatus.mockResolvedValue({ ...standard, has_password: true });
    await userEvent.click(screen.getByRole('button', { name: 'Standart kullanıma geç' }));
    await waitFor(() => expect(screen.getByTestId('usage').dataset.mode).toBe('standard'));
  });

  it('to Korumalı takes a strong password typed twice', async () => {
    is(standard);
    b.usageToProtected.mockResolvedValue(makeVault());
    render(<UsageSetting />);
    await userEvent.click(screen.getByRole('radio', { name: 'Korumalı' }));
    const go = screen.getByRole('button', { name: 'Korumalı kullanıma geç' });
    await userEvent.type(screen.getByLabelText('Yeni ana parola'), STRONG);
    await userEvent.type(screen.getByLabelText('Yeni ana parola (tekrar)'), 'baska');
    expect(go).toBeDisabled();
    await userEvent.clear(screen.getByLabelText('Yeni ana parola (tekrar)'));
    await userEvent.type(screen.getByLabelText('Yeni ana parola (tekrar)'), STRONG);
    b.usageStatus.mockResolvedValue(guarded);
    await userEvent.click(go);
    await waitFor(() => expect(b.usageToProtected).toHaveBeenCalledWith(STRONG));
    await waitFor(() => expect(screen.getByTestId('usage').dataset.mode).toBe('protected'));
  });

  it('shows a recovery code once', async () => {
    is(standard);
    b.usageCode.mockResolvedValue('AAAA-BBBB');
    render(<RecoveryCode />);
    await userEvent.click(screen.getByRole('button', { name: 'Kod oluştur' }));
    expect(await screen.findByTestId('recovery-code')).toHaveTextContent('AAAA-BBBB');
    await userEvent.click(screen.getByRole('button', { name: 'Kodu sakladım' }));
    expect(screen.queryByTestId('recovery-code')).toBeNull();
  });

  it('puts one sentence where the password rows would be in Standart', async () => {
    is(standard);
    render(<SettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Kasa' }));
    expect(screen.getByText(/Korumalı kullanımdadır/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Otomatik kilit/ })).toBeNull();
  });
});

describe('a guest', () => {
  beforeEach(() => useUI.setState({ phase: 'unlocked', vault: makeVault(), info: { ...info, guest: true } }));

  it('has no settings of the owner and no way to more of them', () => {
    render(<SettingsPage />);
    const names = screen.getAllByRole('button').map((x) => x.textContent);
    for (const own of ['Kasa', 'Yazılım güncelleme', 'Uygulama']) expect(names).not.toContain(own);
    const menu = moreItems({ compact: true }).map((i) => i.label);
    expect(menu).toContain('Misafir oturumunu bitir');
    for (const own of ['Eklentiler', 'Cihaz Eşitleme', 'Misafir penceresi']) expect(menu).not.toContain(own);
  });

  it('is asked before the session ends', () => {
    render(<GuestChip />);
    fireEvent.click(screen.getByTestId('guest-chip'));
    expect(b.vaultLock).not.toHaveBeenCalled();
    expect(useUI.getState().toast).toMatch(/bitsin mi/);
  });
});

describe('downloads', () => {
  const file: DownloadItem = { id: 7, pane: 'a', file_name: 'film.mkv', host: 'a.example', received: 1048576, total: 9 * 1048576, state: 'active' };
  beforeEach(() => useUI.setState({ phase: 'unlocked', vault: makeVault(), downloads: [file] }));

  it('pauses at once when the site can go on, and offers to resume', async () => {
    const view = render(<DownloadsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'film.mkv indirmesini duraklat' }));
    expect(b.downloadPause).toHaveBeenCalledWith(7);
    view.unmount();
    useUI.setState({ downloads: [{ ...file, state: 'paused' }] });
    render(<DownloadsPage />);
    expect(screen.getByText('Duraklatıldı')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sürdür' }));
    expect(b.downloadResume).toHaveBeenCalledWith(7);
  });

  it('says what would be lost before pausing one that cannot go on', async () => {
    b.downloadResumable.mockResolvedValue(false);
    render(<DownloadsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'film.mkv indirmesini duraklat' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('inen 1,0 MB kaybolur');
    expect(b.downloadPause).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Yine de duraklat' }));
    expect(b.downloadPause).toHaveBeenCalledWith(7);
  });

  it('go on when the vault locks unless told otherwise, and a choice that was not kept is taken back', async () => {
    render(<AtLockSetting />);
    const choice = await screen.findByRole('combobox', { name: 'Kasa kilitlendiğinde indirmeler' });
    expect(choice).toHaveValue('continue');
    await userEvent.selectOptions(choice, 'cancel');
    expect(b.downloadsAtLockSet).toHaveBeenCalledWith('cancel');
    expect(choice).toHaveAccessibleDescription(/baştan indirmeniz gerekir/);
    b.downloadsAtLockSet.mockRejectedValue({ code: 'io', message: '' });
    await userEvent.selectOptions(choice, 'pause');
    await waitFor(() => expect(choice).toHaveValue('cancel'));
  });
});
