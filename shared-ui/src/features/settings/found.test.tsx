import { act, render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { searchPalette } from '../../lib/palette';
import { applyTheme, DEFAULT_THEME } from '../../lib/theme';
import { resetUIForTests, useUI } from '../../store';
import { resetBridgeMock } from '../../test/bridgeMock';
import { makeVault } from '../../test/vaultFixture';
import { settingItems } from './found';
import SettingsPage from './SettingsPage';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  applyTheme(DEFAULT_THEME);
  useUI.setState({ phase: 'unlocked', vault: makeVault() });
});

it('names every setting once', () => {
  const ids = settingItems().map((i) => i.id);
  expect(ids.length).toBeGreaterThan(40);
  expect(new Set(ids).size).toBe(ids.length);
});

it('brings one setting on screen, gives it the keyboard and lights its row once', async () => {
  const [found] = searchPalette(settingItems(), 'gecmisi kaydet');
  act(() => found!.run());
  const { container } = render(<SettingsPage />);
  await act(() => new Promise((done) => setTimeout(done, 5)));
  const lit = container.querySelectorAll('.kz-trace');
  expect([...lit].map((r) => `set:${(r as HTMLElement).dataset.row}`)).toEqual([found!.id]);
  expect(lit[0]!.contains(document.activeElement)).toBe(true);
  expect(useUI.getState()).toMatchObject({ settingsSection: null, settingsRow: null });
});
