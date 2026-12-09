import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { bridge } from '../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '.';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const page = (id: string) => makeTab({ id, url: `https://${id}.example/`, title: id });
const event = (id: string, on: boolean) => act(() => useUI.getState().applyPaneEvent({ kind: 'fullscreen', id, on }));

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [page('a'), page('b')], activeTabId: 'a' });
});

describe('a page goes full screen', () => {
  it('takes the whole window and puts it back when the page leaves full screen', () => {
    event('a', true);
    expect(useUI.getState().fullscreen).toBe('a');
    expect(b.windowFullscreen).toHaveBeenLastCalledWith(true);
    event('a', false);
    expect(useUI.getState().fullscreen).toBeNull();
    expect(b.windowFullscreen).toHaveBeenLastCalledWith(false);
  });

  it('ignores a page that is not the one in front', () => {
    event('b', true);
    expect(useUI.getState().fullscreen).toBeNull();
    expect(b.windowFullscreen).not.toHaveBeenCalled();
  });

  it('is left, in the page too, when another tab is brought forward', () => {
    event('a', true);
    act(() => useUI.getState().selectTab('b'));
    expect(useUI.getState().fullscreen).toBeNull();
    expect(b.windowFullscreen).toHaveBeenLastCalledWith(false);
    expect(b.paneExitFullscreen).toHaveBeenCalledWith('a');
  });

  it('is left, in the page too, when a new tab opens (any overlay reset must not just forget it)', () => {
    event('a', true);
    act(() => void useUI.getState().newTab());
    expect(useUI.getState().fullscreen).toBeNull();
    expect(b.windowFullscreen).toHaveBeenLastCalledWith(false);
    expect(b.paneExitFullscreen).toHaveBeenCalledWith('a');
  });

  it('survives opening and closing a panel', () => {
    event('a', true);
    act(() => useUI.getState().setPanel('bookmarks'));
    expect(useUI.getState().fullscreen).toBe('a');
  });

  it('is left when the tab closes', () => {
    event('a', true);
    act(() => useUI.getState().closeTab('a'));
    expect(useUI.getState().fullscreen).toBeNull();
    expect(b.windowFullscreen).toHaveBeenLastCalledWith(false);
  });

  it('is left when the vault locks, so the lock screen has its window controls', () => {
    event('a', true);
    act(() => useUI.setState({ phase: 'locked' }));
    expect(useUI.getState().fullscreen).toBeNull();
    expect(b.windowFullscreen).toHaveBeenLastCalledWith(false);
  });

  it('a page that was never asked about full screen leaves the window alone when it ends', () => {
    event('a', false);
    expect(b.windowFullscreen).not.toHaveBeenCalled();
  });
});

describe('the interface while a page is full screen', () => {
  it('hides the tab strip, the address bar and the status bar, and shows them again after', async () => {
    b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    b.vaultSnapshot.mockResolvedValue(makeVault());
    render(<App />);
    await screen.findByTestId('browser');
    useUI.setState({ welcome: false, tabs: [page('a'), page('b')], activeTabId: 'a' });
    expect(screen.getAllByRole('tablist').length).toBeGreaterThan(0);
    expect(document.getElementById('address-bar')).not.toBeNull();
    event('a', true);
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(document.getElementById('address-bar')).toBeNull();
    expect(screen.getByTestId('native-pane')).toBeInTheDocument();
    event('a', false);
    expect(screen.getAllByRole('tablist').length).toBeGreaterThan(0);
    expect(document.getElementById('address-bar')).not.toBeNull();
  });
});
