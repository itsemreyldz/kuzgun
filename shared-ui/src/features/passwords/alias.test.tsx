import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { AliasSection } from './AliasSection';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const open = (alias_address: string) =>
  useUI.setState({ phase: 'unlocked', vault: makeVault({ alias_address }), tabs: [makeTab({ id: 'a', url: 'https://shop.example/signup' })], activeTabId: 'a' });
const fill = () => fireEvent.click(screen.getByRole('button', { name: 'Kayıt formunu takma kimlikle doldur' }));
const toast = () => useUI.getState().toast;

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('a form alias', () => {
  it('says plainly that mail cannot arrive until an address of one’s own is written', async () => {
    open('');
    vi.mocked(bridge.aliasFill).mockResolvedValue({ address: 'kz-abc234@kuzgun.invalid', deliverable: false, with_password: true });
    render(<AliasSection />);
    expect(screen.getByText(/o adrese e-posta gelmez/)).toBeTruthy();
    fill();
    expect(bridge.aliasFill).toHaveBeenCalledWith('a');
    await waitFor(() => expect(toast()).toMatch(/kz-abc234@kuzgun\.invalid.*e-posta gelmez/));
  });

  it('keeps the address the user types and reports a form without a password box', async () => {
    open('ada@posta.example');
    vi.mocked(bridge.aliasFill).mockResolvedValue({ address: 'ada+shop-abc234@posta.example', deliverable: true, with_password: false });
    render(<AliasSection />);
    const field = screen.getByLabelText('Takma adresler için e-postanız') as HTMLInputElement;
    expect(field.value).toBe('ada@posta.example');
    fireEvent.change(field, { target: { value: 'yeni@posta.example' } });
    fireEvent.blur(field);
    expect(bridge.aliasAddressSet).toHaveBeenCalledWith('yeni@posta.example');
    fill();
    await waitFor(() => expect(toast()).toMatch(/Parola kasada bekliyor/));
  });
});
