import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { buildSpecs, panes } from '../lib/panes';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import SmallApp from './SmallApp';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const LINK = 'https://a.example/x?y=1';
const vault = (over: Record<string, unknown> = {}) => {
  const v = makeVault();
  return { ...v, data: { ...v.data, settings: { ...v.data.settings, mini_links: true, ...over } } };
};
const urls = () => ui().tabs.map((t) => t.url);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  useUI.setState({ phase: 'unlocked', vault: vault(), tabs: [makeTab({ id: 'a', url: 'https://home.example/' })], activeTabId: 'a' });
});

describe('a link from another program', () => {
  it('opens in the small window only when that was chosen', async () => {
    b.takeOpened.mockResolvedValue([{ kind: 'link', url: LINK }]);
    await ui().openHanded();
    expect(ui().small?.url).toBe(LINK);
    expect(b.smallWindowOpen).toHaveBeenCalledWith(ui().small!.id, { url: LINK, title: 'a.example', failed: false });
    expect(urls()).toEqual(['https://home.example/']);
    ui().closeSmall();
    useUI.setState({ vault: vault({ mini_links: false }) });
    await ui().openHanded();
    expect(ui().small).toBeNull();
    expect(urls()).toEqual(['https://home.example/', LINK]);
  });

  it('becomes a tab with the same page, in front', async () => {
    await ui().openSmall(LINK);
    const { id } = ui().small!;
    ui().applyPaneEvent({ kind: 'title', id, title: 'Yazı' });
    ui().fromSmall({ action: 'keep', page: id });
    await vi.waitFor(() => expect(ui().small).toBeNull());
    expect(b.smallWindowHome).toHaveBeenCalledWith(id, false);
    expect([ui().activeTabId, ui().tabs.at(-1)!.title]).toEqual([id, 'Yazı']);
  });

  it('is kept as a quiet tab when the next one comes', async () => {
    await ui().openSmall(LINK);
    const first = ui().small!.id;
    await ui().openSmall('https://b.example/');
    expect(b.smallWindowHome).toHaveBeenCalledWith(first, true);
    expect([ui().small?.url, ui().activeTabId, urls().includes(LINK)]).toEqual(['https://b.example/', 'a', true]);
  });

  it('goes where its site rule says, in the main window', async () => {
    useUI.setState({ vault: vault({ site_rules: [{ host: 'a.example', subdomains: false, space: 'work', container: '', enabled: true }] }) });
    await ui().openSmall(LINK);
    expect([ui().small, ui().space]).toEqual([null, 'work']);
    expect(b.smallWindowOpen).not.toHaveBeenCalled();
    expect(b.mainWindowForward).toHaveBeenCalled();
  });

  it('never becomes anything but a web page', async () => {
    for (const url of ['javascript:alert(1)', 'file:///C:/x.html', 'kuzgun://settings']) await ui().openSmall(url);
    expect(ui().small).toBeNull();
  });
});

describe('the page in the small window', () => {
  beforeEach(() => ui().openSmall(LINK));

  it('is not covered by what covers the pages of the main window', () => {
    const { id } = ui().small!;
    panes.setTabs([{ id: 'a', url: 'https://home.example/', isPrivate: false }, { id, url: LINK, isPrivate: false }]);
    panes.setRect('a', { x: 0, y: 0, w: 5, h: 5 });
    const release = panes.cover('modal');
    const rects = Object.fromEntries(buildSpecs().map((s) => [s.id, s.rect]));
    expect([rects.a, !!rects[id]]).toEqual([null, true]);
    release();
  });

  it('keeps its keys and its news to itself', () => {
    const { id } = ui().small!;
    ui().applyPaneEvent({ kind: 'shortcut', id, action: 'new_tab' });
    ui().applyPaneEvent({ kind: 'open_tab', id, url: 'https://c.example/' });
    expect([urls().length, ui().small?.url]).toEqual([1, 'https://c.example/']);
    expect(b.smallWindowShow).toHaveBeenLastCalledWith(id, { url: 'https://c.example/', title: 'c.example', failed: false });
    ui().applyPaneEvent({ kind: 'shortcut', id, action: 'close_tab' });
    expect([ui().small, urls().length]).toEqual([null, 1]);
    expect(b.smallWindowClose).toHaveBeenCalled();
  });

  it('goes with the lock and the panic screen', () => {
    useUI.setState({ ghost: true });
    expect(ui().small).toBeNull();
  });
});

describe('the frame of the small window', () => {
  it('names the site, reports what was pressed and follows the page', async () => {
    b.smallContext.mockResolvedValue({ view: { url: LINK, title: 'X', failed: false }, lang: 'tr', theme: null });
    render(<SmallApp />);
    expect((await screen.findByTestId('small-address')).textContent).toBe('a.example/x?y=1');
    fireEvent.click(screen.getByRole('button', { name: 'Ana pencereye taşı' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(b.smallAct.mock.calls).toEqual([['keep'], ['close']]);
    act(() => window.__kzSmall!({ url: 'http://b.example/', title: 'B', failed: true }));
    expect(screen.getByLabelText('Şifresiz bağlantı')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('açılamadı');
  });
});
