import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from './lib/bridge';
import { makeTab, MAX_LIVE_PAGES, resetUIForTests, SESSION_DELAY_MS, useUI, VISIT_DELAY_MS } from './store';
import { busyPage } from './store/model';
import { makeVault, resetBridgeMock, STATS, NO_UPDATE } from './test/bridgeMock';
import type { ShieldEvent } from './lib/types';

vi.mock('./lib/bridge', async () => (await import('./test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ev = (seq: number, kind: ShieldEvent['kind'] = 'tracker'): ShieldEvent => ({
  seq,
  ts_ms: 1_700_000_000_000 + seq,
  kind,
  target: `https://t${seq}.example/p.js`,
  source: null,
  rule: '||example^',
});

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('boot', () => {
  it('goes to onboarding when no vault exists', async () => {
    b.appInfo.mockResolvedValue({ vault_exists: false, unlocked: false } as never);
    b.vaultSnapshot.mockResolvedValue(null);
    await useUI.getState().boot();
    expect(useUI.getState().phase).toBe('onboarding');
  });

  it('shows the unlock screen when a vault exists but is locked', async () => {
    b.appInfo.mockResolvedValue({ vault_exists: true, unlocked: false } as never);
    b.vaultSnapshot.mockResolvedValue(null);
    await useUI.getState().boot();
    expect(useUI.getState().phase).toBe('locked');
  });

  it('resumes straight into the browser when the vault is already unlocked', async () => {
    b.appInfo.mockResolvedValue({ vault_exists: true, unlocked: true } as never);
    b.vaultSnapshot.mockResolvedValue(makeVault());
    await useUI.getState().boot();
    expect(useUI.getState().phase).toBe('unlocked');
    expect(useUI.getState().tabs).toHaveLength(1);
  });
});

describe('vault', () => {
  it('keeps the user on the lock screen and exposes the error on a wrong password', async () => {
    b.vaultUnlock.mockRejectedValue({ code: 'wrong_password', message: 'x' });
    useUI.setState({ phase: 'locked' });
    const ok = await useUI.getState().unlock('nope');
    expect(ok).toBe(false);
    expect(useUI.getState().phase).toBe('locked');
    expect(useUI.getState().error?.code).toBe('wrong_password');
    expect(useUI.getState().busy).toBe(false);
  });

  it('creates the vault, then persists the chosen settings', async () => {
    const view = makeVault();
    b.vaultCreate.mockResolvedValue(view);
    b.updateSettings.mockResolvedValue(view);
    const settings = { ...view.data.settings, ghost_decoy: 'weather' as const };
    expect(await useUI.getState().createVault('correct horse battery', settings)).toBe(true);
    expect(b.vaultCreate).toHaveBeenCalledWith('correct horse battery');
    expect(b.updateSettings).toHaveBeenCalledWith(settings);
    expect(useUI.getState().phase).toBe('unlocked');
  });

  it('lock clears tabs, telemetry and the vault from memory', async () => {
    useUI.setState({ vault: makeVault(), phase: 'unlocked', events: [ev(1)], xray: true });
    useUI.getState().newTab();
    await useUI.getState().lock();
    const s = useUI.getState();
    expect(s).toMatchObject({ phase: 'locked', vault: null, tabs: [], events: [], xray: false });
  });
});

describe('tabs', () => {
  it('closing the last tab opens a fresh one', () => {
    const id = useUI.getState().newTab();
    useUI.getState().closeTab(id);
    expect(useUI.getState().tabs).toHaveLength(1);
    expect(useUI.getState().tabs[0]!.id).not.toBe(id);
  });

  it('selects the previous tab when the active one closes', () => {
    const a = useUI.getState().newTab();
    const c = useUI.getState().newTab();
    useUI.getState().closeTab(c);
    expect(useUI.getState().activeTabId).toBe(a);
  });

  it('navigate normalises input and asks the shield first', async () => {
    const id = useUI.getState().newTab();
    await useUI.getState().navigate(id, 'example.com/a');
    expect(b.shieldCheck).toHaveBeenCalledWith('https://example.com/a', null, 'document');
    expect(useUI.getState().tabs[0]!.url).toBe('https://example.com/a');
  });

  it('a shield-blocked navigation never reaches the tab and explains why', async () => {
    b.shieldCheck.mockResolvedValue({ action: 'block', category: 'malware', rule: '||bad.test^' });
    const id = useUI.getState().newTab();
    await useUI.getState().navigate(id, 'https://bad.test/');
    // No page was loaded: the tab explains the block instead (no native webview).
    expect(useUI.getState().tabs[0]!.error).toEqual({ code: 'blocked', url: 'https://bad.test/' });
    expect(useUI.getState().toast).toContain('bad.test');
  });

  it('empty input is rejected without touching the shield', async () => {
    const id = useUI.getState().newTab();
    await useUI.getState().navigate(id, '   ');
    expect(b.shieldCheck).not.toHaveBeenCalled();
    expect(useUI.getState().toast).toBeTruthy();
  });
});

describe('split view', () => {
  it('opens a second tab when there is only one', () => {
    const a = useUI.getState().newTab();
    useUI.getState().toggleSplit();
    const s = useUI.getState();
    expect(s.tabs).toHaveLength(2);
    expect(s.split).toMatchObject({ enabled: true, left: a, right: s.tabs[1]!.id });
    expect(s.activeTabId).toBe(a);
  });

  it('clamps the divider to 30–70 %', () => {
    useUI.getState().newTab();
    useUI.getState().toggleSplit();
    useUI.getState().setSplit({ ratio: 5 });
    expect(useUI.getState().split.ratio).toBe(0.7);
    useUI.getState().setSplit({ ratio: -1 });
    expect(useUI.getState().split.ratio).toBe(0.3);
  });

  it('selecting a third tab replaces the focused side only', () => {
    const a = useUI.getState().newTab();
    const second = useUI.getState().newTab();
    const third = useUI.getState().newTab();
    useUI.getState().selectTab(a);
    useUI.getState().toggleSplit();
    expect(useUI.getState().split).toMatchObject({ left: a, right: second });
    useUI.getState().selectTab(second); // focus the right side
    useUI.getState().selectTab(third);
    expect(useUI.getState().split).toMatchObject({ left: a, right: third });
    expect(useUI.getState().activeTabId).toBe(third);
  });

  it('a focus event from the other page moves the focus frame', () => {
    const a = useUI.getState().newTab();
    const c = useUI.getState().newTab();
    useUI.getState().selectTab(a);
    useUI.getState().toggleSplit();
    useUI.getState().applyPaneEvent({ kind: 'focus', id: c });
    expect(useUI.getState().activeTabId).toBe(c);
    expect(useUI.getState().split).toMatchObject({ left: a, right: c });
  });

  it('closing one side ends the split and keeps the other on screen', () => {
    const a = useUI.getState().newTab();
    const c = useUI.getState().newTab();
    useUI.getState().newTab();
    useUI.getState().selectTab(a);
    useUI.getState().toggleSplit();
    useUI.getState().closeTab(a);
    expect(useUI.getState().split.enabled).toBe(false);
    expect(useUI.getState().activeTabId).toBe(c);
  });
});

describe('ghost mode', () => {
  it('flips the UI immediately, burns private tabs, telemetry and native state', async () => {
    useUI.setState({ vault: makeVault(), phase: 'unlocked', events: [ev(1)], lastSeq: 1, xray: true, stats: STATS });
    const pub = useUI.getState().newTab();
    useUI.getState().newTab({ isPrivate: true, url: 'https://secret.example' });
    const p = useUI.getState().setGhost(true);
    expect(useUI.getState().ghost).toBe(true); // synchronous flip: the 0.2 s morph can start at once
    await p;
    const s = useUI.getState();
    expect(s.tabs.map((t) => t.id)).toEqual([pub]);
    expect(s).toMatchObject({ events: [], lastSeq: 0, xray: false, stats: null, activeTabId: pub });
    expect(b.ghostBurn).toHaveBeenCalledWith(false);
  });

  it('leaves a usable tab behind when only private tabs existed', async () => {
    useUI.setState({ vault: makeVault(), phase: 'unlocked' });
    useUI.getState().newTab({ isPrivate: true });
    await useUI.getState().setGhost(true);
    expect(useUI.getState().tabs).toHaveLength(1);
    expect(useUI.getState().tabs[0]!.isPrivate).toBe(false);
  });

  it('still disguises the UI if the native burn fails, and tells the user', async () => {
    b.ghostBurn.mockRejectedValue({ code: 'internal', message: 'burn failed' });
    useUI.setState({ vault: makeVault(), phase: 'unlocked' });
    await useUI.getState().setGhost(true);
    expect(useUI.getState().ghost).toBe(true);
    expect(useUI.getState().toast).toBe('burn failed');
  });

  it('does not poll the shield while ghosted', async () => {
    useUI.setState({ ghost: true });
    await useUI.getState().pollShield();
    expect(b.shieldStats).not.toHaveBeenCalled();
  });

  it('toggles back off and restores the title', async () => {
    useUI.setState({ vault: makeVault(), phase: 'unlocked' });
    await useUI.getState().toggleGhost();
    await useUI.getState().toggleGhost();
    expect(useUI.getState().ghost).toBe(false);
  });
});

describe('shield polling', () => {
  it('appends new events, remembers the highest seq and caps the buffer', async () => {
    useUI.setState({ phase: 'unlocked' });
    b.shieldEventsSince.mockResolvedValueOnce([ev(1), ev(2)]);
    await useUI.getState().pollShield();
    expect(useUI.getState().lastSeq).toBe(2);
    expect(b.shieldEventsSince).toHaveBeenLastCalledWith(0);

    b.shieldEventsSince.mockResolvedValueOnce(Array.from({ length: 250 }, (_, i) => ev(3 + i)));
    await useUI.getState().pollShield();
    expect(b.shieldEventsSince).toHaveBeenLastCalledWith(2);
    expect(useUI.getState().events).toHaveLength(200);
    expect(useUI.getState().lastSeq).toBe(252);
  });

  it('survives a failing poll', async () => {
    useUI.setState({ phase: 'unlocked' });
    b.shieldStats.mockRejectedValue({ code: 'internal', message: 'x' });
    await expect(useUI.getState().pollShield()).resolves.toBeUndefined();
  });
});

describe('summarize', () => {
  it('reports an error when there is no page', async () => {
    useUI.getState().newTab();
    await useUI.getState().summarize();
    expect(useUI.getState().summary.status).toBe('error');
    expect(b.pageSummary).not.toHaveBeenCalled();
  });

  it('stores the result for the active page', async () => {
    const id = useUI.getState().newTab();
    await useUI.getState().navigate(id, 'https://example.com/post');
    b.pageSummary.mockResolvedValue({ title: 'T', sentences: ['Bir cümle.'], word_count: 42 });
    await useUI.getState().summarize();
    expect(b.pageSummary).toHaveBeenCalledWith('https://example.com/post', expect.any(String));
    expect(useUI.getState().summary).toMatchObject({ status: 'done', result: { word_count: 42 } });
  });

  it('surfaces backend failures', async () => {
    const id = useUI.getState().newTab();
    await useUI.getState().navigate(id, 'https://example.com/');
    b.pageSummary.mockRejectedValue({ code: 'net', message: 'bağlantı kurulamadı' });
    await useUI.getState().summarize();
    expect(useUI.getState().summary).toMatchObject({ status: 'error', error: 'bağlantı kurulamadı' });
  });
});

describe('updates', () => {
  it('reports "up to date" when nothing is new', async () => {
    b.refreshFilters.mockResolvedValue(null);
    await useUI.getState().checkUpdates();
    expect(useUI.getState().updater.stage).toBe('current');
  });

  it('keeps what the shell answered, and still says that the filters were renewed', async () => {
    b.refreshFilters.mockResolvedValue({ serial: 2, version: '1', rules: 10, exceptions: 0, skipped: 0 });
    b.updateCheck.mockResolvedValue({ ...NO_UPDATE, stage: 'found', version: '0.2.0' });
    await useUI.getState().checkUpdates();
    expect(useUI.getState().updater.version).toBe('0.2.0');
    expect(useUI.getState().toast).toContain('10');
  });
});

describe('native page events', () => {
  const seed = () =>
    useUI.setState({
      vault: makeVault(),
      phase: 'unlocked',
      tabs: [makeTab({ id: 'a', url: 'https://a.example/' }), makeTab({ id: 'p', url: 'https://p.example/', isPrivate: true })],
      activeTabId: 'a',
    });
  const tabOf = (id: string) => useUI.getState().tabs.find((t) => t.id === id)!;

  it('follows the page: location and title land on the right tab only', () => {
    seed();
    useUI.getState().applyPaneEvent({ kind: 'location', id: 'a', url: 'https://a.example/next' });
    useUI.getState().applyPaneEvent({ kind: 'title', id: 'a', title: '  Sonraki sayfa  ' });
    expect(tabOf('a')).toMatchObject({ url: 'https://a.example/next', title: 'Sonraki sayfa' });
    expect(tabOf('p').url).toBe('https://p.example/');
  });

  it('ignores empty titles and unknown tabs', () => {
    seed();
    useUI.getState().applyPaneEvent({ kind: 'title', id: 'a', title: '   ' });
    useUI.getState().applyPaneEvent({ kind: 'location', id: 'zzz', url: 'https://x.example/' });
    expect(tabOf('a').title).toBe('a.example');
    expect(useUI.getState().tabs).toHaveLength(2);
  });

  it('a blocked navigation reverts the tab and tells the user', () => {
    seed();
    useUI.getState().applyPaneEvent({ kind: 'blocked', id: 'a', url: 'https://bad.example/x', current: 'https://a.example/' });
    expect(tabOf('a').url).toBe('https://a.example/');
    expect(useUI.getState().toast).toContain('bad.example');
  });

  it('a blocked first load shows the shield error in the tab', () => {
    seed();
    useUI.getState().applyPaneEvent({ kind: 'blocked', id: 'a', url: 'https://bad.example/', current: '' });
    expect(tabOf('a').error).toEqual({ code: 'blocked', url: 'https://bad.example/' });
  });

  it('a page asking for the ring opens it at window coordinates', () => {
    seed();
    const seen: Array<{ x: number; y: number }> = [];
    const on = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener('kuzgun:open-ring', on);
    useUI.getState().applyPaneEvent({ kind: 'ring', id: 'a', x: 10, y: 20 });
    window.removeEventListener('kuzgun:open-ring', on);
    expect(seen).toEqual([{ x: 10, y: 20 }]); // no pane box known in tests → offset 0
  });

  it('load errors show on the tab and clear when the page loads', () => {
    seed();
    useUI.getState().applyPaneEvent({ kind: 'load_error', id: 'a', url: 'https://a.example/', code: 'dns' });
    expect(tabOf('a').error).toEqual({ code: 'dns', url: 'https://a.example/' });
    useUI.getState().applyPaneEvent({ kind: 'loaded', id: 'a' });
    expect(tabOf('a').error).toBeNull();
  });

  it('a popup opens next to its opener and inherits privacy', () => {
    seed();
    useUI.getState().applyPaneEvent({ kind: 'open_tab', id: 'p', url: 'https://pop.example/' });
    const [, , popup] = useUI.getState().tabs;
    expect(popup).toMatchObject({ url: 'https://pop.example/', isPrivate: true });
    expect(useUI.getState().activeTabId).toBe(popup!.id);
  });

  it('a window a page opened becomes the tab the shell waits for, keeps its page awake, and goes back to it', () => {
    seed();
    const ui = () => useUI.getState();
    ui().selectTab('a');
    ui().applyPaneEvent({ kind: 'open_tab', id: 'a', url: 'https://giris.example/', window: 'w1' });
    expect(ui().activeTabId).toBe('w1');
    expect(tabOf('w1')).toMatchObject({ popup: true, from: 'a', url: 'https://giris.example/' });
    expect(busyPage(tabOf('a'), [])).toBe(true);
    ui().applyPaneEvent({ kind: 'gesture', id: 'w1', gesture: 'close' });
    expect(ui().activeTabId).toBe('a');
    expect(busyPage(tabOf('a'), [])).toBe(false);
    // A sign-in that is over is not a page to come back to.
    const n = ui().tabs.length;
    ui().reopenTab();
    expect(ui().tabs).toHaveLength(n);
  });

  it('links pressed with the middle button open behind the page, in the order they were pressed', () => {
    seed();
    const ui = () => useUI.getState();
    ui().selectTab('a');
    for (const n of [1, 2]) {
      ui().applyPaneEvent({ kind: 'open_tab', id: 'a', url: `https://b.example/${n}`, behind: true });
    }
    expect(ui().activeTabId).toBe('a');
    expect(ui().tabs.slice(1, 3).map((t) => [t.url, t.asleep])).toEqual([['https://b.example/1', false], ['https://b.example/2', false]]);
    // A plain one comes to the front.
    ui().applyPaneEvent({ kind: 'open_tab', id: 'a', url: 'https://b.example/3' });
    expect(tabOf(ui().activeTabId!).url).toBe('https://b.example/3');
  });

  it('a shortcut pressed inside a page takes the keyboard back and runs', () => {
    seed();
    useUI.getState().applyPaneEvent({ kind: 'shortcut', id: 'a', action: 'palette' });
    expect(b.shellFocus).toHaveBeenCalled();
    expect(useUI.getState().paletteOpen).toBe(true);
    useUI.getState().applyPaneEvent({ kind: 'shortcut', id: 'a', action: 'next_tab' });
    useUI.getState().commitSwitcher();
    expect(useUI.getState().activeTabId).toBe('p');
  });

  it('Ctrl+Shift+X inside a page toggles Ghost Mode', async () => {
    seed();
    useUI.getState().applyPaneEvent({ kind: 'ghost' });
    await vi.waitFor(() => expect(useUI.getState().ghost).toBe(true));
    expect(b.ghostBurn).toHaveBeenCalledWith(false);
    expect(useUI.getState().tabs.every((t) => !t.isPrivate)).toBe(true);
  });
});

describe('pinned tabs and workspace labels', () => {
  it('pinned tabs move to the front and survive "close others"', () => {
    const a = useUI.getState().newTab();
    const c = useUI.getState().newTab();
    const d = useUI.getState().newTab();
    useUI.getState().togglePin(d);
    expect(useUI.getState().tabs.map((t) => t.id)).toEqual([d, a, c]);
    useUI.getState().closeOtherTabs(c);
    expect(useUI.getState().tabs.map((t) => t.id)).toEqual([d, c]);
  });

  it('stores the label on the tab', () => {
    const a = useUI.getState().newTab();
    useUI.getState().setTag(a, 'work');
    expect(useUI.getState().tabs[0]!.tag).toBe('work');
  });
});

describe('memory saver', () => {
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

  it('sleeps only idle, unpinned, public, silent background tabs', async () => {
    seed();
    b.panesAudible.mockResolvedValue(['music']);
    await useUI.getState().sleepIdleTabs();
    expect(asleep()).toEqual(['idle']);
  });

  it('keeps everything when the audio check fails or the feature is off', async () => {
    seed();
    b.panesAudible.mockRejectedValue(new Error('x'));
    await useUI.getState().sleepIdleTabs();
    expect(asleep()).toEqual([]);
    const vault = makeVault();
    vault.data.settings.memory_saver = false;
    useUI.setState({ vault });
    await useUI.getState().sleepIdleTabs();
    expect(asleep()).toEqual([]);
  });

  it('selecting a sleeping tab wakes it', async () => {
    seed();
    await useUI.getState().sleepIdleTabs();
    useUI.getState().selectTab('idle');
    expect(asleep()).not.toContain('idle');
  });

  it('keeps no more than MAX_LIVE_PAGES webviews alive', () => {
    for (let i = 0; i < MAX_LIVE_PAGES + 3; i++) useUI.getState().newTab({ url: `https://s${i}.example/` });
    const { tabs, activeTabId } = useUI.getState();
    expect(tabs.filter((t) => !t.asleep)).toHaveLength(MAX_LIVE_PAGES);
    expect(tabs.find((t) => t.id === activeTabId)!.asleep).toBe(false);
  });
});

describe('history', () => {
  it('records a visit after the title settles, never for private tabs', async () => {
    vi.useFakeTimers();
    try {
      b.historyRecord.mockResolvedValue({ url: 'https://a.example/', title: 'A', last_visit_ms: 1, visits: 1 });
      useUI.setState({ vault: makeVault(), phase: 'unlocked' });
      const a = useUI.getState().newTab();
      const p = useUI.getState().newTab({ isPrivate: true });
      await useUI.getState().navigate(a, 'a.example');
      await useUI.getState().navigate(p, 'secret.example');
      useUI.getState().applyPaneEvent({ kind: 'title', id: a, title: 'A' });
      await vi.advanceTimersByTimeAsync(VISIT_DELAY_MS + 10);
      expect(b.historyRecord.mock.calls).toEqual([['https://a.example/', 'A']]);
      expect(useUI.getState().vault!.data.history.map((h) => h.url)).toEqual(['https://a.example/']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('session restore', () => {
  const session = [
    { url: 'https://pinned.example/', title: 'Sabit', pinned: true, tag: null },
    { url: 'https://one.example/', title: 'Bir', pinned: false, tag: 'work' },
  ];

  it('brings pinned tabs back and offers the rest, without waking pages', async () => {
    b.vaultUnlock.mockResolvedValue(makeVault({ session }));
    await useUI.getState().unlock('pw');
    let s = useUI.getState();
    expect(s.tabs.map((t) => [t.title, t.pinned])).toEqual([['Sabit', true], ['Yeni sekme', false]]);
    expect(s.restore).toEqual([session[1]]);
    s.restoreSession();
    s = useUI.getState();
    expect(s.restore).toBeNull();
    expect(s.tabs.map((t) => t.title)).toEqual(['Sabit', 'Bir']);
    expect(s.tabs[1]).toMatchObject({ tag: 'work', asleep: false });
    expect(s.activeTabId).toBe(s.tabs[1]!.id);
  });

  it('saves only public web tabs, and does not erase an unanswered offer', async () => {
    vi.useFakeTimers();
    try {
      b.vaultUnlock.mockResolvedValue(makeVault({ session: [session[1]!] }));
      await useUI.getState().unlock('pw');
      await vi.advanceTimersByTimeAsync(SESSION_DELAY_MS + 10);
      expect(b.sessionSave).not.toHaveBeenCalled(); // an empty browser must not erase the offer

      useUI.getState().newTab({ url: 'https://two.example/' });
      useUI.getState().newTab({ url: 'https://secret.example/', isPrivate: true });
      await vi.advanceTimersByTimeAsync(SESSION_DELAY_MS + 10);
      expect(b.sessionSave).toHaveBeenLastCalledWith([
        { url: 'https://two.example/', title: 'two.example', pinned: false, tag: null },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('"Oturumu Temizle" closes every tab and wipes native traces', async () => {
    b.sessionClear.mockResolvedValue(makeVault());
    useUI.setState({ vault: makeVault(), phase: 'unlocked', events: [ev(1)], downloads: [{ id: 1, pane: 'x', file_name: 'a', host: 'h', received: 1, total: 1, state: 'ready' }] });
    useUI.getState().newTab({ url: 'https://a.example/' });
    useUI.getState().togglePin(useUI.getState().tabs[0]!.id);
    await useUI.getState().clearSession(true);
    const s = useUI.getState();
    expect(b.sessionClear).toHaveBeenCalledWith(true);
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0]).toMatchObject({ url: '', pinned: false });
    expect(s).toMatchObject({ events: [], downloads: [], restore: null });
  });
});

describe('bookmarks and per-site shield', () => {
  it('the star saves once, then opens the entry for editing', async () => {
    const saved = makeVault({ bookmarks: [{ id: 'k', title: 'a.example', url: 'https://a.example/', created_ms: 1, folder: '' }] });
    b.addBookmark.mockResolvedValue(saved);
    useUI.setState({ vault: makeVault(), phase: 'unlocked' });
    useUI.getState().newTab({ url: 'https://a.example/' });
    await useUI.getState().bookmarkCurrent();
    expect(b.addBookmark).toHaveBeenCalledWith('a.example', 'https://a.example/', '');
    await useUI.getState().bookmarkCurrent();
    expect(b.addBookmark).toHaveBeenCalledTimes(1);
    expect(useUI.getState()).toMatchObject({ panel: 'bookmarks', editingBookmark: 'k' });
  });

  it('switching the shield for a site reopens the pages that belong to it', async () => {
    b.shieldSetSite.mockResolvedValue(makeVault({ shield_exceptions: ['a.example'] }));
    useUI.setState({ vault: makeVault(), phase: 'unlocked' });
    const id = useUI.getState().newTab({ url: 'https://www.a.example/x' });
    await useUI.getState().setSiteShield('https://www.a.example/x', false);
    expect(b.shieldSetSite).toHaveBeenCalledWith('https://www.a.example/x', false);
    expect(b.panesReset).toHaveBeenCalledWith([id]);
  });

  it('only one overlay is open at a time', () => {
    useUI.getState().setPanel('bookmarks');
    useUI.getState().setPalette(true);
    expect(useUI.getState()).toMatchObject({ panel: null, paletteOpen: true });
    useUI.getState().setShieldOpen(true);
    expect(useUI.getState()).toMatchObject({ paletteOpen: false, shieldOpen: true });
  });
});

describe('entering the current address again', () => {
  it('reloads the page and keeps its title', async () => {
    useUI.setState({ phase: 'unlocked', tabs: [makeTab({ id: 'a', url: 'https://a.example/', title: 'Sayfa başlığı' })], activeTabId: 'a' });
    await useUI.getState().navigate('a', 'https://a.example/');
    expect(bridge.paneHistory).toHaveBeenCalledWith('a', 'reload');
    expect(useUI.getState().tabs[0]!.title).toBe('Sayfa başlığı');
  });

  it('does not ask to reload a page that has no webview yet', async () => {
    useUI.setState({ phase: 'unlocked', tabs: [makeTab({ id: 'a', url: 'https://a.example/', asleep: true })], activeTabId: 'a' });
    vi.mocked(bridge.paneHistory).mockClear();
    await useUI.getState().navigate('a', 'https://a.example/');
    expect(bridge.paneHistory).not.toHaveBeenCalled();
    expect(useUI.getState().tabs[0]!.asleep).toBe(false);
  });
});
