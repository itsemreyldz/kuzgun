import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SyncDrawer from '../../components/SyncDrawer';
import { bridge } from '../../lib/bridge';
import { buildSpecs, panes } from '../../lib/panes';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const page = 'file:///C:/Belgeler/rapor.pdf';
const urls = () => useUI.getState().tabs.map((t) => t.url);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a', url: 'https://a.example/' })], activeTabId: 'a' });
});

describe('an address that became a download', () => {
  const kept = (mark: number) => useUI.getState().applyPaneEvent({ kind: 'kept', id: 'a', url: 'https://a.example/', mark });
  const tab = () => useUI.getState().tabs[0]!;

  it('changes the address and the mark of its tab in one step', () => {
    useUI.setState({ tabs: [makeTab({ id: 'a', url: 'https://a.example/file' })] });
    const seen: [string, number | undefined][] = [];
    const stop = useUI.subscribe((s) => seen.push([s.tabs[0]!.url, s.tabs[0]!.kept]));
    kept(3);
    stop();
    // No state in between: the old address never goes out with the new mark.
    expect(seen.filter(([url, mark]) => mark === 3 && url !== 'https://a.example/')).toEqual([]);
    expect([tab().url, tab().kept]).toEqual(['https://a.example/', 3]);
  });

  it('is noted even behind the panic screen, or later addresses would be ignored', () => {
    useUI.setState({ ghost: true });
    kept(4);
    expect(tab().kept).toBe(4);
  });

  it('is sent to the shell with the tab', () => {
    panes.reset();
    panes.setTabs([
      { id: 'a', url: 'https://a.example/', isPrivate: false, kept: 5 },
      { id: 'b', url: 'https://b.example/', isPrivate: false },
    ]);
    expect(buildSpecs()[0]!.kept).toBe(5);
    expect(buildSpecs()[1]).not.toHaveProperty('kept');
    panes.reset();
  });
});

describe('files handed over by the system', () => {
  it('shows a page file in a tab of its own, as it is', async () => {
    vi.mocked(bridge).takeOpened.mockResolvedValue([{ kind: 'page', url: page }]);
    await useUI.getState().openHanded();
    expect(urls()).toEqual(['https://a.example/', page]);
  });

  it('takes the place of the blank start tab', async () => {
    useUI.setState({ tabs: [makeTab({ id: 'a' })] });
    vi.mocked(bridge).takeOpened.mockResolvedValue([{ kind: 'page', url: page }]);
    await useUI.getState().openHanded();
    expect(urls()).toEqual([page]);
  });

  it('leaves them waiting while the vault is locked or the panic screen is up', async () => {
    for (const state of [{ phase: 'locked' as const }, { ghost: true }]) {
      useUI.setState({ phase: 'unlocked', ghost: false, ...state });
      await useUI.getState().openHanded();
    }
    expect(bridge.takeOpened).not.toHaveBeenCalled();
  });

  it('says why a link to another file on the disk did nothing', () => {
    useUI.getState().applyPaneEvent({ kind: 'local_link', id: 'a' });
    expect(useUI.getState().toast).toBe('Yalnız sizin açtığınız dosya gösterilir; bağlantıdaki dosya açılmadı.');
    expect(urls()).toEqual(['https://a.example/']);
  });

  it('opens the import panel with a handed package chosen', async () => {
    vi.mocked(bridge).takeOpened.mockResolvedValue([{ kind: 'package', path: 'C:\\Belgeler\\yedek.kuzgun-vault' }]);
    await useUI.getState().openHanded();
    expect(useUI.getState().panel).toBe('sync');
    render(<SyncDrawer />);
    expect(await screen.findByText('C:\\Belgeler\\yedek.kuzgun-vault')).toBeInTheDocument();
    expect(useUI.getState().syncFile).toBeNull();
  });
});
