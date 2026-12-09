// What a screen reader meets: every control says what it is.

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const named = (el: Element) =>
  !!(
    el.getAttribute('aria-label')?.trim() ||
    el.getAttribute('aria-labelledby') ||
    el.textContent?.trim() ||
    el.getAttribute('title')?.trim() ||
    el.closest('label')?.textContent?.trim() ||
    (el.id && document.querySelector(`label[for="${el.id}"]`)) ||
    el.getAttribute('placeholder')?.trim()
  );

const unnamed = () =>
  [...document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role="tab"], [role="switch"], [role="menuitem"]')]
    .filter((el) => !named(el))
    .map((el) => el.outerHTML.slice(0, 160));

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
});

describe('screen readers', () => {
  it('can name every control of the browser window and its panels', async () => {
    vi.mocked(bridge.appInfo).mockResolvedValue({ name: 'KUZGUN', version: '0.1.0', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
    vi.mocked(bridge.vaultSnapshot).mockResolvedValue(makeVault());
    render(<App />);
    await screen.findByTestId('browser');
    useUI.setState({ welcome: false, tabs: [makeTab({ id: 'a', url: 'https://a.example/', title: 'Bir' }), makeTab({ id: 'b' })], activeTabId: 'a' });
    expect(document.querySelector('main')).not.toBeNull();
    expect(screen.getAllByRole('tablist').length).toBeGreaterThan(0);
    expect(unnamed()).toEqual([]);

    useUI.getState().setPanel('bookmarks');
    await screen.findByRole('heading', { name: 'Yer imleri' });
    expect(unnamed(), 'bookmarks').toEqual([]);
    useUI.getState().setPanel(null);
    for (const [open, title] of [[() => useUI.getState().openHistory(), 'Geçmiş'], [() => useUI.getState().openDownloads(), 'İndirmeler']] as const) {
      open();
      await screen.findByRole('heading', { name: title });
      expect(unnamed(), title).toEqual([]);
    }
    useUI.getState().openSettings();
    await screen.findByTestId('settings');
    expect(unnamed(), 'settings').toEqual([]);
  });
});
