import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { bridge } from '../../lib/bridge';
import { buildSpecs, panes } from '../../lib/panes';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import type { Settings, VaultData } from '../../lib/types';
import { WorkspaceSettings } from './WorkspaceSettings';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const prefs = (over = {}) => ({ bookmarks_bar: null, accent: null, isolated: false, ...over });

function vaultWith(workspaces: Settings['workspaces']): Partial<VaultData> {
  return { settings: { ...makeVault().data.settings, workspaces } };
}

async function boot(workspaces: Settings['workspaces']) {
  b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '2.0.1', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
  b.vaultSnapshot.mockResolvedValue(makeVault(vaultWith(workspaces)));
  render(<App />);
  await screen.findByTestId('browser');
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  document.documentElement.style.removeProperty('--kz-accent');
  b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
});

describe('a workspace that keeps its sign-ins apart', () => {
  const open = () => act(() => void useUI.getState().newTab({ url: 'https://site.example/' }));

  it('opens its pages in a container of its own', async () => {
    await boot({ daily: prefs({ isolated: true }) });
    open();
    await waitFor(() => expect(buildSpecs().some((s) => s.url === 'https://site.example/')).toBe(true));
    expect(buildSpecs().find((s) => s.url === 'https://site.example/')!.container).toBe('ws-daily');
  });

  it('leaves a tab that already has an account container in that one', async () => {
    await boot({ daily: prefs({ isolated: true }) });
    act(() => void useUI.getState().newTab({ url: 'https://site.example/', container: 'work' }));
    await waitFor(() => expect(buildSpecs().some((s) => s.url === 'https://site.example/')).toBe(true));
    expect(buildSpecs().find((s) => s.url === 'https://site.example/')!.container).toBe('work');
  });

  it('leaves a private tab out of it: that one keeps nothing anyway', async () => {
    await boot({ daily: prefs({ isolated: true }) });
    act(() => void useUI.getState().newTab({ url: 'https://secret.example/', isPrivate: true }));
    await waitFor(() => expect(buildSpecs().some((s) => s.url === 'https://secret.example/')).toBe(true));
    expect(buildSpecs().find((s) => s.url === 'https://secret.example/')!.container).toBeUndefined();
  });

  it('is not applied to a workspace that did not ask for it', async () => {
    await boot({ work: prefs({ isolated: true }) });
    open();
    await waitFor(() => expect(buildSpecs().some((s) => s.url === 'https://site.example/')).toBe(true));
    expect(buildSpecs().find((s) => s.url === 'https://site.example/')!.container).toBeUndefined();
  });
});

describe('the colour of a workspace', () => {
  it('paints the interface while it is open and gives the general colour back when it is left', async () => {
    await boot({ work: prefs({ accent: '#A78BFA' }) });
    const general = document.documentElement.style.getPropertyValue('--kz-accent');
    act(() => useUI.getState().switchSpace('work'));
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--kz-accent').toLowerCase()).toBe('#a78bfa'));
    act(() => useUI.getState().switchSpace('daily'));
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--kz-accent')).toBe(general));
  });
});

describe('the settings of each workspace', () => {
  function show(workspaces: Settings['workspaces'] = {}) {
    useUI.setState({ phase: 'unlocked', vault: makeVault(vaultWith(workspaces)), tabs: [makeTab({ id: 'a' })], activeTabId: 'a' });
    render(<WorkspaceSettings />);
    return userEvent.setup();
  }
  const card = (name: string) => screen.getByRole('group', { name });

  it('has a card for each space, and none for the ghost space', () => {
    show();
    for (const name of ['Kişisel', 'İş', 'Üniversite', 'Araştırma', 'Oyun']) expect(card(name)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /Hayalet/ })).toBeNull();
  });

  it('chooses the bookmarks bar for one workspace: follow, show or hide', async () => {
    const user = show();
    const select = within(card('İş')).getByRole('combobox', { name: 'Yer imleri çubuğu' });
    expect(select).toHaveValue('follow');
    await user.selectOptions(select, 'show');
    await waitFor(() => expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ workspaces: { work: prefs({ bookmarks_bar: true }) } })));
    await user.selectOptions(select, 'hide');
    await waitFor(() => expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ workspaces: { work: prefs({ bookmarks_bar: false }) } })));
    await user.selectOptions(select, 'follow');
    await waitFor(() => expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ workspaces: {} })));
  });

  it('chooses a colour, and "general" gives it back', async () => {
    const user = show({ work: prefs({ accent: '#38BDF8' }) });
    const work = card('İş');
    expect(within(work).getByRole('radio', { name: '#38BDF8' })).toBeChecked();
    await user.click(within(work).getByRole('radio', { name: '#F59E0B' }));
    await waitFor(() => expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ workspaces: { work: prefs({ accent: '#F59E0B' }) } })));
    await user.click(within(work).getByRole('radio', { name: 'Genel renk' }));
    await waitFor(() => expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ workspaces: {} })));
  });

  it('switches the separate sign-ins on, and says what that means', async () => {
    const user = show();
    const work = card('İş');
    await user.click(within(work).getByRole('switch', { name: 'Oturumlar ayrı kalsın' }));
    await waitFor(() => expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ workspaces: { work: prefs({ isolated: true }) } })));
    expect(within(work).getByText(/Bu alanda açtığınız siteler, başka alanlardaki oturumları görmez/)).toBeInTheDocument();
  });
});
