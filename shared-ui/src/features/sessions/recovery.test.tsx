import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StartPage } from '../../components/StartPage';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { saveSessionNow } from '../../store/effects';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const saved = (name: string, pinned = false) => ({ url: `https://${name}.example/`, title: name, pinned, tag: null });
const session = [saved('sabit', true), saved('bir'), saved('iki'), saved('uc')];
const open = async (last: { cut_off: number; front: number | null }, restore_session = true) => {
  const v = makeVault({ session });
  b.vaultUnlock.mockResolvedValue({ ...v, data: { ...v.data, settings: { ...v.data.settings, restore_session } } });
  b.runBegin.mockResolvedValue(last);
  await ui().unlock('pw');
};
const live = () => ui().tabs.filter((t) => t.url && !t.asleep).map((t) => t.title);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('after a run that was cut off', () => {
  it('asks although the tabs would come back by themselves, and does not start with the one in front', async () => {
    await open({ cut_off: 1, front: 1 });
    await waitFor(() => expect(ui().cutOff).toEqual({ times: 1, suspect: 0 }));
    expect(live()).toEqual([]);
    render(<StartPage tabId={ui().activeTabId!} />);
    const user = userEvent.setup();
    expect(screen.getByRole('checkbox', { name: /bir.*Kapanırken öndeydi/s })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: /uc/ }));
    await user.click(screen.getByRole('button', { name: 'Seçilenleri aç' }));
    expect(ui().tabs.map((t) => t.title)).toEqual(['sabit', 'bir', 'iki']);
    expect(live()).toEqual(['iki']);
    expect([ui().restore, ui().cutOff]).toEqual([null, null]);
  });

  it('loads nothing by itself when it happens again and again, and leaves the suspect out', async () => {
    await open({ cut_off: 3, front: 2 });
    await waitFor(() => expect(ui().cutOff).toEqual({ times: 3, suspect: 1 }));
    render(<StartPage tabId={ui().activeTabId!} />);
    expect(screen.getByText(/Üst üste 3 kez oldu/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /iki/ })).not.toBeChecked();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Seçilenleri aç' }));
    expect(live()).toEqual([]);
    expect(ui().tabs.filter((t) => t.asleep).map((t) => t.title)).toEqual(['sabit', 'bir', 'uc']);
  });

  it('says nothing after an ordinary end', async () => {
    await open({ cut_off: 0, front: null });
    await waitFor(() => expect(ui().restore).toBeNull());
    expect(live()).toEqual(['bir']);
    expect(ui().cutOff).toBeNull();
  });

  it('keeps the offer while nothing new was opened, and tells the shell a place, never an address', async () => {
    await open({ cut_off: 1, front: null });
    await waitFor(() => expect(ui().cutOff).not.toBeNull());
    b.sessionSave.mockClear();
    await saveSessionNow();
    expect(b.sessionSave).not.toHaveBeenCalled();
    ui().dismissRestore();
    useUI.setState({ tabs: [makeTab({ id: 'f', url: 'file:///C:/a.pdf' }), makeTab({ id: 'w', url: 'https://w.example/' }), makeTab({ id: 'p', url: 'https://p.example/', isPrivate: true })], activeTabId: 'w' });
    await saveSessionNow();
    expect(b.runFront).toHaveBeenLastCalledWith(0);
    useUI.setState({ activeTabId: 'p' });
    await saveSessionNow();
    expect(b.runFront).toHaveBeenLastCalledWith(null);
  });
});

describe('short ways back', () => {
  const undo = () => ui().offer!.run();

  it('brings a deleted bookmark back with its note', async () => {
    const mark = { id: 'm', title: 'Yazı', url: 'https://yazi.example/', created_ms: 1, folder: 'İş', note: 'sonra oku' };
    useUI.setState({ phase: 'unlocked', vault: makeVault({ bookmarks: [mark] }) });
    b.removeBookmark.mockResolvedValue(makeVault());
    b.addBookmark.mockResolvedValue(makeVault({ bookmarks: [{ ...mark, id: 'n', note: undefined }] }));
    b.describeBookmark.mockResolvedValue(makeVault({ bookmarks: [{ ...mark, id: 'n' }] }));
    await ui().removeBookmark('m');
    undo();
    await waitFor(() => expect(b.describeBookmark).toHaveBeenCalledWith('n', 'sonra oku', ''));
    expect(b.addBookmark).toHaveBeenCalledWith('Yazı', 'https://yazi.example/', 'İş');
  });

  it('brings the closed tabs back asleep or not, but keeps the chosen one in front', () => {
    useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: ['a', 'b', 'c'].map((id) => makeTab({ id, url: `https://${id}.example/` })), activeTabId: 'b' });
    ui().closeOtherTabs('b');
    expect(ui().tabs.map((t) => t.id)).toEqual(['b']);
    undo();
    expect(ui().tabs.map((t) => t.url).sort()).toEqual(['https://a.example/', 'https://b.example/', 'https://c.example/']);
    expect(ui().activeTabId).toBe('b');
  });
});
