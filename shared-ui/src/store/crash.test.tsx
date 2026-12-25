import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorPage } from '../components/ErrorPage';
import { bridge } from '../lib/bridge';
import { isLive, makeTab, resetUIForTests, useUI } from '.';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const page = (id: string) => makeTab({ id, url: `https://${id}.example/`, title: id });
const crash = (id: string, frozen: boolean) => act(() => useUI.getState().applyPaneEvent({ kind: 'crashed', id, frozen }));
const tab = (id: string) => useUI.getState().tabs.find((t) => t.id === id)!;

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [page('a'), page('b')], activeTabId: 'a' });
});

describe('one page process fails', () => {
  it('marks only that tab, and the others stay as they were', () => {
    crash('b', false);
    expect(tab('b').error?.code).toBe('crashed');
    expect(tab('a').error).toBeNull();
    expect(useUI.getState().activeTabId).toBe('a');
  });

  it('tells a page that stopped answering from one that is gone', () => {
    crash('a', true);
    expect(tab('a').error?.code).toBe('frozen');
  });

  it('keeps the address, so reloading brings the same page back', () => {
    crash('a', false);
    expect(tab('a').error?.url).toBe('https://a.example/');
    expect(isLive(tab('a'))).toBe(true);
  });

  it('a late "loaded" from the dead page does not clear the notice', () => {
    crash('a', false);
    act(() => useUI.getState().applyPaneEvent({ kind: 'loaded', id: 'a' }));
    expect(tab('a').error?.code).toBe('crashed');
  });

  it('reloads the page when the user asks, and the notice goes', async () => {
    crash('a', false);
    await act(() => useUI.getState().pageAction('reload'));
    expect(tab('a').error).toBeNull();
    expect(b.paneHistory).toHaveBeenCalledWith('a', 'reload');
  });
});

describe('the engine of one account ends', () => {
  it('gives the page up, and trying again makes another one instead of reloading a dead one', async () => {
    act(() => useUI.getState().applyPaneEvent({ kind: 'crashed', id: 'a', frozen: false, gone: true }));
    expect(tab('a').error?.code).toBe('crashed');
    expect([isLive(tab('a')), isLive(tab('b'))]).toEqual([false, true]);
    await act(() => useUI.getState().pageAction('reload'));
    expect([tab('a').error, isLive(tab('a')), tab('a').url]).toEqual([null, true, 'https://a.example/']);
    expect(b.paneHistory).not.toHaveBeenCalled();
  });
});

describe('a page that stopped answering', () => {
  it('offers to end it, and the page is loaded again when its process has gone', async () => {
    crash('a', true);
    render(<ErrorPage tab={tab('a')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sayfayı sonlandır ve yeniden yükle' }));
    expect(b.paneEndRenderer).toHaveBeenCalledWith('a');
    // The engine reports the end of the process; that is the moment to load again.
    crash('a', false);
    expect(tab('a').error).toBeNull();
    expect(b.paneHistory).toHaveBeenCalledWith('a', 'reload');
  });

  it('lets the user wait: the notice goes and the page stays as it is', async () => {
    crash('a', true);
    render(<ErrorPage tab={tab('a')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Beklemeye devam et' }));
    expect(tab('a').error).toBeNull();
    expect(b.paneEndRenderer).not.toHaveBeenCalled();
  });

  it('a crashed page offers only reloading', () => {
    crash('a', false);
    render(<ErrorPage tab={tab('a')} />);
    expect(screen.getByRole('button', { name: 'Yeniden dene' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sayfayı sonlandır ve yeniden yükle' })).toBeNull();
  });

  it('a notice of a tab that closed leaves nothing behind', () => {
    crash('a', true);
    act(() => useUI.getState().closeTab('a'));
    crash('a', false);
    expect(useUI.getState().tabs.some((t) => t.id === 'a')).toBe(false);
  });
});
