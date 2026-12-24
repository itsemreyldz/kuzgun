// Saved sessions, tidying repeated tabs, and the commands the quick bar hands over.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { repeated } from '../../lib/duplicates';
import type { CapsuleVersion } from '../../lib/types';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { orderAction } from '../actions/run';
import Launcher from '../launcher/Launcher';
import { DuplicatesDialog } from '../tabs/DuplicatesDialog';
import SessionsDrawer, { snapshot } from './SessionsDrawer';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const saved = (url: string, over = {}) => ({ url, title: url.slice(8, 9).toUpperCase(), pinned: false, tag: null, ...over });
const tab = (id: string, over = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({ vault: makeVault(), phase: 'unlocked' });
});

describe('what is kept', () => {
  it('has the order, the pins and the pair on screen, and nothing of a private tab', () => {
    useUI.setState({ space: 'work', tabs: [tab('p', { pinned: true }), tab('x', { isPrivate: true }), tab('a'), tab('b')], activeTabId: 'b', split: { ...ui().split, enabled: true, left: 'a', right: 'b' } });
    const version = snapshot(false);
    expect(version.tabs.map((t) => [t.url, t.space, t.pinned])).toEqual([['https://p.example/', 'work', true], ['https://a.example/', 'work', false], ['https://b.example/', 'work', false]]);
    expect(version).toMatchObject({ active: 2, split: { left: 1, right: 2 } });
    expect(JSON.stringify(version)).not.toContain('x.example');
  });
});

describe('the list of saved sessions', () => {
  const version: CapsuleVersion = { saved_ms: 2000, tabs: [saved('https://a.example/'), saved('https://b.example/'), saved('https://c.example/', { space: 'work' })], active: 1, split: { left: 0, right: 1 } };

  it('saves under a name and says when that name gets another version', async () => {
    useUI.setState({ tabs: [tab('a')], activeTabId: 'a' });
    b.capsuleSave.mockResolvedValue([{ id: '1', name: 'Tez', automatic: false, versions: [[2000, 1]] }]);
    const user = userEvent.setup();
    render(<SessionsDrawer />);
    await user.type(screen.getByRole('textbox', { name: 'Oturum adı' }), 'Tez');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(b.capsuleSave).toHaveBeenCalledWith('Tez', expect.objectContaining({ tabs: [expect.objectContaining({ url: 'https://a.example/' })] }));
    await user.type(await screen.findByRole('textbox', { name: 'Oturum adı' }), 'Tez');
    expect(screen.getByRole('button', { name: 'Yeni sürüm kaydet' })).toBeEnabled();
  });

  it('shows an earlier version before anything opens, and opens only what is ticked', async () => {
    useUI.setState({ tabs: [tab('z')], activeTabId: 'z', panel: 'sessions' });
    b.capsulesList.mockResolvedValue([{ id: '1', name: 'Tez', automatic: false, versions: [[3000, 1], [2000, 3]] }]);
    b.capsuleOpen.mockResolvedValue(version);
    const user = userEvent.setup();
    render(<SessionsDrawer />);
    await user.click(await screen.findByRole('button', { name: /Tez/ }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sürüm' }), '1');
    expect(b.capsuleOpen).toHaveBeenLastCalledWith('1', 1);
    await user.click(await screen.findByRole('checkbox', { name: 'A' }));
    expect(ui().tabs).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: '2 sekmeyi aç' }));
    expect(ui().tabs.map((t) => t.url)).toEqual(['https://z.example/', 'https://b.example/']);
    expect(ui().parked.work!.tabs.map((t) => [t.url, t.asleep])).toEqual([['https://c.example/', true]]);
    expect(ui().tabs.find((t) => t.id === ui().activeTabId)!.url).toBe('https://b.example/');
    expect(ui().split.enabled, 'half of a pair is not a pair').toBe(false);
  });

  it('brings a pair back side by side', () => {
    act(() => ui().openSaved(version.tabs.slice(0, 2), 1, { left: 0, right: 1 }));
    const url = (id: string | null) => ui().tabs.find((t) => t.id === id)?.url;
    expect([url(ui().split.left), url(ui().split.right), url(ui().activeTabId)]).toEqual(['https://a.example/', 'https://b.example/', 'https://b.example/']);
  });

  it('asks before deleting', async () => {
    b.capsulesList.mockResolvedValue([{ id: '1', name: '', automatic: true, versions: [[2000, 3]] }]);
    b.capsuleOpen.mockResolvedValue(version);
    b.capsuleRemove.mockResolvedValue([]);
    const user = userEvent.setup();
    render(<SessionsDrawer />);
    const earlier = await screen.findByRole('region', { name: 'Önceki oturumlar' });
    await user.click(within(earlier).getAllByRole('button')[0]!);
    await user.click(within(earlier).getByRole('button', { name: 'Sil' }));
    expect(b.capsuleRemove).not.toHaveBeenCalled();
    await user.click(within(earlier).getByRole('button', { name: 'Evet, sil' }));
    expect(await screen.findByText('Kayıtlı oturum yok')).toBeInTheDocument();
  });
});

