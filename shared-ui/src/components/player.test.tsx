// The small player of the page in front, and finding commands by what people call them.
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MediaDrawer from './MediaDrawer';
import { CommandPaletteInPage, paletteItems } from './CommandPalette';
import { TopBar } from './Chrome';
import { bridge } from '../lib/bridge';
import { firstChoice, searchPalette } from '../lib/palette';
import { fold, nearly } from '../lib/suggest';
import { clockOf } from '../lib/telemetry';
import { makeTab, resetUIForTests, SUSPEND_AFTER_MS, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import { ActionIcon } from '../features/actions/run';
import type { Tab } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const tab = (id: string, over: Partial<Tab> = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });
const show = (tabs: Tab[], settings = {}) => {
  const vault = makeVault();
  useUI.setState({ vault: { ...vault, data: { ...vault.data, settings: { ...vault.data.settings, ...settings } } }, phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
};
const button = () => screen.queryByRole('button', { name: /^Küçük oynatıcı \(video\)/ });

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('small player', () => {
  for (const compact_bar of [true, false]) {
    it(`is offered in the ${compact_bar ? 'single' : 'classic'} row only for a page that shows a video`, async () => {
      show([tab('a', { playing: true }), tab('b')], { compact_bar });
      render(<TopBar />);
      await waitFor(() => expect(b.panePlayer).toHaveBeenCalledWith('a', null, true));
      expect(button(), 'sound alone is no video').toBeNull();
      act(() => ui().applyPaneEvent({ kind: 'film', id: 'b', url: 'https://b.example/' }));
      expect(button(), 'the video of another tab').toBeNull();
      act(() => ui().applyPaneEvent({ kind: 'film', id: 'a', url: 'https://a.example/previous' }));
      expect(button(), 'the page that was left').toBeNull();
      act(() => ui().applyPaneEvent({ kind: 'film', id: 'a', url: 'https://a.example/' }));
      await userEvent.click(button()!);
      expect(b.panePlayer).toHaveBeenLastCalledWith('a', null);
      // The next address starts anew.
      act(() => ui().applyPaneEvent({ kind: 'location', id: 'a', url: 'https://a.example/2' }));
      expect(button()).toBeNull();
    });
  }

  it('measures where its button stands only when there is a list to open there', async () => {
    show([tab('a'), tab('b')]);
    b.panePlayer.mockImplementation((async (_: string, film: number | null, look = false) =>
      look ? { state: 'ready', url: 'https://a.example/' } : film === null ? { state: 'many', films: [{ film: 4, paused: false, time: 1, duration: 2 }, { film: 9, paused: true, time: 0, duration: 0 }] } : { state: 'on' }) as typeof bridge.panePlayer);
    const read = vi.spyOn(HTMLButtonElement.prototype, 'getBoundingClientRect');
    const mine = () => read.mock.contexts.filter((e) => /^Küçük oynatıcı/.test((e as HTMLElement).getAttribute('aria-label') ?? '')).length;
    try {
      render(<TopBar />);
      await waitFor(() => expect(button()).not.toBeNull());
      for (let i = 0; i < 5; i++) {
        act(() => useUI.setState({ activeTabId: 'b' }));
        act(() => useUI.setState({ activeTabId: 'a' }));
      }
      expect(button()).not.toBeNull();
      expect(mine(), 'nothing is open').toBe(0);
      await userEvent.click(button()!);
      await screen.findByRole('menu', { name: 'Hangi video?' });
      expect(mine()).toBeGreaterThan(0);
    } finally {
      read.mockRestore();
    }
  });

  it('does not take the answer of the page that is being left', async () => {
    show([tab('a')]);
    b.panePlayer.mockResolvedValue({ state: 'ready', url: 'https://a.example/film' });
    render(<TopBar />);
    await act(() => ui().lookForFilm('a'));
    expect(button()).toBeNull();
  });

  it('offers only the videos of the page in front when there are several', async () => {
    show([tab('a'), tab('gizli', { isPrivate: true })]);
    b.panePlayer.mockImplementation((async (_: string, film: number | null, look = false) =>
      look ? { state: 'ready', url: 'https://a.example/' } : film === null ? { state: 'many', films: [{ film: 4, paused: false, time: 65, duration: 130 }, { film: 9, paused: true, time: 0, duration: 0 }] } : { state: 'on' }) as typeof bridge.panePlayer);
    render(<TopBar />);
    await waitFor(() => expect(button()).not.toBeNull());
    await userEvent.click(button()!);
    const menu = await screen.findByRole('menu', { name: 'Hangi video?' });
    expect(menu.textContent).toContain('1:05 / 2:10');
    expect(menu.textContent).not.toContain('gizli');
    await userEvent.click(screen.getByRole('menuitem', { name: /Video 2/ }));
    expect(b.panePlayer).toHaveBeenLastCalledWith('a', 9);
    expect(ui().panel).toBeNull();
  });

  it('says why it did not open, and leaves nothing behind a lock', async () => {
    show([tab('a')]);
    for (const [state, said] of [['refused', 'izin vermiyor'], ['embedded', 'gömülüyse'], ['waiting', 'yüklenmedi'], ['none', 'video yok']] as const) {
      b.panePlayer.mockResolvedValue({ state });
      await ui().pressPlayer();
      expect(ui().toast).toContain(said);
    }
    let answer = (_: { state: 'on' }) => {};
    b.panePlayer.mockReturnValue(new Promise((done) => (answer = done)));
    const pressed = ui().pressPlayer();
    useUI.setState({ ghost: true });
    answer({ state: 'on' });
    await pressed;
    expect(b.paneFloat).toHaveBeenCalledWith('a', 'end');
  });

  it.each(['on', 'playing'] as const)('keeps a page awake while its video plays, in the small player or silently in the page (%s)', async (where) => {
    const old = Date.now() - 10 * 60 * 60_000;
    show([tab('a'), tab('b', { lastActive: old, muted: true }), tab('c', { lastActive: old })], { memory_saver: true });
    b.paneFloat.mockImplementation((async (id: string) => (id === 'b' ? where : 'none')) as typeof bridge.paneFloat);
    b.paneSuspend.mockResolvedValue(true);
    expect(Date.now() - old).toBeGreaterThan(SUSPEND_AFTER_MS);
    await ui().suspendIdleTabs();
    expect(b.paneSuspend).toHaveBeenCalledWith('c');
    expect(b.paneSuspend).not.toHaveBeenCalledWith('b');
    useUI.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === 'b' ? { ...t, lastActive: old } : t)) }));
    await ui().sleepIdleTabs();
    expect(ui().tabs.find((t) => t.id === 'b')!.asleep).toBe(false);
  });

  it('keeps private pages out of the list of players', async () => {
    show([tab('a'), tab('gizli', { isPrivate: true })]);
    b.paneTool.mockResolvedValue([{ i: 0, video: true, film: 1, paused: false, time: 1, duration: 2, src: '' }]);
    b.mediaStreams.mockResolvedValue([]);
    render(<MediaDrawer />);
    expect((await screen.findAllByTestId('player')).map((p) => p.textContent)).toEqual([expect.stringContaining('a')]);
    expect(b.paneTool).not.toHaveBeenCalledWith('gizli', 'media');
    act(() => useUI.setState({ activeTabId: 'gizli' }));
    await waitFor(() => expect(screen.getAllByTestId('player')).toHaveLength(2));
  });

  it('tells hours from minutes', () => expect([clockOf(5), clockOf(725), clockOf(3725)]).toEqual(['0:05', '12:05', '1:02:05']));
});

