import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import { makeTab, nextSleepAt, nextSuspendAt, resetUIForTests, useUI } from './index';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const tab = (id: string) => ui().tabs.find((t) => t.id === id)!;
const settings = (over: Record<string, unknown>) => {
  const v = makeVault();
  useUI.setState({ vault: { ...v, data: { ...v.data, settings: { ...v.data.settings, memory_saver: true, sleep_after_minutes: 30, ...over } } } });
};
const OLD = 3 * 60 * 60_000;

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  settings({});
  useUI.setState({
    phase: 'unlocked',
    tabs: [
      makeTab({ id: 'a', url: 'https://on.example/' }),
      makeTab({ id: 'b', url: 'https://www.video.example/1', title: 'Film', lastActive: Date.now() - OLD }),
      makeTab({ id: 'c', url: 'https://c.example/', title: 'C', lastActive: Date.now() - OLD }),
    ],
    activeTabId: 'a',
  });
});

describe('pages in the background', () => {
  const sleep = async () => {
    await ui().sleepIdleTabs();
    return ui().tabs.filter((t) => t.asleep).map((t) => t.id);
  };

  it('stay when they hold text that was not sent, or do not answer', async () => {
    b.paneTool.mockImplementation((id) => (id === 'b' ? Promise.resolve(true) : Promise.reject(new Error('gone'))));
    expect(await sleep()).toEqual([]);
    expect(b.paneTool).toHaveBeenCalledWith('b', 'unsaved', []);
  });

  it('remember such text from before they were frozen, because a frozen page cannot be asked', async () => {
    b.paneTool.mockImplementation((id) => Promise.resolve(id === 'b'));
    b.paneSuspend.mockResolvedValue(true);
    await ui().suspendIdleTabs();
    expect([tab('b').suspended, tab('b').draft, tab('c').draft]).toEqual([true, true, false]);
    b.paneTool.mockClear();
    expect(await sleep()).toEqual(['c']);
    expect(b.paneTool).not.toHaveBeenCalled();
  });

  it('stay while they use the camera or the microphone', async () => {
    useUI.setState({ grants: [{ id: 1, origin: 'https://c.example', what: 'microphone', until: null, used: Date.now(), scope: 'false//' }] });
    expect(await sleep()).toEqual(['b']);
  });

  it('are left alone on the sites the user named, in games and with little memory too', async () => {
    settings({ never_sleep: ['video.example', 'c.example'] });
    expect([nextSleepAt(ui()), nextSuspendAt(ui())]).toEqual([null, null]);
    await ui().easeMemory();
    expect(await sleep()).toEqual([]);
  });

  it('rest sooner on battery, unless that is switched off', () => {
    const from = tab('b').lastActive;
    expect(nextSleepAt(ui())! - from).toBe(30 * 60_000);
    ui().setOnBattery(true);
    expect([nextSleepAt(ui())! - from, nextSuspendAt(ui())! - from]).toEqual([10 * 60_000, 60_000]);
    settings({ battery_saver: false });
    expect(nextSleepAt(ui())! - from).toBe(30 * 60_000);
    settings({ sleep_after_minutes: 5 });
    expect(nextSleepAt(ui())! - from).toBe(5 * 60_000);
  });
});

describe('a playing video', () => {
  const play = (id: string) => useUI.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, playing: true } : t)), activeTabId: id }));

  it('stays with its page unless the user wants it along', () => {
    play('b');
    ui().selectTab('a');
    expect(b.paneFloat).not.toHaveBeenCalled();
  });

  it('goes along, keeps its page awake, and returns with the tab', async () => {
    settings({ auto_pip: true });
    b.paneFloat.mockResolvedValue('on');
    play('b');
    ui().selectTab('a');
    await vi.waitFor(() => expect(tab('b').floating).toBe(true));
    ui().sleepTab('b');
    expect(tab('b').asleep).toBe(false);
    b.paneFloat.mockResolvedValue('back');
    ui().selectTab('b');
    expect(b.paneFloat).toHaveBeenLastCalledWith('b', 'off');
    expect(tab('b').floating).toBe(false);
  });

  it('does not come again after its window was closed', async () => {
    settings({ auto_pip: true });
    b.paneFloat.mockResolvedValue('on');
    play('b');
    ui().selectTab('a');
    await vi.waitFor(() => expect(tab('b').floating).toBe(true));
    b.paneFloat.mockResolvedValue('closed');
    ui().selectTab('b');
    await vi.waitFor(() => expect(ui().toast).toContain('video.example'));
    b.paneFloat.mockClear();
    ui().selectTab('a');
    expect(b.paneFloat).not.toHaveBeenCalled();
  });

  it('says so once when the site does not allow it, and never takes a private page along', async () => {
    settings({ auto_pip: true });
    b.paneFloat.mockResolvedValue('refused');
    play('b');
    ui().selectTab('a');
    await vi.waitFor(() => expect(ui().toast).toContain('izin vermiyor'));
    b.paneFloat.mockClear();
    useUI.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === 'c' ? { ...t, isPrivate: true, playing: true } : t)), activeTabId: 'c' }));
    ui().selectTab('b');
    ui().selectTab('a');
    expect(b.paneFloat).not.toHaveBeenCalled();
  });

  it('ends with the panic screen', async () => {
    await ui().setGhost(true);
    expect(b.paneFloat).toHaveBeenCalledWith('b', 'end');
  });
});

describe('the notice about heavy pages', () => {
  const uses = (memory: number, tabs: string[], pid = 7) => b.healthSnapshot.mockResolvedValue({ processes: [{ pid, kind: 'renderer', memory, cpu: 1, tabs }], agents: [] });

  it('is silent unless asked for, and says when a process is shared', async () => {
    uses(2 * 1024 ** 3, ['b', 'c']);
    await ui().lookForHeavy();
    expect(b.healthSnapshot).not.toHaveBeenCalled();
    settings({ heavy_alert: true });
    await ui().lookForHeavy();
    expect(ui().toast).toBe('Arka plandaki 2 sekmenin ortak süreci çok kaynak kullanıyor: Film, C');
    b.healthSnapshot.mockClear();
    await ui().lookForHeavy();
    expect(b.healthSnapshot).not.toHaveBeenCalled();
  });

  it('does not concern the page on screen or an ordinary one', async () => {
    settings({ heavy_alert: true });
    uses(2 * 1024 ** 3, ['a', 'b']);
    await ui().lookForHeavy();
    expect(ui().toast).toBeNull();
  });
});
