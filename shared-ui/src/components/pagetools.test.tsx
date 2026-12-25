import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PageToolsDrawer from './PageToolsDrawer';
import { ErrorPage } from './ErrorPage';
import { bridge } from '../lib/bridge';
import { shortcutFor } from '../lib/shortcuts';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { SitePrefs, Tab, VaultData } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const tab = (id: string, over: Partial<Tab> = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });
const prefs = (over: Partial<SitePrefs> = {}): SitePrefs => ({ host: 'a.example', hidden: [], font_scale: 0, font: '', video_speed: 0, video_quality: '', focus: false, dark: false, css: '', js: '', ...over });

function unlocked(tabs: Tab[], data: Partial<VaultData> = {}) {
  useUI.setState({ vault: makeVault(data), phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.sitePrefs.mockResolvedValue(prefs());
  b.sitePrefsSet.mockResolvedValue(makeVault());
  b.focusReady.mockResolvedValue(false);
});

describe('closed tabs', () => {
  it('come back with Ctrl+Shift+T, newest first, never a private one', () => {
    expect(shortcutFor({ key: 'T', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false })).toBe('reopen_tab');
    unlocked([tab('a'), tab('b'), tab('p', { isPrivate: true }), tab('c')]);
    ui().closeTab('b');
    ui().closeTab('p');
    ui().runShortcut('reopen_tab');
    expect(ui().tabs.map((t) => t.url)).toEqual(['https://a.example/', 'https://b.example/', 'https://c.example/']);
    ui().runShortcut('reopen_tab');
    expect(ui().toast).toBe('Geri açılacak bir sekme yok.');
  });
});

describe('what pages report', () => {
  it('puts half-written text back and marks new paragraphs after a load', async () => {
    unlocked([tab('a'), tab('p', { isPrivate: true })]);
    b.paneFormRestore.mockResolvedValue(2);
    ui().applyPaneEvent({ kind: 'loaded', id: 'a' });
    expect(b.paneFormRestore).toHaveBeenCalledWith('a', 'https://a.example/');
    expect(b.pageChanges).toHaveBeenCalledWith('a', 'https://a.example/');
    await waitFor(() => expect(ui().toast).toBe('Yarım kalan yazınız geri getirildi.'));
    b.paneFormRestore.mockClear();
    ui().applyPaneEvent({ kind: 'loaded', id: 'p' });
    expect(b.paneFormRestore).not.toHaveBeenCalled();
  });

  it('follows gestures, previews links and warns about a swapped address', () => {
    unlocked([tab('a'), tab('b')]);
    ui().applyPaneEvent({ kind: 'gesture', id: 'a', gesture: 'back' });
    expect(b.paneHistory).toHaveBeenCalledWith('a', 'back');
    ui().applyPaneEvent({ kind: 'peek', id: 'a', url: 'https://x.example/', x: 3, y: 4 });
    expect(b.linkPreview).toHaveBeenCalledWith('a', 'https://x.example/', 3, 4);
    ui().applyPaneEvent({ kind: 'swapped', id: 'a', address: 'TR33', held: true });
    expect(ui().toast).toContain('geri kondu');
    // The other program won: nobody is told that the right address is back.
    ui().applyPaneEvent({ kind: 'swapped', id: 'a', address: 'TR33', held: false });
    expect(ui().toast).toContain('Yapıştırmayın');
    ui().applyPaneEvent({ kind: 'gesture', id: 'b', gesture: 'close' });
    expect(ui().tabs.map((t) => t.id)).toEqual(['a']);
  });

  it('stores a hidden element for the site, but not from a private tab', async () => {
    unlocked([tab('a'), tab('p', { isPrivate: true })]);
    b.paneTool.mockResolvedValue('#wall');
    await act(() => ui().hideElement('a'));
    expect(b.sitePrefsSet).toHaveBeenCalledWith('https://a.example/', prefs({ hidden: ['#wall'] }));
    b.sitePrefsSet.mockClear();
    await act(() => ui().hideElement('p'));
    expect(b.sitePrefsSet).not.toHaveBeenCalled();
  });
});

describe('certificate warning', () => {
  it('explains the danger in plain words and offers no way past', () => {
    render(<ErrorPage tab={tab('a', { error: { code: 'certificate', url: 'https://a.example/' } })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('araya girmiş olabilir');
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Güvenli sayfaya dön', 'Yeniden dene']);
  });
});

describe('page tools panel', () => {
  it('switches reading aids and forgets them when the page changes', async () => {
    unlocked([tab('a')]);
    b.paneTool.mockImplementation(async (_id, name) => (name === 'cinema' ? false : 3));
    const user = userEvent.setup();
    render(<PageToolsDrawer />);
    await user.click(screen.getByRole('switch', { name: 'İçindekiler' }));
    expect(b.paneTool).toHaveBeenCalledWith('a', 'toc', [true]);
    expect(screen.getByRole('switch', { name: 'İçindekiler' })).toBeChecked();
    await user.click(screen.getByRole('switch', { name: 'Sinema perdesi' }));
    expect(ui().toast).toBe('Bu sayfada görünen bir video yok.');
    expect(screen.getByRole('switch', { name: 'Sinema perdesi' })).not.toBeChecked();
    act(() => ui().applyPaneEvent({ kind: 'location', id: 'a', url: 'https://a.example/2' }));
    expect(screen.getByRole('switch', { name: 'İçindekiler' })).not.toBeChecked();
  });

  it('saves reading comfort per site and brings hidden elements back', async () => {
    unlocked([tab('a')]);
    b.sitePrefs.mockResolvedValue(prefs({ hidden: ['#wall', '.bar'] }));
    const user = userEvent.setup();
    render(<PageToolsDrawer />);
    await user.selectOptions(await screen.findByLabelText('Yazı boyutu'), '125');
    expect(b.sitePrefsSet).toHaveBeenLastCalledWith('https://a.example/', prefs({ hidden: ['#wall', '.bar'], font_scale: 125 }));
    await user.click(await screen.findByRole('button', { name: '1. gizli öğeyi geri getir' }));
    expect(b.sitePrefsSet.mock.lastCall?.[1].hidden).toEqual(['.bar']);
  });

  it('offers video speeds from a quarter slower to four times faster and saves the chosen one for the site', async () => {
    unlocked([tab('a')]);
    b.sitePrefs.mockResolvedValue(prefs());
    const user = userEvent.setup();
    render(<PageToolsDrawer />);
    const speed = await screen.findByLabelText('Video hızı');
    const offered = [...(speed as HTMLSelectElement).options].map((o) => o.value);
    expect(offered).toEqual(['0', '75', '125', '150', '175', '200', '250', '300', '400']);
    await user.selectOptions(speed, '400');
    expect(b.sitePrefsSet).toHaveBeenLastCalledWith('https://a.example/', prefs({ video_speed: 400 }));
  });

  it('keeps nothing for a private tab', () => {
    unlocked([tab('p', { isPrivate: true })]);
    render(<PageToolsDrawer />);
    expect(screen.getByText('Gizli sekmede site tercihleri kaydedilmez.')).toBeInTheDocument();
  });
});

describe('rule studio', () => {
  it('saves the own rules of a site and says when there is no focus rule', async () => {
    unlocked([tab('a')]);
    render(<PageToolsDrawer />);
    expect(await screen.findByText('Bu site için hazır odak kuralı yok')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Sade odak' })).toBeDisabled();
    const save = screen.getByRole('button', { name: 'Kuralları kaydet' });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Kendi CSS’iniz'), 'h1 {{ color: red }');
    await userEvent.type(screen.getByLabelText('Kendi JavaScript’iniz'), 'document.title = 1');
    await userEvent.click(save);
    expect(b.sitePrefsSet).toHaveBeenCalledWith('https://a.example/', prefs({ css: 'h1 { color: red }', js: 'document.title = 1' }));
  });

  it('darkens the open pages of a site asked to stay dark, and only those', async () => {
    unlocked([tab('a'), tab('b')]);
    b.paneForceDark.mockResolvedValue('on');
    act(() => useUI.setState({ vault: makeVault({ sites: [prefs({ dark: true })] }) }));
    expect(b.paneForceDark.mock.calls).toEqual([['a', true]]);
    act(() => useUI.setState({ vault: makeVault({ sites: [] }) }));
    expect(b.paneForceDark).toHaveBeenLastCalledWith('a', false);
    expect(ui().tabs.map((t) => !!t.dark)).toEqual([false, false]);
  });
});
