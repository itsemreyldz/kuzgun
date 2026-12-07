import { act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTab, resetUIForTests, useUI, wholeSession } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import { paletteItems } from './CommandPalette';
import type { Tab } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const ui = () => useUI.getState();
const tab = (id: string, over: Partial<Tab> = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });
const urls = () => ui().tabs.map((t) => t.url);

function unlocked(tabs: Tab[]) {
  useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('work spaces', () => {
  it('keep their own tabs and unload the ones left behind', () => {
    unlocked([tab('a'), tab('b')]);
    act(() => ui().selectTab('b'));
    act(() => ui().switchSpace('work'));
    expect(ui().space).toBe('work');
    expect(urls()).toEqual(['']);
    expect(ui().parked.daily?.tabs.every((t) => t.asleep)).toBe(true);

    act(() => void ui().newTab({ url: 'https://is.example/' }));
    act(() => ui().switchSpace('daily'));
    expect(urls()).toEqual(['https://a.example/', 'https://b.example/']);
    // The tab that was open loads again; the other one stays unloaded.
    expect(ui().activeTabId).toBe('b');
    expect(ui().tabs.map((t) => t.asleep)).toEqual([true, false]);
    // The empty start tab of the work space was not kept.
    expect(ui().parked.work?.tabs.map((t) => t.url)).toEqual(['https://is.example/']);
  });

  it('save every space, so a restart loses none of them', () => {
    unlocked([tab('a')]);
    act(() => ui().switchSpace('research'));
    act(() => void ui().newTab({ url: 'https://borsa.example/' }));
    expect(wholeSession(ui()).map((t) => [t.url, t.space])).toEqual([
      ['https://borsa.example/', 'research'],
      ['https://a.example/', undefined],
    ]);

    act(() => useUI.setState({ space: 'daily', parked: {}, tabs: [makeTab({ id: 'x' })], activeTabId: 'x', restore: [
      { url: 'https://a.example/', title: 'A', pinned: false, tag: null },
      { url: 'https://borsa.example/', title: 'B', pinned: false, tag: null, space: 'research' },
    ] }));
    act(() => ui().restoreSession());
    expect(urls()).toEqual(['https://a.example/']);
    expect(ui().parked.research?.tabs.map((t) => t.url)).toEqual(['https://borsa.example/']);
  });

  it('open only private tabs in the ghost window and forget them on leaving', () => {
    unlocked([tab('a')]);
    act(() => ui().switchSpace('ghost'));
    act(() => void ui().newTab({ url: 'https://gizli.example/' }));
    expect(ui().tabs.every((t) => t.isPrivate)).toBe(true);
    expect(wholeSession(ui()).map((t) => t.url)).toEqual(['https://a.example/']);
    act(() => ui().switchSpace('daily'));
    expect(ui().parked.ghost).toBeUndefined();
    act(() => ui().switchSpace('ghost'));
    expect(urls()).toEqual(['']);
  });

  it('bring a space forward when one of its countdowns ends', () => {
    unlocked([tab('a')]);
    act(() => useUI.setState({ tabs: [tab('a', { alarmAt: Date.now() - 1 })] }));
    act(() => ui().switchSpace('game'));
    act(() => ui().fireAlarms());
    expect([ui().space, ui().activeTabId, ui().tabs[0]!.alarmAt]).toEqual(['daily', 'a', null]);
  });

  it('close with the vault and are reachable from the palette', async () => {
    unlocked([tab('a')]);
    const names = paletteItems().map((i) => i.title);
    expect(names).toContain('Çalışma alanına geç: İş / Geliştirme');
    expect(names).not.toContain('Çalışma alanına geç: Günlük');
    act(() => ui().switchSpace('work'));
    await act(() => ui().lock());
    expect([ui().space, ui().parked]).toEqual(['daily', {}]);
  });
});
