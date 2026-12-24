import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TabStrip } from '../../components/TabStrip';
import type { Tab } from '../../lib/types';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const ui = () => useUI.getState();
const ids = () => ui().tabs.map((t) => t.id);
const tab = (id: string) => document.querySelector<HTMLElement>(`[data-tab="${id}"]`)!;
const marked = () => [...document.querySelectorAll('[data-marked] [data-tab]')].map((e) => (e as HTMLElement).dataset.tab);
const open = (over: Record<string, Partial<Tab>> = {}) => {
  useUI.setState({
    phase: 'unlocked',
    vault: makeVault(),
    tabs: ['a', 'b', 'c', 'd', 'e'].map((id) => makeTab({ id, title: id, url: `https://${id}.example/`, ...over[id] })),
    activeTabId: 'b',
  });
  render(<TabStrip />);
};

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('several tabs at once', () => {
  it('takes a range or single tabs without opening them, and lets go with a plain press or Escape', () => {
    open();
    fireEvent.click(tab('d'), { shiftKey: true });
    expect(marked()).toEqual(['b', 'c', 'd']);
    fireEvent.click(tab('c'), { ctrlKey: true });
    expect(marked()).toEqual(['b', 'd']);
    expect(ui().activeTabId).toBe('b');
    expect(tab('d')).toHaveAccessibleName('d, seçime eklendi');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(marked()).toEqual([]);
    fireEvent.click(tab('d'), { ctrlKey: true });
    fireEvent.click(tab('e'));
    expect(marked()).toEqual([]);
    expect(ui().activeTabId).toBe('e');
  });

  it('closes only the chosen ones: a pinned tab stays, and one step brings them back', async () => {
    open({ a: { pinned: true }, d: { asleep: true } });
    const user = userEvent.setup();
    fireEvent.click(tab('a'), { ctrlKey: true });
    fireEvent.click(tab('c'), { ctrlKey: true });
    expect(marked()).toEqual(['a', 'b', 'c']);
    fireEvent.contextMenu(tab('c'));
    await user.click(await screen.findByRole('menuitem', { name: /^2 sekmeyi kapat/ }));
    expect(ids()).toEqual(['a', 'd', 'e']);
    expect(marked()).toEqual([]);
    ui().offer!.run();
    expect(ui().tabs.map((t) => t.url).sort()).toEqual(['a', 'b', 'c', 'd', 'e'].map((id) => `https://${id}.example/`));
    // Back on the page the user was on; the others rest until they are chosen, under their own names.
    expect(ui().tabs.find((t) => t.id === ui().activeTabId)!.url).toBe('https://b.example/');
    expect(ui().tabs.find((t) => t.url === 'https://c.example/')).toMatchObject({ asleep: true, title: 'c' });
  });

  it('does not wake a sleeping tab that is about to close', () => {
    open({ c: { asleep: true }, d: { asleep: true } });
    const seen: (string | null)[] = [];
    const stop = useUI.subscribe((s) => seen.push(s.activeTabId));
    ui().closeTabs(['b', 'c', 'd']);
    stop();
    expect(ids()).toEqual(['a', 'e']);
    expect(ui().activeTabId).toBe('e');
    expect(seen).not.toContain('c');
    expect(seen).not.toContain('d');
  });

  it('is about one tab alone when the menu is asked for outside the choice, and forgets closed tabs', async () => {
    open();
    fireEvent.click(tab('c'), { ctrlKey: true });
    fireEvent.contextMenu(tab('e'));
    expect(await screen.findByRole('menuitem', { name: 'Diğer sekmeleri kapat' })).toBeInTheDocument();
    expect(marked()).toEqual([]);
  });

  it('is reached with the keyboard: Shift with an arrow, Ctrl+Space', () => {
    open();
    fireEvent.keyDown(tab('b'), { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(tab('c'), { key: 'ArrowRight', shiftKey: true });
    expect(marked()).toEqual(['b', 'c', 'd']);
    fireEvent.keyDown(tab('d'), { key: ' ', ctrlKey: true });
    expect(marked()).toEqual(['b', 'c']);
  });

  it('spares the tabs an ambient mode keeps out of sight', () => {
    open({ e: { url: 'https://www.youtube.com/watch?v=1' } });
    useUI.setState({ ambient: 'work' as never });
    ui().closeOtherTabs('b');
    expect(ids()).toEqual(['b', 'e']);
  });
});
