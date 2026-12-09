import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import type { CredentialMeta } from '../lib/types';
import { AccountButton } from './AccountButton';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const login = (id: string, username: string): CredentialMeta => ({
  id,
  title: 'Site',
  url: 'https://site.example/login',
  origin: 'https://site.example',
  username,
  has_totp: false,
  has_notes: false,
  created_at: 1,
  updated_at: 1,
});

function show(matches: CredentialMeta[]) {
  b.passwordsForUrl.mockResolvedValue(matches);
  useUI.setState({
    vault: makeVault(),
    phase: 'unlocked',
    tabs: [makeTab({ id: 'tab1', url: 'https://site.example/login' })],
    activeTabId: 'tab1',
    panel: null,
  });
  render(<AccountButton />);
  return userEvent.setup();
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('the account button on a site with a saved login', () => {
  it('fills the one login there is, when asked, and says so', async () => {
    b.passwordsFill.mockResolvedValue('ok');
    const user = show([login('c1', 'ada')]);
    await user.click(await screen.findByRole('button', { name: 'Kayıtlı hesapla doldur: ada' }));
    await waitFor(() => expect(b.passwordsFill).toHaveBeenCalledWith('tab1', 'c1'));
    expect(useUI.getState().toast).toBe('Giriş formu dolduruldu.');
    expect(useUI.getState().panel).toBeNull();
  });

  it('says when only the user name could go in', async () => {
    b.passwordsFill.mockResolvedValue('user_only');
    const user = show([login('c1', 'ada')]);
    await user.click(await screen.findByRole('button', { name: 'Kayıtlı hesapla doldur: ada' }));
    await waitFor(() => expect(useUI.getState().toast).toBe('Kullanıcı adı dolduruldu; parola alanı sonraki adımda.'));
  });

  it('reports a fill that failed instead of staying silent', async () => {
    b.passwordsFill.mockRejectedValue({ code: 'no_form', message: 'no form' });
    const user = show([login('c1', 'ada')]);
    await user.click(await screen.findByRole('button', { name: 'Kayıtlı hesapla doldur: ada' }));
    await waitFor(() => expect(useUI.getState().toast).not.toBeNull());
    expect(useUI.getState().toast).not.toBe('Giriş formu dolduruldu.');
  });

  it('opens the passwords panel when there are several to choose from, and fills nothing', async () => {
    const user = show([login('c1', 'ada'), login('c2', 'bob')]);
    await user.click(await screen.findByRole('button', { name: 'Bu sitede kayıtlı hesabınız var' }));
    expect(useUI.getState().panel).toBe('passwords');
    expect(b.passwordsFill).not.toHaveBeenCalled();
  });

  it('never fills by itself just because the site was opened', async () => {
    show([login('c1', 'ada')]);
    await screen.findByRole('button', { name: 'Kayıtlı hesapla doldur: ada' });
    expect(b.passwordsFill).not.toHaveBeenCalled();
  });

  it('is not there when nothing is saved and no sign-in page was seen before', async () => {
    show([]);
    await waitFor(() => expect(b.passwordsForUrl).toHaveBeenCalled());
    expect(screen.queryByRole('button')).toBeNull();
  });
});