describe('finding a command', () => {
  const first = (query: string) => searchPalette(paletteItems(), query)[0]?.title;

  it('goes by what people call it, whatever the letters', () => {
    show([tab('a')]);
    for (const [query, title] of [
      ['küçük oynatıcı', 'Küçük oynatıcı'], ['küçük video', 'Küçük oynatıcı'], ['köşede izle', 'Küçük oynatıcı'], ['pencere içinde pencere', 'Küçük oynatıcı'],
      ['PİP', 'Küçük oynatıcı'], ['pip', 'Küçük oynatıcı'], ['RESIM ICINDE', 'Küçük oynatıcı'], ['mini oynatıcı', 'Küçük oynatıcı'], ['mini  mod', 'Mini mod'],
      ['İNDİRİLENLER', 'İndirme'], ['klasörde aç', 'İndirme'], ['kapanan sekme', 'Kapatılan'], ['geri getir', 'Kapatılan'], ['reklam', 'Kalkan'], ['şifreler', 'Parolalar'],
      ['sifreler', 'Parolalar'], ['sessize al', 'Sekmeyi sessize al'], ['ekran alıntısı', 'Ekran görüntüsü'], ['yan yana', 'Bölünmüş'], ['hata raporu', 'Sistem Durumu'],
      ['kücük oynatci', 'Küçük oynatıcı'], ['indirlenler', 'İndirme'],
    ] as const) expect(first(query), query).toMatch(new RegExp(`^${title}`));
    expect(searchPalette(paletteItems(), 'telefona gönder').map((i) => i.title)).toContain('Telefona dosya veya metin gönder');
  });

  it('never runs what deletes something before it was chosen', async () => {
    show([tab('a')]);
    const rows = searchPalette(paletteItems(), 'geçmişi temizle');
    expect(rows[0]).toMatchObject({ danger: true });
    expect(firstChoice(rows)).toBe(-1);
    render(<CommandPaletteInPage />);
    await userEvent.type(screen.getByRole('combobox'), 'geçmişi temizle{Enter}');
    expect(screen.getByRole('option', { name: 'Geçmişi temizle' })).toHaveAttribute('aria-selected', 'false');
    // Chosen with the arrow it still asks.
    await userEvent.type(screen.getByRole('combobox'), '{ArrowDown}{Enter}');
    expect(ui().toast).toBe('Geçmişin tamamı silinsin mi?');
    expect(b.historyClear).not.toHaveBeenCalled();
  });

  it('forgives one slip in a longer word only', () => {
    expect(nearly('indirlenler', 'indirilenler')).toBe(true);
    expect(nearly('temzile', 'temizle')).toBe(true);
    expect(nearly('viki', 'iki sayfa')).toBe(false);
    expect(nearly('banka', 'temizle')).toBe(false);
    expect(fold('IĞDIR ışık')).toBe('igdir isik');
  });

  it('tells the whole browser in the corner from a video in the corner', () => {
    const [player, mini] = [render(<ActionIcon id="player" />), render(<ActionIcon id="mini" />)];
    expect(player.container.innerHTML).not.toBe(mini.container.innerHTML);
  });
});
