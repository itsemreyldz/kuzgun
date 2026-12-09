import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { bridge } from '../lib/bridge';
import { resetBridgeMock } from '../test/bridgeMock';
import { useUI } from '../store';
import type { PaletteRow } from '../lib/palette';
import type { PopupAction } from '../lib/popupTypes';
import { CommandPalette } from './PalettePopup';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
vi.mock('../lib/nativeShell', () => ({ isNativeShell: () => true }));

const b = vi.mocked(bridge);
let choose: (a: PopupAction) => void = () => {};
let closed: (serial: number) => void = () => {};

beforeEach(() => {
  resetBridgeMock();
  b.passwordsList.mockResolvedValue([{ id: 'p1', title: 'Posta', url: 'https://posta.test', username: 'ben' } as never]);
  b.onPopupAction.mockImplementation(async (cb) => {
    choose = cb as (a: PopupAction) => void;
    return () => {};
  });
  b.onPopupClosed.mockImplementation(async (cb) => {
    closed = cb;
    return () => {};
  });
  useUI.setState({ paletteOpen: true });
});

const rows = async () => {
  await waitFor(() => expect(b.popupOpen).toHaveBeenCalled());
  return (b.popupOpen.mock.calls[0]![2] as { rows: PaletteRow[] }).rows;
};

describe('the command palette in the native shell', () => {
  it('floats in the popup with rows of plain data, saved logins by name only', async () => {
    render(<CommandPalette />);
    const list = await rows();
    expect(b.popupOpen.mock.calls[0]![0]).toBe('palette');
    expect(list.some((r) => r.id === 'cmd:Yeni sekme' && r.group === 'Komutlar')).toBe(true);
    const login = list.find((r) => r.id === 'login:p1');
    expect(login).toEqual({ id: 'login:p1', group: 'Kasa', title: 'Posta', detail: 'ben' });
    expect(JSON.stringify(list)).not.toContain('run');
  });

  it('runs the chosen row and closes itself', async () => {
    render(<CommandPalette />);
    await rows();
    await waitFor(() => expect(b.onPopupAction).toHaveBeenCalled());
    choose({ do: 'palette', id: 'cmd:Yer imlerini aç' });
    expect(useUI.getState().paletteOpen).toBe(false);
    expect(useUI.getState().panel).toBe('bookmarks');
  });

  it('closes when the popup goes away without a choice', async () => {
    render(<CommandPalette />);
    await rows();
    await waitFor(() => expect(b.onPopupClosed).toHaveBeenCalled());
    closed(7);
    expect(useUI.getState().paletteOpen).toBe(false);
  });

  it('opens the saved logins panel for a login row', async () => {
    render(<CommandPalette />);
    await rows();
    await waitFor(() => expect(b.onPopupAction).toHaveBeenCalled());
    choose({ do: 'palette', id: 'login:p1' });
    expect(useUI.getState().panel).toBe('passwords');
  });
});
