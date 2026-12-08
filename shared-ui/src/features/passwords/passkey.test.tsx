import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { PasskeySection } from './PasskeySection';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const key = (credential_id: string, rp_id: string) => ({ credential_id, rp_id, user_name: 'deniz', created_ms: 1, used_ms: 1 });
const open = (url: string) =>
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a', url })], activeTabId: 'a' });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  vi.mocked(bridge.passkeysList).mockResolvedValue([key('k1', 'site.example'), key('k2', 'other.example')]);
});

describe('passkeys in the passwords panel', () => {
  it('arms the page on request, shows that it waits and lets the wait be called off', async () => {
    open('https://login.site.example/');
    vi.mocked(bridge.passkeyArm).mockResolvedValue({ keys: 1 });
    render(<PasskeySection />);
    fireEvent.click(screen.getByRole('button', { name: 'Bu sayfada passkey kullan' }));
    expect(bridge.passkeyArm).toHaveBeenCalledWith('a');
    fireEvent.click(await screen.findByRole('button', { name: 'Vazgeç' }));
    expect(bridge.passkeyDisarm).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Bu sayfada passkey kullan' })).toBeTruthy();
  });

  it('stops waiting and says what happened when the shell reports it', async () => {
    open('https://site.example/');
    vi.mocked(bridge.passkeyArm).mockResolvedValue({ keys: 0 });
    render(<PasskeySection />);
    fireEvent.click(screen.getByRole('button', { name: 'Bu sayfada passkey kullan' }));
    await screen.findByRole('button', { name: 'Vazgeç' });
    act(() => useUI.getState().fromPasskey({ state: 'added', site: 'site.example' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Vazgeç' })).toBeNull());
    expect(useUI.getState().toast).toMatch(/site\.example.*kasaya kaydedildi/);
  });

  it('stops waiting when the tab leaves the page, and on locking', async () => {
    open('https://site.example/');
    useUI.setState({ passkeyWaiting: true });
    useUI.getState().fromPasskey({ state: 'left', site: 'https://site.example' });
    expect(useUI.getState().passkeyWaiting).toBe(false);
    expect(useUI.getState().toast).toMatch(/Sayfa değişti/);
    useUI.setState({ passkeyWaiting: true });
    await useUI.getState().lock();
    expect(useUI.getState().passkeyWaiting).toBe(false);
  });

  it('is not offered on a page that cannot use passkeys, and a saved key can be deleted', async () => {
    open('http://site.example/');
    render(<PasskeySection />);
    expect((screen.getByRole('button', { name: 'Bu sayfada passkey kullan' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'other.example için deniz passkey’ini sil' }));
    expect(bridge.passkeysRemove).toHaveBeenCalledWith('k2');
  });
});
