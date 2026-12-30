import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaButton } from '../components/chromeParts';
import { StatusPill } from '../components/StatusPill';
import { TabStrip } from '../components/TabStrip';
import { makeTab, resetUIForTests, useUI } from '.';
import { bridgeModule, makeVault, resetBridgeMock } from '../test/bridgeMock';
import { ASK_MS, forgetAllSound, GAP_MS, HOLD_MS, QUIET_MS } from './sound';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const page = bridgeModule.bridge.paneTool;
const engine = (playing: boolean, id = 'a') => act(() => useUI.getState().applyPaneEvent({ kind: 'audio', id, playing, muted: false }));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const playing = (id = 'a') => useUI.getState().tabs.find((t) => t.id === id)?.playing;
const player = (paused: boolean) => [{ i: 0, video: true, film: 1, paused, time: 3, duration: 200, out: false, src: '' }];

beforeEach(() => {
  vi.useFakeTimers();
  resetUIForTests();
  resetBridgeMock();
  forgetAllSound();
  useUI.setState({
    phase: 'unlocked',
    vault: makeVault(),
    tabs: [makeTab({ id: 'a', url: 'https://a.example/', title: 'Şarkı' }), makeTab({ id: 'b', url: 'https://b.example/', title: 'Öteki' })],
    activeTabId: 'b',
  });
});
afterEach(() => {
  forgetAllSound();
  vi.useRealTimers();
});

describe('whether a tab makes a sound', () => {
  it('counts at once, and a gap between two sounds changes nothing and asks nothing', async () => {
    const seen: (boolean | undefined)[] = [];
    engine(true);
    const off = useUI.subscribe(() => seen.push(playing()));
    for (let i = 0; i < 20; i++) {
      engine(false);
      await pass(GAP_MS - 50);
      engine(true);
      await pass(100);
    }
    off();
    expect(seen).toEqual([]);
    expect(page).not.toHaveBeenCalled();
  });

  it('ends as soon as the page says that the video was paused or is over', async () => {
    page.mockResolvedValue(player(true));
    engine(true);
    const before = vi.getTimerCount();
    engine(false);
    expect(vi.getTimerCount()).toBe(before + 1);
    await pass(GAP_MS);
    expect(playing()).toBe(false);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(before);
  });

  it('goes on through a quiet scene of a film that plays, but not for ever, and asks once a second at most', async () => {
    page.mockResolvedValue(player(false));
    engine(true);
    engine(false);
    await pass(QUIET_MS - 1);
    expect(playing()).toBe(true);
    await pass(1);
    expect(playing()).toBe(false);
    expect(page.mock.calls.length).toBeLessThanOrEqual(Math.ceil(QUIET_MS / ASK_MS));
    const asked = page.mock.calls.length;
    await pass(QUIET_MS);
    expect(page).toHaveBeenCalledTimes(asked);
  });

  it('sees within a second that a film was paused in the middle of a quiet scene', async () => {
    page.mockResolvedValue(player(false));
    engine(true);
    engine(false);
    await pass(GAP_MS + 200);
    page.mockResolvedValue(player(true));
    await pass(ASK_MS);
    expect(playing()).toBe(false);
  });

  it('waits a moment when the page cannot tell: a player of another site, or no answer', async () => {
    for (const answer of [() => page.mockResolvedValueOnce([]), () => page.mockRejectedValueOnce(new Error('gone'))]) {
      answer();
      engine(true);
      engine(false);
      await pass(HOLD_MS - 1);
      expect(playing()).toBe(true);
      await pass(1);
      expect(playing()).toBe(false);
    }
  });

  it('does not listen to an answer the sound has overtaken', async () => {
    let answer: (v: unknown) => void = () => undefined;
    page.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    engine(true);
    engine(false);
    await pass(GAP_MS);
    engine(true);
    answer(player(true));
    await pass(QUIET_MS);
    expect(playing()).toBe(true);
  });

  it('keeps nothing of a closed tab, of a locked vault or behind the panic screen', async () => {
    engine(true);
    engine(false);
    act(() => useUI.getState().closeTab('a'));
    await pass(QUIET_MS);
    expect(page).not.toHaveBeenCalled();
    engine(true, 'b');
    engine(false, 'b');
    await act(async () => void (await useUI.getState().setGhost(true)));
    expect(useUI.getState().tabs.some((t) => t.playing)).toBe(false);
    await pass(QUIET_MS);
    expect(page).not.toHaveBeenCalled();
  });
});

describe('where it is shown', () => {
  it('the tab, the capsule and the media key stand still in a stuttering stream', async () => {
    const { container } = render(<><TabStrip /><StatusPill /><MediaButton /></>);
    engine(true);
    const speaker = screen.getByRole('button', { name: 'Şarkı: sessize al' });
    const key = screen.getByRole('button', { name: 'Medya' });
    let changes = 0;
    const watch = new MutationObserver((list) => (changes += list.length));
    watch.observe(container, { childList: true, subtree: true, attributes: true });
    for (let i = 0; i < 10; i++) {
      engine(false);
      await pass(200);
      engine(true);
      await pass(200);
    }
    changes += watch.takeRecords().length;
    watch.disconnect();
    expect(changes).toBe(0);
    expect(speaker).toBeInTheDocument();
    expect(key).toBeInTheDocument();
    expect(screen.queryByTestId('status-pill')).toBeNull();
  });

  it('says a sound from elsewhere with a speaker and its name; for the open tab the tab itself says it', () => {
    render(<MediaButton />);
    engine(true);
    const key = screen.getByRole('button', { name: 'Medya' });
    expect(key).toHaveAttribute('title', 'Başka sekmede çalıyor: Şarkı');
    expect(key).toHaveAccessibleDescription('Başka sekmede çalıyor: Şarkı');
    act(() => useUI.setState({ activeTabId: 'a' }));
    expect(key).toHaveAttribute('title', 'Medya');
    expect(key).not.toHaveAttribute('data-elsewhere');
  });

  it('never names a private tab from outside', () => {
    render(<MediaButton />);
    act(() => useUI.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === 'a' ? { ...t, isPrivate: true } : t)) })));
    engine(true);
    expect(screen.queryByRole('button', { name: 'Medya' })).toBeNull();
  });

  it('takes its room in the tab at once and only fades', () => {
    render(<TabStrip />);
    const slot = screen.getByTestId('audio-slot-a');
    expect([slot.style.width, slot.getAttribute('aria-hidden')]).toEqual(['0px', 'true']);
    engine(true);
    expect([slot.style.width, slot.getAttribute('aria-hidden')]).toEqual(['24px', null]);
    expect(slot.className).not.toContain('width');
  });
});
