import { beforeEach, expect, it, vi } from 'vitest';
import { darkened, sentAudio } from './effects';
import { makeTab, resetUIForTests, useUI } from './index';
import { resetBridgeMock } from '../test/bridgeMock';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

it('publishes state only when a page event changes a tab', () => {
  const tabs = Array.from({ length: 100 }, (_, i) => makeTab({ id: String(i), url: 'https://example.org/', asleep: i >= 24 }));
  useUI.setState({ tabs, activeTabId: '0', phase: 'unlocked' });
  const { applyPaneEvent } = useUI.getState();
  let notifications = 0;
  const stop = useUI.subscribe(() => { notifications++; });
  try {
    for (let i = 0; i < 100; i++) {
      applyPaneEvent({ kind: 'audio', id: String(i % 24), playing: false, muted: false });
      applyPaneEvent({ kind: 'loaded', id: 'already-closed' });
    }
    expect(notifications).toBe(0);
    applyPaneEvent({ kind: 'audio', id: '0', playing: true, muted: false });
    expect(useUI.getState().tabs[0]?.playing).toBe(true);
    expect(notifications).toBe(1);
  } finally { stop(); }
});

it('releases per-tab sound and night mode records on close', () => {
  const tabs = Array.from({ length: 24 }, (_, i) => makeTab({ id: String(i), url: 'https://example.org/', muted: true }));
  useUI.setState({ phase: 'unlocked', tabs });
  for (const t of tabs) darkened.add(t.id);
  expect(sentAudio.size).toBe(24);
  for (const t of tabs) useUI.getState().closeTab(t.id);
  expect([sentAudio.size, darkened.size]).toEqual([0, 0]);
});