describe('repeated tabs', () => {
  const same = 'https://a.example/x?q=1#p';

  it('are the same address, account and tunnel; what must stay is left out', () => {
    const tabs = [
      tab('1', { url: same, lastActive: 1 }), tab('2', { url: same, lastActive: 9 }), tab('3', { url: same, playing: true }), tab('4', { url: same, pinned: true }),
      tab('5', { url: same, container: 'work' }), tab('6', { url: same, tunnel: 't' }), tab('7', { url: same, isPrivate: true }), tab('8', { url: `${same}2` }), tab('9', { url: '' }), tab('10', { url: '' }),
    ];
    expect(repeated(tabs, []).map((r) => [r.keep.id, r.extra.map((t) => t.id)])).toEqual([['4', ['1', '2']]]);
    expect(repeated(tabs, ['1'])[0]).toMatchObject({ keep: { id: '1' }, extra: [{ id: '2' }] });
  });

  it('are listed first; a page with unsent text is not ticked', async () => {
    const other = 'https://b.example/';
    useUI.setState({
      vault: makeVault({ settings: { ...makeVault().data.settings, form_recovery: true } }),
      tabs: [tab('1', { url: same }), tab('2', { url: same }), tab('3', { url: other }), tab('4', { url: other })], activeTabId: '1',
    });
    b.pagesWithText.mockResolvedValue([other]);
    const user = userEvent.setup();
    render(<DuplicatesDialog />);
    await waitFor(() => expect(screen.getAllByRole('checkbox').map((c) => (c as HTMLInputElement).checked)).toEqual([true, false]));
    expect(screen.getByText('Bu sayfada gönderilmemiş yazı var.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '1 sekmeyi kapat' }));
    expect(ui().tabs.map((t) => t.id)).toEqual(['1', '3', '4']);
    act(() => ui().offer!.run());
    expect(ui().tabs.filter((t) => t.url === same)).toHaveLength(2);
  });

  it('ticks nothing when unsent text is not being watched', async () => {
    useUI.setState({ vault: makeVault({ settings: { ...makeVault().data.settings, form_recovery: false } }), tabs: [tab('1', { url: same }), tab('2', { url: same })], activeTabId: '1' });
    render(<DuplicatesDialog />);
    expect(await screen.findByText(/izlenmiyor/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });
});

describe('commands from the quick bar', () => {
  it('are found by name and handed over by id', async () => {
    b.spotlightSearch.mockResolvedValue([]);
    b.spotlightRun.mockResolvedValue(undefined);
    render(<Launcher locked={false} />);
    const box = screen.getByRole('combobox');
    fireEvent.change(box, { target: { value: 'kayıtlı otur' } });
    await screen.findByText('Kayıtlı oturumlar');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(b.spotlightRun).toHaveBeenCalledWith('sessions');
    // What destroys something is not offered there.
    fireEvent.change(box, { target: { value: 'panik' } });
    await waitFor(() => expect(screen.queryAllByRole('option')).toHaveLength(0));
  });

  it('run here only when the name is known, harmless and possible', () => {
    orderAction('sessions');
    expect(ui().panel).toBe('sessions');
    for (const id of ['ghost', 'clear', 'constructor', 'nope']) orderAction(id);
    expect(ui()).toMatchObject({ ghost: false, clearOpen: false });
    useUI.setState({ tabs: [makeTab({ id: 'n' })], activeTabId: 'n' });
    orderAction('qr');
    expect(ui().toast).toBe('Önce bir web sayfası açın.');
  });
});
