import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetUIForTests, useUI } from '.';
import { bridgeModule, resetBridgeMock } from '../test/bridgeMock';
import { makeVault } from '../test/vaultFixture';
import { makeTab } from './model';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = bridgeModule.bridge as Record<string, ReturnType<typeof vi.fn>>;
const ui = () => useUI.getState();
const tab = (id: string, over: object = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });
beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.capsuleSave!.mockResolvedValue([]);
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [tab('dış'), tab('bir', { group: 'Tez' }), tab('iki', { group: 'Tez' }), tab('gizli', { group: 'Tez', isPrivate: true })], activeTabId: 'iki' });
});

it('keeps a group in its order, without private pages, and closes only what was kept', async () => {
  await ui().archiveGroup('Tez');
  const [name, version] = b.capsuleSave!.mock.calls[0]!;
  expect(name).toBe('Tez');
  expect(version).toMatchObject({ active: 1, tabs: [{ url: 'https://bir.example/', group: 'Tez' }, { url: 'https://iki.example/', group: 'Tez' }] });
  expect(ui().tabs.map((t) => t.title)).toEqual(['dış', 'gizli']);
  expect(ui().toast).toBe('“Tez” grubu Kayıtlı oturumlar’da; 2 sekme kapandı.');
  await ui().offer!.run();
  expect(ui().tabs.filter((t) => t.group === 'Tez' && !t.isPrivate).map((t) => t.title)).toEqual(['bir', 'iki']);
});

it('closes nothing when the vault did not take it', async () => {
  b.capsuleSave!.mockRejectedValue({ code: 'internal', message: 'disk full' });
  await ui().archiveGroup('Tez');
  expect(ui().tabs).toHaveLength(4);
});

it('puts tabs that were closed together back where each stood', async () => {
  useUI.setState({ tabs: ['1', '2', '3', '4', '5'].map((id) => tab(id)), activeTabId: '3' });
  ui().closeTabs(['1', '2', '4', '5']);
  expect(ui().tabs.map((t) => t.title)).toEqual(['3']);
  await ui().offer!.run();
  expect(ui().tabs.map((t) => t.title)).toEqual(['1', '2', '3', '4', '5']);
  // Asleep: a step back does not load four pages at once.
  expect(ui().tabs.filter((t) => t.asleep)).toHaveLength(4);
  ui().closeTab(ui().tabs[0]!.id);
  ui().reopenTab();
  expect(ui().tabs[0]!.url).toBe('https://1.example/');
});

describe('the lock', () => {
  it('takes the last message and its way back along', async () => {
    const run = vi.fn();
    useUI.setState({ copied: 'https://a.example/' });
    useUI.getState().showToast('“Banka” sekmesi kapatıldı.', { label: 'Geri al', run });
    await useUI.getState().lock();
    expect(useUI.getState()).toMatchObject({ phase: 'locked', toast: null, offer: null, copied: null });
  });
});
