import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { copiedLink } from '../../lib/copied';
import { ClipboardCapsule, forgetOffers } from './ClipboardCapsule';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const copy = (text: string) => vi.mocked(bridge).clipboardRead.mockResolvedValue(text);
const comeBack = () => act(async () => void window.dispatchEvent(new Event('focus')));
const offer = () => screen.queryByRole('region', { name: 'Kopyalanan bağlantı' });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  forgetOffers();
  copy('');
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a', url: 'https://a.example/' })], activeTabId: 'a' });
});

describe('what counts as a copied link', () => {
  it('is one web address and nothing else', () => {
    expect(copiedLink('  https://b.example/yol?x=1 \n')).toBe('https://b.example/yol?x=1');
    for (const not of ['', 'b.example', 'bakın https://b.example', 'https://b.example iki', 'file:///c/x', 'javascript:alert(1)', 'https://', `https://b.example/${'a'.repeat(3000)}`]) {
      expect(copiedLink(not)).toBeNull();
    }
  });
});

describe('copied link capsule', () => {
  it('offers a new address when the window is returned to, and opens it in a new tab', async () => {
    const user = userEvent.setup();
    render(<ClipboardCapsule />);
    expect(offer()).toBeNull();
    copy('https://b.example/haber');
    await comeBack();
    expect(offer()).toHaveTextContent('b.example');
    await user.click(screen.getByRole('button', { name: 'Kopyalanan bağlantıyı aç' }));
    expect(useUI.getState().tabs.map((t) => t.url)).toEqual(['https://a.example/', 'https://b.example/haber']);
    expect(offer()).toBeNull();
    // The same address is not offered twice.
    await comeBack();
    expect(offer()).toBeNull();
  });

  it('stays away once dismissed, and for the page already open', async () => {
    const user = userEvent.setup();
    copy('https://a.example/');
    render(<ClipboardCapsule />);
    await comeBack();
    expect(offer()).toBeNull();
    copy('https://c.example/');
    await comeBack();
    await user.click(screen.getByRole('button', { name: 'Öneriyi kapat' }));
    await comeBack();
    expect(offer()).toBeNull();
  });

  it('does not touch the clipboard when switched off', async () => {
    const vault = makeVault();
    vault.data.settings.clipboard_links = false;
    useUI.setState({ vault });
    copy('https://b.example/');
    render(<ClipboardCapsule />);
    await comeBack();
    await waitFor(() => expect(bridge.clipboardRead).not.toHaveBeenCalled());
    expect(offer()).toBeNull();
    // Asked for, it shows the address first, and only a web address.
    await act(() => useUI.getState().openCopied());
    expect(offer()).toHaveTextContent('https://b.example/');
    act(() => useUI.setState({ copied: null }));
    copy('javascript:alert(1)');
    await act(() => useUI.getState().openCopied());
    expect(offer()).toBeNull();
    expect(useUI.getState().toast).toBe('Panoda açılacak bir web adresi yok.');
  });
});
