import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { LAYOUTS, plainLykia } from '../../lib/layouts';
import { resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { isPlain, PlainLykia } from './PlainLykia';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const base = makeVault().data.settings;
const classic = { ...base, show_status_bar: true, compact_bar: false, toolbar: ['passwords', 'palette', 'clear', 'lock'], search_cockpit: false };
const withSettings = (settings: typeof base) => useUI.setState({ phase: 'unlocked', vault: makeVault({ settings }) });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  vi.mocked(bridge.updateSettings).mockImplementation(async (settings) => makeVault({ settings }));
});

describe('the plain arrangement', () => {
  it('is the first one offered and touches only the bars', () => {
    expect(LAYOUTS[0]!.id).toBe('lykia');
    const next = plainLykia(classic);
    expect(isPlain(classic)).toBe(false);
    expect(isPlain(next)).toBe(true);
    expect(next.search_cockpit).toBe(false);
    expect(next.toolbar).toEqual(['lock']);
  });

  it('waits to be asked, can be taken back, and is not offered to who has it', async () => {
    withSettings(classic);
    render(<PlainLykia />);
    expect(bridge.updateSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sade Lykia düzenini uygula' }));
    await waitFor(() => expect(useUI.getState().toast).toBe('Sade Lykia düzenine geçildi.'));
    expect(screen.queryByRole('button', { name: 'Sade Lykia düzenini uygula' })).toBeNull();
    await act(async () => useUI.getState().offer?.run());
    await waitFor(() => expect(useUI.getState().vault!.data.settings).toEqual(classic));
  });
});
