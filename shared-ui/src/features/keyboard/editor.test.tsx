import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KeyMap } from './KeyMap';
import { useShortcuts } from './useShortcuts';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);

function Keys() {
  useShortcuts();
  return <KeyMap />;
}

const withSettings = (patch: object) => {
  const vault = makeVault();
  Object.assign(vault.data.settings, patch);
  useUI.setState({ phase: 'unlocked', vault, tabs: [makeTab({ id: 'a' }), makeTab({ id: 'b' })], activeTabId: 'a' });
};

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
});

describe('the shortcut editor', () => {
  it('records new keys without running what they used to do, and refuses taken ones', async () => {
    withSettings({});
    render(<Keys />);
    await userEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yeni sekme tuşunu değiştir' }));
    const waiting = screen.getByRole('button', { name: 'Tuşa basın (Esc: vazgeç)' });

    fireEvent.keyDown(waiting, { key: 'w', ctrlKey: true });
    expect(screen.getByRole('alert')).toHaveTextContent('Sekmeyi kapat');
    expect(useUI.getState().tabs).toHaveLength(2);
    expect(b.updateSettings).not.toHaveBeenCalled();

    fireEvent.keyDown(waiting, { key: 'e', ctrlKey: true });
    expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ shortcuts: { new_tab: 'ctrl+e' } }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('keyboard mode in the interface', () => {
  it('switches tabs with single keys, but not while typing', () => {
    withSettings({ keyboard_mode: true });
    render(
      <>
        <Keys />
        <input aria-label="yazı" />
      </>,
    );
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'yazı' }), { key: 'e' });
    expect(useUI.getState().activeTabId).toBe('a');
    fireEvent.keyDown(window, { key: 'e' });
    expect(useUI.getState().activeTabId).toBe('b');
    fireEvent.keyDown(window, { key: 'q' });
    expect(useUI.getState().activeTabId).toBe('a');
  });

  it('does nothing with letters while the mode is off', () => {
    withSettings({});
    render(<Keys />);
    fireEvent.keyDown(window, { key: 'e' });
    expect(useUI.getState().activeTabId).toBe('a');
  });
});
