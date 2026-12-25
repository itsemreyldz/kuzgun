import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import type { AutoLock, VaultData } from '../../lib/types';
import SettingsPage from '../settings/SettingsPage';
import { AutoLockSetting } from './AutoLockSetting';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);

function unlocked(mode: AutoLock, data: Partial<VaultData> = {}) {
  const base = makeVault();
  useUI.setState({ phase: 'unlocked', vault: makeVault({ settings: { ...base.data.settings, auto_lock: mode }, ...data }) });
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
  b.sessionEnable.mockResolvedValue(undefined);
});

const select = () => screen.getByRole('combobox', { name: /Otomatik kilit/ });

describe('starting without the password', () => {
  const info = { name: 'KUZGUN', version: '2.0.1', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: false, lang: 'tr' };

  it('opens a vault that was left as a session, without a lock screen', async () => {
    b.appInfo.mockResolvedValue(info);
    b.vaultSnapshot.mockResolvedValue(null);
    b.sessionUnlock.mockResolvedValue(makeVault());
    await act(() => useUI.getState().boot());
    await waitFor(() => expect(useUI.getState().phase).toBe('unlocked'));
  });

  it('shows the lock screen when there is no session to open', async () => {
    b.appInfo.mockResolvedValue(info);
    b.vaultSnapshot.mockResolvedValue(null);
    b.sessionUnlock.mockRejectedValue({ code: 'not_found', message: 'no session' });
    await act(() => useUI.getState().boot());
    expect(useUI.getState().phase).toBe('locked');
    expect(useUI.getState().error).toBeNull();
  });

  it('does not ask for a session when there is no vault yet', async () => {
    b.appInfo.mockResolvedValue({ ...info, vault_exists: false });
    b.vaultSnapshot.mockResolvedValue(null);
    await act(() => useUI.getState().boot());
    expect(b.sessionUnlock).not.toHaveBeenCalled();
    expect(useUI.getState().phase).toBe('onboarding');
  });
});

describe('the auto-lock choice', () => {
  it('offers off, five minutes to an hour, and on close', () => {
    unlocked('on_close');
    render(<AutoLockSetting />);
    expect(Array.from((select() as HTMLSelectElement).options).map((o) => o.text)).toEqual([
      'Kilit kapalı (şifresiz oturum)',
      '5 dakika',
      '15 dakika',
      '30 dakika',
      '1 saat',
      'Uygulama kapanınca',
    ]);
    expect(select()).toHaveValue('on_close');
  });

  it('saves a time at once', async () => {
    unlocked('on_close');
    const user = userEvent.setup();
    render(<AutoLockSetting />);
    await user.selectOptions(select(), '15m');
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ auto_lock: '15m' })));
    expect(b.sessionEnable).not.toHaveBeenCalled();
  });

  it('asks for the password before the vault may open by itself, and saves nothing until it is right', async () => {
    unlocked('on_close');
    const user = userEvent.setup();
    render(<AutoLockSetting />);
    await user.selectOptions(select(), 'session');
    expect(b.updateSettings).not.toHaveBeenCalled();
    expect(screen.getByText(/Bu bilgisayarda Windows hesabınızla oturum açan herkes/)).toBeInTheDocument();
    b.sessionEnable.mockRejectedValueOnce({ code: 'decrypt', message: 'wrong' });
    await user.type(screen.getByLabelText('Onay için ana parolanız'), 'yanlış');
    await user.click(screen.getByRole('button', { name: 'Şifresiz oturumu aç' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(b.updateSettings).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Onay için ana parolanız'));
    await user.type(screen.getByLabelText('Onay için ana parolanız'), 'doğru');
    await user.click(screen.getByRole('button', { name: 'Şifresiz oturumu aç' }));
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ auto_lock: 'session' })));
    expect(b.sessionEnable).toHaveBeenLastCalledWith('doğru');
  });

  it('can be given up without a password', async () => {
    unlocked('session');
    const user = userEvent.setup();
    render(<AutoLockSetting />);
    expect(select()).toHaveValue('session');
    await user.selectOptions(select(), '30m');
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ auto_lock: '30m' })));
  });

  it('forgets the half-done password question when another choice is made', async () => {
    unlocked('on_close');
    const user = userEvent.setup();
    render(<AutoLockSetting />);
    await user.selectOptions(select(), 'session');
    await user.selectOptions(select(), '1h');
    expect(screen.queryByLabelText('Onay için ana parolanız')).toBeNull();
  });

  it('lives in the vault section of Settings', async () => {
    unlocked('on_close');
    render(<SettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Kasa' }));
    expect(select()).toBeInTheDocument();
  });
});

describe('how long a copied secret stays on the clipboard', () => {
  it('offers never, 30 s, 5 min, 1 h and 2 h, and saves the choice as a number', async () => {
    unlocked('on_close');
    const user = userEvent.setup();
    render(<SettingsPage />);
    await user.click(screen.getByRole('button', { name: 'Gizlilik ve güvenlik' }));
    const list = screen.getByRole('combobox', { name: /Panodaki parola ne kadar kalsın/ });
    expect(Array.from((list as HTMLSelectElement).options).map((o) => o.text)).toEqual(['Hiç silinmesin', '30 saniye', '5 dakika', '1 saat', '2 saat']);
    expect(list).toHaveValue('0');
    await user.selectOptions(list, '3600');
    await waitFor(() => expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ clipboard_clear_secs: 3600 })));
  });
});
