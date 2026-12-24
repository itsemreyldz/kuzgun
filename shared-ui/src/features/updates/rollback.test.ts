import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
  useUI.setState({ phase: 'unlocked', vault: makeVault() });
});

describe('going back a version', () => {
  it('stays in the browser when nothing was touched', async () => {
    b.appRollback.mockRejectedValue({ code: 'no_update', message: 'x' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    await useUI.getState().rollback('2.0.0');
    expect(useUI.getState().phase).toBe('unlocked');
    expect(useUI.getState().error ?? useUI.getState().toast).toBeTruthy();
  });

  it('shows the lock screen when the shell had already locked the vault', async () => {
    b.appRollback.mockRejectedValue({ code: 'update', message: 'x' });
    b.vaultSnapshot.mockResolvedValue(null);
    await useUI.getState().rollback('2.0.0');
    expect(useUI.getState().phase).toBe('locked');
  });
});
