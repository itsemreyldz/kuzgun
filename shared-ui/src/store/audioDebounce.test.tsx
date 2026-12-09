import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TabStrip } from '../components/TabStrip';
import { makeTab, resetUIForTests, useUI } from '.';
import { HOLD_MS, forgetAudio, hearing, heardPlaying, resetAudioForTests, useHeld } from './audioDebounce';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const tab = (over = {}) => makeTab({ id: 'a', url: 'https://a.example/', title: 'Şarkı', ...over });
const held = () => useHeld.getState();

beforeEach(() => {
  vi.useFakeTimers();
  resetUIForTests();
  resetBridgeMock();
  resetAudioForTests();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the sound indicator holds on for a moment after the sound stops', () => {
  it('shows at once while the page is playing', () => {
    heardPlaying('a', true);
    expect(hearing(tab({ playing: true }), held())).toBe(true);
  });

  it(`keeps showing for ${HOLD_MS} ms after the sound stops, then lets go`, () => {
    heardPlaying('a', true);
    heardPlaying('a', false);
    expect(hearing(tab({ playing: false }), held())).toBe(true);
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(hearing(tab({ playing: false }), held())).toBe(true);
    vi.advanceTimersByTime(1);
    expect(hearing(tab({ playing: false }), held())).toBe(false);
  });

  it('does not flicker when the sound comes back inside the hold', () => {
    heardPlaying('a', true);
    heardPlaying('a', false);
    vi.advanceTimersByTime(HOLD_MS - 200);
    heardPlaying('a', true);
    vi.advanceTimersByTime(HOLD_MS * 3);
    expect(hearing(tab({ playing: true }), held())).toBe(true);
    heardPlaying('a', false);
    // The hold starts over from the last silence, not from the first.
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(hearing(tab({ playing: false }), held())).toBe(true);
  });

  it('holds nothing for a tab that never played', () => {
    heardPlaying('a', false);
    expect(hearing(tab({ playing: false }), held())).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no timer behind when a tab closes during the hold', () => {
    heardPlaying('a', true);
    heardPlaying('a', false);
    forgetAudio('a');
    expect(vi.getTimerCount()).toBe(0);
    expect(hearing(tab({ playing: false }), held())).toBe(false);
  });

  it('is fed by the engine’s audio events and by closing the tab', () => {
    useUI.setState({ vault: makeVault(), tabs: [tab()], activeTabId: 'a' });
    useUI.getState().applyPaneEvent({ kind: 'audio', id: 'a', playing: true, muted: false });
    useUI.getState().applyPaneEvent({ kind: 'audio', id: 'a', playing: false, muted: false });
    expect(useUI.getState().tabs[0]!.playing).toBe(false);
    expect(held().held['a']).toBe(true);
    act(() => useUI.getState().closeTab('a'));
    expect(held().held['a']).toBeUndefined();
  });
});

describe('the indicator on the tab', () => {
  it('stays in the tab, at a fixed width, and fades instead of popping in and out', () => {
    useUI.setState({ vault: makeVault(), tabs: [tab({ playing: false }), makeTab({ id: 'b', url: 'https://b.example/', title: 'Öteki' })], activeTabId: 'b' });
    render(<TabStrip />);
    const slot = screen.getByTestId('audio-slot-a');
    expect(slot).toHaveAttribute('aria-hidden', 'true');
    expect(slot.style.width).toBe('0px');
    act(() => useUI.setState({ tabs: useUI.getState().tabs.map((t) => (t.id === 'a' ? { ...t, playing: true } : t)) }));
    const shown = screen.getByTestId('audio-slot-a');
    expect(shown).not.toHaveAttribute('aria-hidden');
    expect(shown.style.width).toBe('20px');
    expect(shown.className).toContain('transition');
    expect(screen.getByRole('button', { name: 'Şarkı: sessize al' })).toBeInTheDocument();
  });

  it('keeps the button for the hold, so the layout does not jump on a short pause', () => {
    useUI.setState({ vault: makeVault(), tabs: [tab({ playing: true }), makeTab({ id: 'b', url: 'https://b.example/', title: 'Öteki' })], activeTabId: 'b' });
    render(<TabStrip />);
    heardPlaying('a', true);
    act(() => {
      useUI.setState({ tabs: useUI.getState().tabs.map((t) => (t.id === 'a' ? { ...t, playing: false } : t)) });
      heardPlaying('a', false);
    });
    expect(screen.getByTestId('audio-slot-a').style.width).toBe('20px');
    act(() => void vi.advanceTimersByTime(HOLD_MS));
    expect(screen.getByTestId('audio-slot-a').style.width).toBe('0px');
  });
});
