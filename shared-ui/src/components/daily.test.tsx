import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { bridge } from '../lib/bridge';
import { groupTabs } from '../lib/groups';
import { panes } from '../lib/panes';
import { snoozeChoices } from '../lib/snooze';
import { connectionHere } from './AddressBar';
import { ErrorPage } from './ErrorPage';
import { isLive, makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { Tab, VaultData } from '../lib/types';
import volumeSource from '../../../core-vault/src/page_scripts/volume.js?raw';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const tab = (id: string, url = `https://${id}.example/`, over: Partial<Tab> = {}) => makeTab({ id, url, title: id, ...over });
const ui = () => useUI.getState();

function unlocked(tabs: Tab[], data: Partial<VaultData> = {}) {
  useUI.setState({ vault: makeVault(data), phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
}

async function bootApp() {
  b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '0.2.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
  b.vaultSnapshot.mockResolvedValue(makeVault());
  b.snoozeWakeDue.mockResolvedValue({ tabs: [], view: makeVault() });
  render(<App />);
  await screen.findByTestId('browser');
  return userEvent.setup();
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
});

it('keeps the native tab list stable while only titles change', async () => {
  await bootApp();
  act(() => unlocked([tab('a'), tab('b')]));
  const publish = vi.spyOn(panes, 'setTabs');
  try {
    act(() => useUI.setState({ tabs: [ui().tabs[0]!, { ...ui().tabs[1]!, title: 'Updated' }] }));
    expect(publish).not.toHaveBeenCalled();
    act(() => useUI.setState({ tabs: [ui().tabs[0]!, { ...ui().tabs[1]!, isPrivate: true }] }));
    expect(publish).toHaveBeenCalledTimes(1);
    expect(panes.allowsThumbnail('b')).toBe(false);
    act(() => useUI.setState({ ghost: true }));
    expect(publish).toHaveBeenLastCalledWith([]);
  } finally {
    publish.mockRestore();
  }
});

describe('tab sound', () => {
  const play = (id: string) => ui().applyPaneEvent({ kind: 'audio', id, playing: true, muted: false });

  it('turns older tabs down while a newer one plays, and back up after', () => {
    unlocked([tab('a'), tab('b', undefined, { volume: 80 })]);
    play('b');
    expect(b.paneSetAudio).toHaveBeenLastCalledWith('b', false, 80);
    play('a');
    expect(b.paneSetAudio).toHaveBeenLastCalledWith('b', false, 16);
    ui().applyPaneEvent({ kind: 'audio', id: 'a', playing: false, muted: false });
    expect(b.paneSetAudio).toHaveBeenLastCalledWith('b', false, 80);
  });

  it('leaves volumes alone when ducking is off', () => {
    unlocked([tab('a'), tab('b')], { settings: { ...makeVault().data.settings, auto_duck: false } });
    play('b');
    play('a');
    expect(b.paneSetAudio).not.toHaveBeenCalled();
    ui().toggleMute('a');
    expect(b.paneSetAudio).toHaveBeenLastCalledWith('a', true, 100);
    ui().setVolume('a', 35);
    expect(b.paneSetAudio).toHaveBeenLastCalledWith('a', false, 35);
  });

  it('turns a tab up to three times the page’s own loudness and no further, and puts it back after a reload', () => {
    unlocked([tab('a')]);
    ui().setVolume('a', 250);
    expect(ui().tabs[0]!.volume).toBe(250);
    expect(b.paneSetAudio).toHaveBeenLastCalledWith('a', false, 250);
    ui().setVolume('a', 900);
    expect(ui().tabs[0]!.volume).toBe(300);
    expect(b.paneSetAudio).toHaveBeenLastCalledWith('a', false, 300);
    ui().setVolume('a', -20);
    expect(ui().tabs[0]!.volume).toBe(0);
  });

  it('keeps the page’s own volume while scaling what is heard', () => {
    const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume')!;
    const heard = (el: HTMLMediaElement) => own.get!.call(el) as number;
    (new Function(`return ${volumeSource}`)() as () => void)();
    const set = (window as unknown as { __kzVolume: (f: number) => void }).__kzVolume;
    const video = document.body.appendChild(document.createElement('video'));
    video.volume = 0.8;
    set(0.5);
    expect(video.volume).toBe(0.8);
    expect(heard(video)).toBeCloseTo(0.4);
    video.volume = 0.6;
    expect(heard(video)).toBeCloseTo(0.3);
    set(1);
    expect(heard(video)).toBeCloseTo(0.6);
    video.remove();
  });
});

describe('imitation addresses', () => {
  it('holds the page back until the user decides', async () => {
    unlocked([tab('a')]);
    ui().applyPaneEvent({ kind: 'lookalike', id: 'a', url: 'https://paypa1.com/', shown: 'paypa1.com', imitates: 'paypal.com' });
    expect(isLive(ui().tabs[0]!)).toBe(false);
    await ui().proceedLookalike('a');
    expect(b.lookalikeAllow).toHaveBeenCalledWith('https://paypa1.com/');
    expect(ui().tabs[0]!.error).toBeNull();
    expect(isLive(ui().tabs[0]!)).toBe(true);
  });

  it('marks the letters that differ, and speaks of no safe connection', () => {
    unlocked([{ ...tab('a'), url: 'https://paypa1.com/' }]);
    expect(connectionHere(ui().tabs[0])).toBe('sealed');
    ui().applyPaneEvent({ kind: 'lookalike', id: 'a', url: 'https://paypa1.com/', shown: 'paypa1.com', imitates: 'paypal.com' });
    expect(connectionHere(ui().tabs[0])).toBeNull();
    const { container } = render(<ErrorPage tab={ui().tabs[0]!} />);
    expect([...container.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['1']);
  });

  // The page typed away from may finish loading after the next address was stopped.
  it('keeps the warning when the previous page finishes late', () => {
    unlocked([tab('a')]);
    ui().applyPaneEvent({ kind: 'lookalike', id: 'a', url: 'https://paypa1.com/', shown: 'paypa1.com', imitates: 'paypal.com' });
    ui().applyPaneEvent({ kind: 'loaded', id: 'a' });
    expect(ui().tabs[0]!.error?.code).toBe('lookalike');
    ui().applyPaneEvent({ kind: 'insecure', id: 'a', url: 'http://example.com/' });
    ui().applyPaneEvent({ kind: 'loaded', id: 'a' });
    expect(ui().tabs[0]!.error?.code).toBe('insecure');
    // A failed load is disproved by one that completes.
    ui().applyPaneEvent({ kind: 'load_error', id: 'a', url: 'http://example.com/', code: 'dns' });
    ui().applyPaneEvent({ kind: 'loaded', id: 'a' });
    expect(ui().tabs[0]!.error).toBeNull();
  });
});

describe('arranging tabs', () => {
  it('reorders by dropping and splits by side', () => {
    unlocked([tab('a'), tab('b'), tab('c')]);
    ui().moveTab('a', 'c');
    expect(ui().tabs.map((t) => t.id)).toEqual(['b', 'c', 'a']);
    ui().moveTab('a', 'b');
    expect(ui().tabs.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    ui().splitWith('c', 'left');
    expect(ui().split).toMatchObject({ enabled: true, left: 'c', right: 'a' });
    ui().splitWith('b', 'right');
    expect(ui().split).toMatchObject({ left: 'c', right: 'b' });
  });

  it('pairs the open tab with the page used last', () => {
    unlocked([tab('blank', ''), tab('old', undefined, { lastActive: 1 }), tab('last', undefined, { lastActive: 5 }), tab('now', undefined, { lastActive: 9 })]);
    useUI.setState({ activeTabId: 'now' });
    ui().splitWith('now', 'right');
    expect(ui().split).toMatchObject({ left: 'last', right: 'now' });
  });

  it('offers drop zones while a tab is dragged', async () => {
    await bootApp();
    act(() => useUI.setState({ tabs: [tab('a'), tab('b')], activeTabId: 'a' }));
    act(() => ui().setDragTab('b'));
    fireEvent.drop(screen.getByTestId('drop-zones').querySelector('[data-side="right"]')!);
    expect(ui().split).toMatchObject({ enabled: true, left: 'a', right: 'b' });
    expect(screen.queryByTestId('drop-zones')).toBeNull();
  });

  it('groups tabs of one site without moving the others', () => {
    const rows = groupTabs([tab('a', 'https://x.example/1'), tab('b'), tab('c', 'https://x.example/2'), tab('d', '')], true);
    expect(rows.map((r) => ('group' in r ? `${r.group.name}:${r.group.tabs.map((t) => t.id).join('')}` : r.tab.id))).toEqual([
      'x.example:ac',
      'b',
      'd',
    ]);
  });
});

describe('later', () => {
  it('offers sensible times', () => {
    const friday = new Date(2026, 11, 4, 20, 30);
    const choices = snoozeChoices(friday);
    expect(choices.map((c) => c.label)).toEqual(['1 saat sonra', 'Yarın sabah 09.00', 'Pazartesi 09.00']);
    expect(new Date(choices[2]!.at)).toEqual(new Date(2026, 11, 7, 9, 0));
  });

  it('puts a tab away in the vault and refuses a private one', async () => {
    unlocked([tab('a'), tab('b', undefined, { isPrivate: true })]);
    b.snoozeTab.mockResolvedValue(makeVault());
    await ui().snooze('b', Date.now() + 60_000);
    expect(b.snoozeTab).not.toHaveBeenCalled();
    await ui().snooze('a', 99);
    expect(b.snoozeTab).toHaveBeenCalledWith('https://a.example/', 'a', 99);
    expect(ui().tabs.map((t) => t.id)).toEqual(['b']);
  });

  it('brings the tab forward when its countdown ends', () => {
    unlocked([tab('a'), tab('b')]);
    ui().setAlarm('b', 5);
    ui().fireAlarms();
    expect(ui().activeTabId).toBe('a');
    useUI.setState({ tabs: ui().tabs.map((t) => (t.id === 'b' ? { ...t, alarmAt: Date.now() - 1 } : t)) });
    ui().fireAlarms();
    expect(ui().activeTabId).toBe('b');
    expect(ui().toast).toBe('Süre doldu: b');
  });
});

describe('screen capture protection', () => {
  it('is on only while secrets or a private page are shown', async () => {
    b.passwordsHealth.mockResolvedValue([]);
    await bootApp();
    expect(b.windowCaptureGuard).not.toHaveBeenCalled();
    act(() => ui().setPanel('records'));
    expect(b.windowCaptureGuard).toHaveBeenLastCalledWith(true);
    act(() => ui().setPanel('bookmarks'));
    expect(b.windowCaptureGuard).toHaveBeenLastCalledWith(false);
    act(() => void ui().newTab({ isPrivate: true }));
    expect(b.windowCaptureGuard).toHaveBeenLastCalledWith(true);
  });
});

import SettingsPage from '../features/settings/SettingsPage';

describe('changing settings', () => {
  const bar = () => screen.getByRole('switch', { name: 'Alt durum çubuğu' });
  const rail = () => screen.getByRole('switch', { name: 'Dikey sekmeler' });
  const saved = () => ui().vault!.data.settings;

  it('keeps the first change when a second one is made before it is saved', async () => {
    unlocked([tab('a')]);
    const answers: (() => void)[] = [];
    b.updateSettings.mockImplementation((settings) => new Promise((done) => answers.push(() => done(makeVault({ settings })))));
    render(<SettingsPage />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Sekmeler ve düzen' }));
    await user.click(bar());
    await user.click(rail());
    expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ show_status_bar: false, vertical_tabs: true }));
    // The answer to the older change arrives last on screen: it must not take the newer one back.
    await act(async () => answers[0]!());
    expect(saved()).toMatchObject({ show_status_bar: false, vertical_tabs: true });
    await act(async () => answers[1]!());
    expect(saved()).toMatchObject({ show_status_bar: false, vertical_tabs: true });
  });

  it('puts the switch back when the change cannot be saved', async () => {
    unlocked([tab('a')]);
    b.updateSettings.mockRejectedValue({ code: 'io', message: 'disk dolu' });
    render(<SettingsPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Sekmeler ve düzen' }));
    await userEvent.setup().click(bar());
    expect(bar()).toHaveAttribute('aria-checked', 'true');
    expect(saved().show_status_bar).toBe(true);
  });
});

describe('a site that is not reached', () => {
  const copy = { id: 'k1', url: 'https://haber.example/yazi', title: 'Yazı', saved_ms: 1_790_000_000_000, excerpt: '', bytes: 900 };
  const lost = (code: 'offline' | 'crashed', url = copy.url) => {
    unlocked([{ ...tab('a'), url }]);
    ui().applyPaneEvent(code === 'crashed' ? { kind: 'crashed', id: 'a', frozen: false } : { kind: 'load_error', id: 'a', url, code });
    return render(<ErrorPage tab={ui().tabs[0]!} />);
  };

  it('offers the saved copy of the very page', async () => {
    b.bagList.mockResolvedValue([copy]);
    b.bagRead.mockResolvedValue({ url: copy.url, title: 'Yazı', saved_ms: copy.saved_ms, blocks: [{ tag: 'p', text: 'Saklanan satır' }] });
    lost('offline');
    fireEvent.click(await screen.findByRole('button', { name: 'Kopyayı oku' }));
    expect(await screen.findByText('Saklanan satır')).toBeInTheDocument();
  });

  it('offers the bag when only other pages are in it, and nothing when it is empty or the page itself failed', async () => {
    b.bagList.mockResolvedValue([copy]);
    const first = lost('offline', 'https://baska.example/');
    fireEvent.click(await screen.findByRole('button', { name: 'Çantayı aç' }));
    expect(ui().panel).toBe('bag');
    first.unmount();
    b.bagList.mockClear();
    lost('crashed').unmount();
    expect(b.bagList).not.toHaveBeenCalled();
    b.bagList.mockResolvedValue([]);
    lost('offline');
    await waitFor(() => expect(b.bagList).toHaveBeenCalled());
    expect(screen.queryByTestId('saved-here')).toBeNull();
  });
});
