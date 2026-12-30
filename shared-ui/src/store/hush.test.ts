import { beforeEach, expect, it, vi } from 'vitest';
import { resetBridgeMock } from '../test/bridgeMock';
import { resetUIForTests, useUI } from './index';
import { makeTab } from './model';
import type { Tab } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const tab = (id: string, more: Partial<Tab>): Tab => ({ ...makeTab({ id }), url: `https://${id}.example/`, playing: true, ...more });
const muted = () => useUI.getState().tabs.filter((t) => t.muted).map((t) => t.id);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({
    phase: 'unlocked',
    activeTabId: 'here',
    tabs: [tab('here', {}), tab('music', {}), tab('quiet', { muted: true }), tab('silent', { playing: false }), tab('secret', { isPrivate: true }), tab('call', {})],
    grants: [{ origin: 'https://call.example', what: 'microphone', scope: 'false//', used: 1, until: null, id: 1 }],
  });
});

it('mutes only the ordinary tabs that play, never a call, and gives back only those', () => {
  const s = useUI.getState();
  s.hushOthers();
  expect(muted()).toEqual(['music', 'quiet']);
  s.hushOthers();
  expect(muted()).toEqual(['quiet']);
});

it('leaves a tab alone that the user has touched since then', () => {
  const s = useUI.getState();
  s.hushOthers();
  s.toggleMute('music');
  s.toggleMute('music');
  expect(useUI.getState().tabs.some((t) => t.hushed)).toBe(false);
  expect(muted()).toEqual(['music', 'quiet']);
});

it('goes to the next tab with sound, and says so when there is none', () => {
  useUI.getState().findSound();
  expect(useUI.getState().activeTabId).toBe('music');
  useUI.setState((s) => ({ tabs: s.tabs.map((t) => ({ ...t, playing: false })) }));
  useUI.getState().findSound();
  expect(useUI.getState().toast).toBe('Başka sekmede ses çalmıyor.');
});
