import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from './lib/bridge';
import { resetUIForTests, useUI } from './store';
import { makeVault, resetBridgeMock, STATS } from './test/bridgeMock';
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
    expect(useUI.getState().tabs[0]!.url).toBe('');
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
  it('cannot be enabled with a single tab', () => {
    useUI.getState().newTab();
    useUI.getState().setSplit({ enabled: true });
    expect(useUI.getState().split.enabled).toBe(false);
  });

  it('picks another tab for the second pane and clamps the ratio', () => {
    const a = useUI.getState().newTab();
    const c = useUI.getState().newTab();
    useUI.getState().selectTab(a);
    useUI.getState().setSplit({ enabled: true, ratio: 5 });
    expect(useUI.getState().split).toMatchObject({ enabled: true, secondaryId: c, ratio: 0.8 });
    useUI.getState().setSplit({ ratio: -1 });
    expect(useUI.getState().split.ratio).toBe(0.2);
  });

  it('closing the second-pane tab disables the split', () => {
    useUI.getState().newTab();
    const c = useUI.getState().newTab();
    useUI.getState().selectTab(useUI.getState().tabs[0]!.id);
    useUI.getState().setSplit({ enabled: true });
    useUI.getState().closeTab(c);
    expect(useUI.getState().split.enabled).toBe(false);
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
    expect(b.pageSummary).toHaveBeenCalledWith('https://example.com/post');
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
    b.appUpdateCheck.mockResolvedValue(null);
    await useUI.getState().checkUpdates();
    expect(useUI.getState().toast).toBe('KUZGUN güncel.');
  });

  it('announces a new app version over a filter refresh', async () => {
    b.refreshFilters.mockResolvedValue({ serial: 2, version: '1', rules: 10, exceptions: 0, skipped: 0 });
    b.appUpdateCheck.mockResolvedValue({ version: '0.2.0', current_version: '0.1.0', notes: null, date: null, downloaded: true });
    await useUI.getState().checkUpdates();
    expect(useUI.getState().update?.version).toBe('0.2.0');
    expect(useUI.getState().toast).toContain('0.2.0');
  });
});

describe('native page events', () => {
  const seed = () =>
    useUI.setState({
      vault: makeVault(),
      phase: 'unlocked',
      tabs: [
        { id: 'a', url: 'https://a.example/', title: 'a.example', isPrivate: false },
        { id: 'p', url: 'https://p.example/', title: 'p.example', isPrivate: true },
      ],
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

  it('a blocked first load returns the tab to the start page', () => {
    seed();
    useUI.getState().applyPaneEvent({ kind: 'blocked', id: 'a', url: 'https://bad.example/', current: '' });
    expect(tabOf('a')).toMatchObject({ url: '', title: 'Yeni Sekme' });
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

  it('Ctrl+Shift+X inside a page toggles Ghost Mode', async () => {
    seed();
    useUI.getState().applyPaneEvent({ kind: 'ghost' });
    await vi.waitFor(() => expect(useUI.getState().ghost).toBe(true));
    expect(b.ghostBurn).toHaveBeenCalledWith(false);
    expect(useUI.getState().tabs.every((t) => !t.isPrivate)).toBe(true);
  });
});
