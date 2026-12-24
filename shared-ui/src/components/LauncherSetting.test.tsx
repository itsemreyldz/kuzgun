import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KeyMap } from '../features/keyboard/KeyMap';
import { bridge } from '../lib/bridge';
import { resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import { LauncherSetting } from './LauncherSetting';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const withSettings = (patch: object) => {
  const vault = makeVault();
  Object.assign(vault.data.settings, patch);
  useUI.setState({ phase: 'unlocked', vault });
};
const saved = () => b.updateSettings.mock.lastCall![0].shortcuts;

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
});

describe('the quick bar setting', () => {
  it('says which keys another program holds and changes to free ones with one press', async () => {
    withSettings({ launcher: true });
    b.launcherStatus.mockResolvedValue({ listening: false, spare: 'ctrl+shift+space' });
    render(<LauncherSetting />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Alt+Space başka bir programda kayıtlı');
    b.launcherStatus.mockResolvedValue({ listening: true, spare: null });
    await userEvent.click(screen.getByRole('button', { name: 'Ctrl+Shift+Space kullan' }));
    expect(saved()).toEqual({ launcher: 'ctrl+shift+space' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('records keys of the user’s own, keeps the other shortcuts, and refuses the ones programs need', async () => {
    withSettings({ launcher: true, shortcuts: { new_tab: 'ctrl+shift+k' } });
    b.launcherStatus.mockResolvedValue({ listening: true, spare: null });
    render(<LauncherSetting />);
    await userEvent.click(screen.getByRole('button', { name: 'Hızlı çubuğu aç tuşunu değiştir' }));
    const waiting = screen.getByRole('button', { name: 'Tuşa basın (Esc: vazgeç)' });
    fireEvent.keyDown(waiting, { key: 'c', ctrlKey: true });
    expect(screen.getByRole('alert')).toHaveTextContent('verilemez');
    fireEvent.keyDown(waiting, { key: 'K', ctrlKey: true, shiftKey: true });
    expect(screen.getByRole('alert')).toHaveTextContent('Yeni sekme');
    expect(b.updateSettings).not.toHaveBeenCalled();
    fireEvent.keyDown(waiting, { key: ' ', altKey: true, shiftKey: true });
    expect(saved()).toEqual({ new_tab: 'ctrl+shift+k', launcher: 'alt+shift+space' });
  });

  it('goes back to the default, and takes no key while it is off', async () => {
    withSettings({ launcher: true, shortcuts: { launcher: 'ctrl+f9', reload: 'f6' } });
    b.launcherStatus.mockResolvedValue({ listening: true, spare: null });
    const { unmount } = render(<LauncherSetting />);
    await userEvent.click(screen.getByRole('button', { name: 'Hızlı çubuğu aç varsayılana dönsün' }));
    expect(saved()).toEqual({ reload: 'f6' });
    unmount();
    withSettings({ launcher: false });
    render(<LauncherSetting />);
    expect(screen.queryByText('Alt+Space')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps its keys from being given to a browser shortcut as well', async () => {
    withSettings({ launcher: true, shortcuts: { launcher: 'ctrl+shift+k' } });
    render(<KeyMap />);
    await userEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yeni sekme tuşunu değiştir' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Tuşa basın (Esc: vazgeç)' }), { key: 'k', ctrlKey: true, shiftKey: true });
    expect(screen.getByRole('alert')).toHaveTextContent('Hızlı çubuk');
    expect(b.updateSettings).not.toHaveBeenCalled();
  });
});
