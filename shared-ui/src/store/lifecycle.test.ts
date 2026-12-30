import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { makeTab, MAX_LIVE_PAGES, resetUIForTests, useUI, vaultTurn } from './index';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
const b = vi.mocked(bridge);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('page lifecycle', () => {
  it('discards a delayed vault result after lock and another unlock', async () => {
    useUI.setState({ phase: 'unlocked', vault: makeVault() });
    let finish!: () => void;
    b.addBookmark.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(makeVault()); }));
    const pending = useUI.getState().addBookmark('Synthetic', 'https://test.example/');
    await useUI.getState().lock();
    const other = makeVault();
    useUI.setState({ phase: 'unlocked', vault: other });
    finish();
    expect(await pending).toBe(false);
    expect(useUI.getState().vault).toBe(other);
  });

  it('does not apply an older address after a newer navigation has completed', async () => {
    const ui = useUI.getState;
    const id = ui().newTab();
    let release!: () => void;
    b.shieldCheck.mockImplementationOnce(() => new Promise((done) => { release = () => done({ action: 'allow' }); }));
    const first = ui().navigate(id, 'https://earlier.example/');
    await ui().navigate(id, 'https://latest.example/');
    release();
    await first;
    expect(ui().tabs.find((t) => t.id === id)?.url).toBe('https://latest.example/');
  });

  it('shows the summary that was asked for last, and none after a lock', async () => {
    const ui = useUI.getState;
    useUI.setState({ phase: 'unlocked', vault: makeVault() });
    const slow = (word: number) => {
      let answer!: () => void;
      b.pageSummary.mockImplementationOnce(() => new Promise((done) => { answer = () => done({ word_count: word } as never); }));
      const asked = ui().summarize();
      return { answer: () => (answer(), asked) };
    };
    const id = ui().newTab({ url: 'https://first.example/' });
    const first = slow(1);
    await ui().navigate(id, 'https://second.example/');
    const second = slow(2);
    await second.answer();
    await first.answer();
    expect(ui().summary).toMatchObject({ url: 'https://second.example/', result: { word_count: 2 } });
    const late = slow(3);
    await ui().lock();
    await late.answer();
    expect(ui().summary.result).toBeNull();
  });

  it('says so when a page is too long for one picture', async () => {
    const ui = useUI.getState;
    useUI.setState({ phase: 'unlocked', vault: makeVault() });
    ui().newTab({ url: 'https://first.example/' });
    b.paneShotPage.mockResolvedValueOnce({ image: 'AAAA', cut: true });
    await ui().screenshot('page');
    expect(ui()).toMatchObject({ tool: { kind: 'shot' }, toast: expect.stringContaining('16.000') });
  });

  it.each([
    ['a picture of the page', 'paneScreenshot', () => useUI.getState().screenshot('screen')],
    ['the words that were marked', 'paneSelection', () => useUI.getState().showQr()],
    ['the headlines', 'feedNews', () => useUI.getState().loadNews()],
  ] as const)('does not bring %s into the vault opened after a lock', async (_, call, start) => {
    const ui = useUI.getState;
    useUI.setState({ phase: 'unlocked', vault: makeVault() });
    ui().newTab({ url: 'https://first.example/' });
    let release!: () => void;
    b[call].mockImplementationOnce((() => new Promise((done) => { release = () => done((call === 'feedNews' ? [{ title: 'Gizli' }] : 'gizli') as never); })) as never);
    const waiting = start();
    await vi.waitFor(() => expect(b[call]).toHaveBeenCalled());
    await ui().lock();
    b.vaultUnlock.mockResolvedValueOnce(makeVault());
    await ui().unlock('Synthetic');
    release();
    await waiting;
    expect(ui()).toMatchObject({ phase: 'unlocked', tool: null, news: null });
  });

  it('gives a component’s late vault result only to the vault it came from', async () => {
    const ui = useUI.getState;
    useUI.setState({ phase: 'unlocked', vault: makeVault() });
    const [soon, late] = [vaultTurn(), vaultTurn()];
    const first = makeVault();
    expect(soon(first)).toBe(true);
    expect(ui().vault).toBe(first);
    await ui().lock();
    expect(late(first)).toBe(false);
    b.vaultUnlock.mockResolvedValueOnce(makeVault());
    await ui().unlock('Synthetic');
    expect(late(first)).toBe(false);
    expect(ui().vault).not.toBe(first);
  });

  it('ignores an outdated download list, including a response after a lock', async () => {
    const ui = useUI.getState;
    useUI.setState({ phase: 'unlocked', vault: makeVault() });
    const file = { id: 7, pane: 't', file_name: 'a', host: 'a.example', received: 1, total: 2 };
    let release!: () => void;
    const pending = () => {
      b.downloadsList.mockImplementationOnce(() => new Promise((done) => { release = () => done([{ ...file, state: 'active' }]); }));
      return ui().refreshDownloads();
    };
    const first = pending();
    b.downloadsList.mockResolvedValueOnce([{ ...file, state: 'interrupted' }]);
    await ui().refreshDownloads();
    release();
    await first;
    expect(ui().downloads[0]?.state).toBe('interrupted');
    const last = pending();
    await ui().lock();
    release();
    await last;
    expect(ui().downloads).toEqual([]);
  });

  it('rechecks transfer protection after the delayed freeze response', async () => {
    seed();
    let release!: () => void;
    b.paneSuspend.mockResolvedValue(false).mockImplementationOnce(() => new Promise((done) => { release = () => done(true); }));
    const freeze = useUI.getState().suspendIdleTabs();
    // The page is asked for unsent text first; the race begins with the request to freeze.
    await vi.waitFor(() => expect(b.paneSuspend).toHaveBeenCalled());
    useUI.setState({ downloads: [{ ...useUI.getState().downloads[0]!, pane: 'idle' }] });
    release();
    await freeze;
    expect(useUI.getState().tabs.find((t) => t.id === 'idle')?.suspended).not.toBe(true);
  });

  it('does not reopen a page after the user returned home during a pending navigation', async () => {
    const ui = useUI.getState;
    const id = ui().newTab({ url: 'https://previous.example/' });
    let release!: () => void;
    b.shieldCheck.mockImplementationOnce(() => new Promise((done) => { release = () => done({ action: 'allow' }); }));
    const check = ui().navigate(id, 'https://next.example/');
    ui().goHome(id);
    release();
    await check;
    expect(ui().tabs[0]?.url).toBe('');
  });

  it('rechecks the current timeout after an in-flight audible query', async () => {
    seed();
    let release!: () => void;
    b.panesAudible.mockImplementationOnce(() => new Promise((done) => { release = () => done([]); }));
    const sleeping = useUI.getState().sleepIdleTabs();
    const vault = makeVault();
    vault.data.settings.sleep_after_minutes = 120;
    useUI.setState({ vault });
    release();
    await sleeping;
    expect(asleep()).toEqual([]);
  });

  const old = Date.now() - 60 * 60_000;
  const seed = () =>
    useUI.setState({
      vault: makeVault(),
      phase: 'unlocked',
      activeTabId: 'now',
      tabs: [
        makeTab({ id: 'pin', url: 'https://pin.example/', pinned: true, lastActive: old }),
        makeTab({ id: 'now', url: 'https://now.example/', lastActive: old }),
        makeTab({ id: 'idle', url: 'https://idle.example/', lastActive: old }),
        makeTab({ id: 'music', url: 'https://music.example/', lastActive: old }),
        makeTab({ id: 'secret', url: 'https://secret.example/', isPrivate: true, lastActive: old }),
        makeTab({ id: 'dl', url: 'https://dl.example/', lastActive: old }),
      ],
      downloads: [{ id: 1, pane: 'dl', file_name: 'a', host: 'dl.example', received: 1, total: 2, state: 'active' }],
    });
  const asleep = () => useUI.getState().tabs.filter((t) => t.asleep).map((t) => t.id);

  it('holds the budget across repeated wakes, split view, close and reactivation', () => {
    const ui = useUI.getState;
    const ids = Array.from({ length: MAX_LIVE_PAGES + 4 }, (_, i) => ui().newTab({ url: `https://p${i}.example/` }));
    const check = (...visible: string[]) => {
      const live = ui().tabs.filter((t) => !t.asleep).map((t) => t.id);
      expect(live).toHaveLength(MAX_LIVE_PAGES);
      for (const id of visible) expect(live).toContain(id);
    };
    ui().selectTab(ids[0]!);
    check(ids[0]!);
    ui().splitWith(ids[1]!, 'right');
    check(ids[0]!, ids[1]!);
    ui().selectTab(ids[2]!);
    check(ids[0]!, ids[2]!);
    ui().closeTab(ids[2]!);
    ui().toggleSplit();
    ui().selectTab(ui().tabs.find((t) => t.asleep)!.id);
    check(ui().activeTabId!);
  });

  it('keeps audio and active or resumable transfers alive across manual sleep and eviction', () => {
    seed();
    const ui = useUI.getState;
    const interrupted = { ...ui().downloads[0]!, id: 2, pane: 'idle', state: 'interrupted' as const };
    useUI.setState({ downloads: [...ui().downloads, interrupted], tabs: ui().tabs.map((t) => ({ ...t, playing: t.id === 'music' })) });
    for (const id of ['idle', 'music', 'dl']) ui().sleepTab(id);
    expect(asleep()).toEqual([]);
    for (let i = 0; i < MAX_LIVE_PAGES; i++) ui().newTab({ url: `https://p${i}.example/` });
    expect(ui().tabs.filter((t) => !t.asleep)).toHaveLength(MAX_LIVE_PAGES);
    for (const id of ['idle', 'music', 'dl', 'pin', 'secret']) expect(asleep()).not.toContain(id);
  });

  it('tells the shell whenever no tab comes for the window a page asked for', async () => {
    const ui = useUI.getState;
    const heard = async (id: string, window: string) => {
      ui().applyPaneEvent({ kind: 'open_tab', id, url: 'https://giris.example/', window });
      await Promise.resolve();
    };
    useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a', url: 'https://a.example/' })], activeTabId: 'a' });
    await heard('a', 'w1');
    expect(ui().tabs.some((t) => t.id === 'w1')).toBe(true);
    expect(b.windowUnwanted).not.toHaveBeenCalled();
    // The page that asked is gone.
    await heard('gone', 'w2');
    expect(b.windowUnwanted).toHaveBeenLastCalledWith('w2');
    // A site rule sends the address to another account.
    const vault = makeVault();
    vault.data.settings.site_rules = [{ host: 'giris.example', subdomains: true, space: '', container: 'work', exempt: false }];
    useUI.setState({ vault });
    await heard('a', 'w3');
    expect(b.windowUnwanted).toHaveBeenLastCalledWith('w3');
    // Nothing opens while the window hides everything.
    useUI.setState({ ghost: true });
    await heard('a', 'w4');
    expect(b.windowUnwanted).toHaveBeenLastCalledWith('w4');
    expect(ui().tabs.filter((t) => /^w[234]$/.test(t.id))).toEqual([]);
  });

  it('does not mark a tab suspended after the user has already selected it', async () => {
    seed();
    let release!: (ok: boolean) => void;
    b.paneSuspend.mockResolvedValue(false).mockImplementationOnce(() => new Promise((done) => { release = done; }));
    const freeze = useUI.getState().suspendIdleTabs();
    // The page is asked for unsent text first; the race begins with the request to freeze.
    await vi.waitFor(() => expect(b.paneSuspend).toHaveBeenCalled());
    useUI.getState().selectTab('idle');
    release(true);
    await freeze;
    expect(useUI.getState().tabs.find((t) => t.id === 'idle')?.suspended).toBe(false);
  });

  it('defers a new document when the only candidates are protected, then admits it once a slot opens', () => {
    const ui = useUI.getState;
    const ids = Array.from({ length: MAX_LIVE_PAGES }, (_, i) => ui().newTab({ url: `https://p${i}.example/`, isPrivate: true }));
    const pending = ui().newTab({ url: 'https://next.example/' });
    expect(asleep()).toEqual([pending]);
    ui().closeTab(ids[0]!);
    ui().selectTab(pending);
    expect(asleep()).toEqual([]);
    expect(ui().tabs).toHaveLength(MAX_LIVE_PAGES);
  });
});
