import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ShieldPopover } from '../../components/ShieldPopover';
import { bridge } from '../../lib/bridge';
import { coveredBy } from '../../lib/site';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const SWITCH = 'Sekme kapanınca bu sitenin çerez ve yerel verilerini otomatik sil';
const tabs = [
  makeTab({ id: 'a', url: 'https://www.shop.example/' }),
  makeTab({ id: 'b', url: 'https://news.test/' }),
  makeTab({ id: 'p', url: 'https://secret.test/', isPrivate: true }),
  makeTab({ id: 'w', url: 'https://work.test/' }),
];
tabs[3]!.container = 'work';

const open = (shred_sites: string[]) =>
  useUI.setState({ phase: 'unlocked', vault: makeVault({ shred_sites }), tabs: tabs.map((t) => ({ ...t })), activeTabId: 'a' });
const calls = () => vi.mocked(bridge.siteShred).mock.calls;

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('wiping a site when its tab closes', () => {
  it('tells the shell where the tab had been and what is still open beside it', () => {
    open(['shop.example']);
    useUI.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === 'a' ? { ...t, url: 'https://elsewhere.test/x' } : t)) }));
    useUI.getState().closeTab('a');
    expect(calls()).toEqual([
      ['a', ['https://www.shop.example/', 'https://elsewhere.test/x'], ['https://news.test/'], ''],
    ]);
  });

  it('asks nothing when no site was chosen, or for a private tab', () => {
    open([]);
    useUI.getState().closeTab('a');
    open(['secret.test']);
    useUI.getState().closeTab('p');
    expect(calls()).toEqual([]);
  });

  it('is switched on and off in the shield card, for the host the page is on', () => {
    expect([coveredBy(['shop.example'], 'https://m.shop.example/'), coveredBy(['shop.example'], 'https://notshop.example/')]).toEqual([true, false]);
    open([]);
    const view = render(<ShieldPopover />);
    fireEvent.click(screen.getByRole('button', { name: 'Site verisi' }));
    const box = screen.getByRole('switch', { name: SWITCH });
    expect(box.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(box);
    expect(bridge.siteShredSet).toHaveBeenCalledWith('https://www.shop.example/', true);
    view.unmount();
    open(['shop.example']);
    render(<ShieldPopover />);
    fireEvent.click(screen.getByRole('button', { name: 'Site verisi' }));
    expect(screen.getByRole('switch', { name: SWITCH }).getAttribute('aria-checked')).toBe('true');
  });
});
