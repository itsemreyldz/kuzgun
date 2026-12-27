import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { makeTab, publicNetwork, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import { ErrorPage } from './ErrorPage';
import { UsbKey } from './UsbKey';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
const b = vi.mocked(bridge);
const ui = () => useUI.getState();

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs: [makeTab({ id: 'a', url: 'http://acik.example/' })], activeTabId: 'a' });
});

describe('network without a password', () => {
  it('counts as public only while the protection is on', () => {
    expect(publicNetwork(ui())).toBe(false);
    useUI.setState({ openWifi: true });
    expect(publicNetwork(ui())).toBe(true);
    useUI.setState({ vault: makeVault({ settings: { ...makeVault().data.settings, public_wifi_shield: false } }) });
    expect(publicNetwork(ui())).toBe(false);
  });

  it('holds an unencrypted page and offers the encrypted address first', async () => {
    act(() => ui().applyPaneEvent({ kind: 'insecure', id: 'a', url: 'http://acik.example/' }));
    render(<ErrorPage tab={ui().tabs[0]!} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Parolasız ağda şifresiz sayfa');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ağın giriş sayfası için şifresiz aç' }));
    await waitFor(() => expect(ui().tabs[0]!.error).toBeNull());
    expect(b.insecureAllow).toHaveBeenCalledWith('http://acik.example/');
  });
});

describe('a page that could not be loaded', () => {
  it.each([
    ['timeout', 'Zaman aşımı'],
    ['offline', 'İnternet bağlantısı yok'],
    ['dns', 'Sunucu bulunamadı'],
    ['connect', 'Bağlantı kurulamadı'],
  ] as const)('says what happened (%s) and can be tried again', async (code, title) => {
    useUI.setState({ tabs: [makeTab({ id: 'a', url: 'https://a.example/', error: { code, url: 'https://a.example/' } })] });
    render(<ErrorPage tab={ui().tabs[0]!} />);
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByText(/a\.example/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Yeniden dene' }));
    await waitFor(() => expect(ui().tabs[0]!.error).toBeNull());
  });

  it('opens by itself once the network is back, but a blocked page does not', async () => {
    const failed = (code: 'offline' | 'blocked') => makeTab({ id: 'a', url: 'https://a.example/', error: { code, url: 'https://a.example/' } });
    useUI.setState({ tabs: [failed('blocked')] });
    const first = render(<ErrorPage tab={ui().tabs[0]!} />);
    act(() => void dispatchEvent(new Event('online')));
    expect(ui().tabs[0]!.error).not.toBeNull();
    first.unmount();
    useUI.setState({ tabs: [failed('offline')] });
    render(<ErrorPage tab={ui().tabs[0]!} />);
    act(() => void dispatchEvent(new Event('online')));
    await waitFor(() => expect(ui().tabs[0]!.error).toBeNull());
  });

  it('asks once for a page that was not in front when the network came back', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const lost = () => useUI.setState({ tabs: [makeTab({ id: 'late', url: 'https://late.example/', error: { code: 'offline', url: 'https://late.example/' } })], activeTabId: 'late' });
    lost();
    const first = render(<ErrorPage tab={ui().tabs[0]!} />);
    await waitFor(() => expect(ui().tabs[0]!.error).toBeNull());
    first.unmount();
    lost(); // it failed again: no loop
    render(<ErrorPage tab={ui().tabs[0]!} />);
    expect(ui().tabs[0]!.error).not.toBeNull();
    online.mockRestore();
  });
});

describe('USB key', () => {
  it('lists the sticks and remembers the chosen one', async () => {
    b.usbKeyStatus.mockResolvedValueOnce(null).mockResolvedValue({ name: 'ANAHTAR', present: true });
    b.usbDrives.mockResolvedValue([{ serial: 7, letter: 'E', name: 'ANAHTAR' }]);
    render(<UsbKey />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'USB bellek seç' }));
    await user.click(await screen.findByRole('button', { name: 'Anahtar yap' }));
    expect(b.usbKeySet).toHaveBeenCalledWith(7);
    expect(await screen.findByText(/anahtar olarak tanımlı • takılı/)).toBeInTheDocument();
  });
});
