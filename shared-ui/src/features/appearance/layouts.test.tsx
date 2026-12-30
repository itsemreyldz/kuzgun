import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { resetUIForTests, useUI } from '../../store';
import { resetBridgeMock } from '../../test/bridgeMock';
import { makeVault } from '../../test/vaultFixture';
import { SavedLayouts } from './SavedLayouts';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const settings = () => useUI.getState().vault!.data.settings;
const put = (patch: object) => act(() => useUI.setState((s) => ({ vault: s.vault && { ...s.vault, data: { ...s.vault.data, ...patch } } })));
beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({
    phase: 'unlocked',
    vault: makeVault(),
    saveSettings: vi.fn(async (next) => (put({ settings: next }), true)) as never,
    saveTheme: vi.fn(async (theme) => (put({ theme }), true)) as never,
  });
  render(<SavedLayouts />);
});

it('keeps the bars and widths by name, wears them, and goes back in one move', async () => {
  put({ settings: { ...settings(), vertical_tabs: true, panel_width: 520, toolbar: ['lock', 'media'] } });
  await userEvent.type(screen.getByRole('textbox'), 'Ders{Enter}');
  expect(settings().saved_layouts).toMatchObject([{ name: 'Ders', vertical_tabs: true, panel_width: 520, toolbar: ['lock', 'media'] }]);
  // Nothing of pages, accounts or habits goes with it.
  expect(Object.keys(settings().saved_layouts[0]!).sort()).toEqual(['bookmarks_bar', 'compact_bar', 'density', 'group_tabs', 'name', 'panel_width', 'rail_width', 'show_status_bar', 'tab_width', 'toolbar', 'vertical_tabs']);

  put({ settings: { ...settings(), vertical_tabs: false, panel_width: 400, toolbar: [], save_history: false } });
  await userEvent.click(screen.getByRole('button', { name: 'Ders' }));
  expect(settings()).toMatchObject({ vertical_tabs: true, panel_width: 520, save_history: false });
  await act(async () => useUI.getState().offer!.run());
  expect(settings()).toMatchObject({ vertical_tabs: false, panel_width: 400, toolbar: [], save_history: false });
});

it('takes a deletion back', async () => {
  await userEvent.type(screen.getByRole('textbox'), 'Ders{Enter}');
  await userEvent.click(screen.getByRole('button', { name: '“Ders” düzenini sil' }));
  expect(settings().saved_layouts).toEqual([]);
  await act(async () => useUI.getState().offer!.run());
  expect(settings().saved_layouts).toHaveLength(1);
});
