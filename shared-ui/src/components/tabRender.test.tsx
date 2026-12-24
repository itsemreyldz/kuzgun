import { Profiler } from 'react';
import { act, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import { TabStrip } from './TabStrip';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

it.each([24, 100])('keeps tab selection correct across repeated switches (%i tabs)', (count) => {
  resetBridgeMock();
  resetUIForTests();
  const tabs = Array.from({ length: count }, (_, i) =>
    makeTab({ id: String(i), title: 'Page ' + i, url: 'https://example.test/' + i }),
  );
  useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs, activeTabId: '0' });
  const times: number[] = [];
  const { container } = render(
    <Profiler id="tab-strip" onRender={(_, phase, ms) => { if (phase === 'update') times.push(ms); }}>
      <TabStrip />
    </Profiler>,
  );
  for (let n = 1; n <= 20; n++) {
    const id = String((n * 7) % count);
    act(() => useUI.setState({ activeTabId: id }));
    expect(container.querySelector('[aria-selected="true"]')).toHaveAttribute('data-tab', id);
  }
  expect(times.length).toBeGreaterThanOrEqual(20);
  if (import.meta.env.VITE_PROFILE_TABS) {
    const sorted = times.slice(-20).sort((a, b) => a - b);
    console.info('tab strip', count, 'median update ms', (sorted[9]! + sorted[10]!) / 2);
  }
});
