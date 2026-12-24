import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { panes } from '../lib/panes';
import { makeTab, resetUIForTests, useUI } from '.';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const A = 'https://a.test/';
const B = 'https://b.test/';
const at = () => useUI.getState().tabs[0]!.url;
const hear = (url: string) => useUI.getState().applyPaneEvent({ kind: 'location', id: 'a', url });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  vi.mocked(bridge.shieldCheck).mockResolvedValue({ action: 'allow' });
  useUI.setState({ phase: 'unlocked', vault: makeVault({}), activeTabId: 'a', tabs: [makeTab({ id: 'a', url: A })] });
  panes.setTabs([]);
});

describe('an address entered while its page is still being opened', () => {
  it('is not taken back by late news of the address before it', async () => {
    await useUI.getState().navigate('a', B);
    hear(A);
    expect(at()).toBe(B);
  });

  it('still follows the new page, wherever it leads, the old address included', async () => {
    await useUI.getState().navigate('a', B);
    hear(B);
    hear(A);
    expect(at()).toBe(A);
    await useUI.getState().navigate('a', B);
    hear('https://c.test/');
    expect(at()).toBe('https://c.test/');
  });

  it('listens to every news again once the shell has the new address', async () => {
    await useUI.getState().navigate('a', B);
    panes.setTabs([{ id: 'a', url: B, isPrivate: false }]);
    await vi.waitFor(() => expect(vi.mocked(bridge.panesSync).mock.calls.some(([specs]) => specs[0]?.url === B)).toBe(true));
    await new Promise((done) => setTimeout(done, 5));
    hear(A);
    expect(at()).toBe(A);
  });
});
