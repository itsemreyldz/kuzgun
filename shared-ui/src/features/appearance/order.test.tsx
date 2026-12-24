import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TopBar } from '../../components/Chrome';
import { moreItems } from '../../components/MoreMenu';
import { paletteItems } from '../../components/CommandPalette';
import { openRing, RadialCommandRing } from '../../components/RadialCommandRing';
import { ACTIONS, DEFAULT_RING, DEFAULT_TOOLBAR, known, type ActionId } from '../../lib/actionList';
import { bridge } from '../../lib/bridge';
import type { Settings } from '../../lib/types';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { OrderEditor } from './OrderEditor';
import { ResetLook, Widths } from './Widths';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const wear = (over: Partial<Settings>) => useUI.setState({ vault: makeVault({ settings: { ...makeVault().data.settings, ...over } }), phase: 'unlocked', tabs: [makeTab({ id: 'a', url: 'https://a.example/' })], activeTabId: 'a' });
const saved = () => b.updateSettings.mock.lastCall![0];

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
});

describe('the commands', () => {
  it('are named once and reached from the palette, whatever else shows them', () => {
    wear({});
    const titles = paletteItems().map((i) => i.title);
    const missing = (Object.keys(ACTIONS) as ActionId[]).filter((id) => id !== 'palette' && !titles.includes(ACTIONS[id].say ?? ACTIONS[id].name));
    expect(missing).toEqual([]);
    expect(new Set(titles).size, 'no command twice').toBe(titles.length);
  });

  it('lists only what this version knows', () => {
    expect(known(['lock', 'gone_tool', 'constructor', 'clear'])).toEqual(['lock', 'clear']);
  });
});

describe('the toolbar', () => {
  it('shows the chosen buttons in order; what was taken off is in the More menu', () => {
    wear({ toolbar: ['lock', 'reading'] });
    render(<TopBar />);
    const order = screen.getAllByRole('button').map((x) => x.getAttribute('aria-label'));
    expect(order.indexOf('Kasayı kilitle')).toBeLessThan(order.indexOf('Okuma görünümü'));
    expect(screen.queryByRole('button', { name: 'Parolalar' })).toBeNull();
    expect(moreItems({ compact: false }).map((i) => i.label)).toEqual(expect.arrayContaining(['Parolalar', 'Komut paleti', 'Oturumu Temizle']));
  });

  it('opens and closes a side panel with its button', async () => {
    wear({ toolbar: ['basket'] });
    const user = userEvent.setup();
    render(<TopBar />);
    await user.click(screen.getByRole('button', { name: 'Sepet' }));
    expect(useUI.getState().panel).toBe('basket');
    await user.click(screen.getByRole('button', { name: 'Sepet' }));
    expect(useUI.getState().panel).toBeNull();
  });
});

describe('the ring', () => {
  it('offers the chosen commands, and the usual ones when too few are left', async () => {
    wear({ ring: ['history', 'downloads', 'settings', 'canvas', 'lock'] });
    const { unmount } = render(<RadialCommandRing />);
    act(() => openRing());
    expect((await screen.findAllByRole('menuitem')).map((x) => x.getAttribute('aria-label'))).toEqual(['Geçmiş', 'İndirmeler', 'Ayarlar', 'Çalışma tuvali', 'Kasayı kilitle']);
    unmount();
    wear({ ring: ['history', 'gone_tool'] });
    render(<RadialCommandRing />);
    act(() => openRing());
    expect(await screen.findAllByRole('menuitem')).toHaveLength(DEFAULT_RING.length);
  });
});

describe('ordering without a mouse', () => {
  it('moves, adds, removes and goes back to how it came', async () => {
    wear({ toolbar: [...DEFAULT_TOOLBAR] });
    const user = userEvent.setup();
    render(<OrderEditor list="toolbar" label="Araç çubuğu düğmeleri" hint="" />);
    expect(screen.queryByRole('button', { name: 'Sıfırla' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Parolalar: aşağı' }));
    expect(saved().toolbar).toEqual(['palette', 'passwords', 'clear', 'lock']);
    await user.click(screen.getByRole('button', { name: 'Oturumu Temizle: çıkar' }));
    await user.selectOptions(screen.getByRole('combobox', { name: /komut ekle/ }), 'qr');
    expect(saved().toolbar).toEqual(['palette', 'passwords', 'lock', 'qr']);
    await user.click(screen.getByRole('button', { name: 'Sıfırla' }));
    expect(saved().toolbar).toEqual([...DEFAULT_TOOLBAR]);
  });

  it('keeps at least three commands in the ring', () => {
    wear({ ring: ['history', 'downloads', 'lock'] });
    render(<OrderEditor list="ring" label="Komut halkası" hint="" />);
    for (const button of within(screen.getByRole('list')).getAllByRole('button', { name: /çıkar/ })) expect(button).toBeDisabled();
  });
});

describe('sizes and the way back', () => {
  it('resets the look and the layout only, and takes that back too', async () => {
    b.updateTheme.mockImplementation(async (theme) => makeVault({ theme }));
    wear({ tab_width: 160, vertical_tabs: true, compact_bar: false, show_status_bar: true, toolbar: ['passwords', 'lock'], save_history: false, site_rules: [] });
    const user = userEvent.setup();
    render(<><Widths /><ResetLook /></>);
    expect(screen.getByRole('slider', { name: /Sekme eni/ })).toHaveValue('160');
    await user.click(screen.getByRole('button', { name: 'Sıfırla' }));
    // The first look is the single row a new vault opens with, not the two rows of 2.x.
    expect(saved()).toMatchObject({ tab_width: 208, vertical_tabs: false, compact_bar: true, show_status_bar: false, toolbar: ['lock'], save_history: false });
    act(() => useUI.getState().offer!.run());
    expect(saved()).toMatchObject({ tab_width: 160, vertical_tabs: true });
  });
});
