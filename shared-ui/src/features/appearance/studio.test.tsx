import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeStudioModal } from '../../components/ThemeStudioModal';
import { DEFAULT_THEME } from '../../lib/theme';
import { resetUIForTests, useUI } from '../../store';
import { resetBridgeMock } from '../../test/bridgeMock';
import { makeVault } from '../../test/vaultFixture';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const root = document.documentElement;
let writes: unknown[];
beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  writes = [];
  const vault = makeVault();
  useUI.setState({
    phase: 'unlocked',
    themeOpen: true,
    vault: { ...vault, data: { ...vault.data, theme: DEFAULT_THEME } },
    saveTheme: vi.fn(async () => true),
    saveSettings: vi.fn(async (settings) => {
      writes.push(settings.saved_looks);
      useUI.setState((s) => ({ vault: s.vault && { ...s.vault, data: { ...s.vault.data, settings } } }));
      return true;
    }) as never,
  });
  render(<ThemeStudioModal />);
});
const feel = () => screen.getByRole('region', { name: 'Hareket ve görünüm' });

describe('the Theme Studio', () => {
  it('offers the numbers only in the user’s own profile, and writes once, when it is applied', async () => {
    expect(within(feel()).queryByRole('slider', { name: /Geçiş hızı/ })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Özel' }));
    for (const value of ['120', '150', '180']) fireEvent.change(within(feel()).getByRole('slider', { name: /Geçiş hızı/ }), { target: { value } });
    expect(useUI.getState().saveTheme).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(vi.mocked(useUI.getState().saveTheme).mock.calls).toMatchObject([[{ moves: { profile: 'custom', speed: 180 } }]]);
  });

  it('shows the look before while its key is held, with the pointer and with the keyboard', async () => {
    await userEvent.click(screen.getByRole('radio', { name: 'Hızlı' }));
    const pace = () => root.style.getPropertyValue('--kz-pace');
    const key = screen.getByRole('button', { name: 'Öncekini göster' });
    expect(pace()).toBe('0.72');
    fireEvent.pointerDown(key);
    expect([pace(), key.getAttribute('aria-pressed')]).toEqual(['1', 'true']);
    fireEvent.pointerUp(key);
    expect(pace()).toBe('0.72');
    fireEvent.keyDown(key, { key: ' ' });
    expect(pace()).toBe('1');
    fireEvent.keyUp(key, { key: ' ' });
    expect(pace()).toBe('0.72');
    await userEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(pace()).toBe('1');
  });

  it('plays nothing by itself, and once when asked to', async () => {
    const example = () => screen.getByTestId('motion-example').querySelectorAll('.kz-tab, .kz-slide, .kz-trace').length;
    expect(example()).toBe(0);
    await userEvent.click(screen.getByRole('button', { name: 'Örneği oynat' }));
    expect(example()).toBe(3);
  });

  it('keeps a look by name, brings it back into the draft only, and takes a deletion back', async () => {
    await userEvent.click(screen.getByRole('radio', { name: 'Hızlı' }));
    const mine = screen.getByRole('region', { name: 'Kendi görünümleriniz' });
    await userEvent.type(within(mine).getByRole('textbox'), 'Gece{Enter}');
    expect(writes).toMatchObject([[{ name: 'Gece', theme: { moves: { profile: 'fast' } } }]]);
    await userEvent.click(screen.getByRole('radio', { name: 'Sakin' }));
    await userEvent.click(within(mine).getByRole('button', { name: 'Gece' }));
    expect(screen.getByRole('radio', { name: 'Hızlı' })).toBeChecked();
    expect(useUI.getState().saveTheme).not.toHaveBeenCalled();
    await userEvent.click(within(mine).getByRole('button', { name: '“Gece” görünümünü sil' }));
    expect(writes.at(-1)).toEqual([]);
    act(() => useUI.getState().offer!.run());
    expect(writes.at(-1)).toMatchObject([{ name: 'Gece' }]);
  });
});
