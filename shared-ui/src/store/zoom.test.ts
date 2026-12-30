import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import { makeTab, resetUIForTests, useUI } from '.';
import { memo } from './memo';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const sized = (id: string, percent: number, chosen = true) => useUI.getState().applyPaneEvent({ kind: 'zoom', id, percent, chosen });

beforeEach(() => {
  vi.useFakeTimers();
  resetUIForTests();
  resetBridgeMock();
  b.siteZoomKeep.mockResolvedValue(makeVault());
  useUI.setState({
    phase: 'unlocked',
    vault: makeVault(),
    tabs: [makeTab({ id: 'a', url: 'https://a.example/x' }), makeTab({ id: 'p', url: 'https://p.example/', isPrivate: true }), { ...makeTab({ id: 't', url: 'https://t.example/' }), tunnel: 'ev' }],
    activeTabId: 'a',
  });
});
afterEach(() => vi.useRealTimers());

describe('the size of a site', () => {
  it('is written once, where the wheel stopped', async () => {
    [110, 125, 150].forEach((p) => sized('a', p));
    await vi.advanceTimersByTimeAsync(1000);
    expect(b.siteZoomKeep.mock.calls).toEqual([['https://a.example/x', 150]]);
    expect(useUI.getState().tabs[0]!.zoom).toBe(150);
  });

  it('is not written again when it was only remembered', async () => {
    sized('a', 150, false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(b.siteZoomKeep).not.toHaveBeenCalled();
  });

  it('of a private or tunnelled page, or when it is not wanted, stays out of the vault', async () => {
    sized('p', 150);
    sized('t', 150);
    await vi.advanceTimersByTimeAsync(1000);
    const vault = useUI.getState().vault!;
    useUI.setState({ vault: { ...vault, data: { ...vault.data, settings: { ...vault.data.settings, zoom_memory: false } } } });
    sized('a', 150);
    await vi.advanceTimersByTimeAsync(1000);
    expect(b.siteZoomKeep).not.toHaveBeenCalled();
  });

  it('is never written into a vault that was opened after a lock', async () => {
    sized('a', 150);
    memo.vaultEpoch += 1;
    await vi.advanceTimersByTimeAsync(1000);
    expect(b.siteZoomKeep).not.toHaveBeenCalled();
  });
});
