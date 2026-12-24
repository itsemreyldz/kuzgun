// Site rules, "already open" and the buttons that take a notice back.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { bridge } from '../../lib/bridge';
import { buildSpecs, panes } from '../../lib/panes';
import type { SiteRule } from '../../lib/types';
import { resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { SiteRules, toggleRule } from './SiteRules';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const rule = (over: Partial<SiteRule>): SiteRule => ({ host: 'bank.example', subdomains: true, space: '', container: '', exempt: false, ...over });
const vault = (site_rules: SiteRule[]) => makeVault({ settings: { ...makeVault().data.settings, site_rules } });
const BANK = 'https://www.bank.example/giris?x=1#a';

async function boot(rules: SiteRule[]) {
  b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '2.0.1', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
  b.vaultSnapshot.mockResolvedValue(vault(rules));
  render(<App />);
  await screen.findByTestId('browser');
}
const urls = () => ui().tabs.map((t) => t.url);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
  b.shieldCheck.mockResolvedValue({ action: 'allow' } as never);
});

describe('a site with a rule', () => {
  it('opens in its work space, and that space holds only the page', async () => {
    await boot([rule({ space: 'work' })]);
    act(() => void ui().newTab({ url: BANK }));
    expect(ui().space).toBe('work');
    expect(urls()).toEqual([BANK]);
    await waitFor(() => expect(buildSpecs()[0]).toMatchObject({ url: BANK, space: 'work' }));
  });

  it('opens in its account beside the tab that asked, which stays where it was', async () => {
    await boot([rule({ container: 'personal' })]);
    act(() => void ui().newTab({ url: 'https://news.example/' }));
    const asked = ui().activeTabId!;
    await act(() => ui().navigate(asked, BANK));
    expect(ui().space).toBe('daily');
    expect(ui().tabs.find((t) => t.id === asked)!.url).toBe('https://news.example/');
    expect(ui().tabs.at(-1)).toMatchObject({ url: BANK, container: 'personal', from: asked });
  });

  it('never moves a private tab, and is not asked again where it belongs', async () => {
    await boot([rule({ container: 'personal' })]);
    act(() => void ui().newTab({ url: BANK, isPrivate: true }));
    expect(ui().tabs.at(-1)).toMatchObject({ url: BANK, isPrivate: true });
    expect(ui().tabs.at(-1)!.container).toBeUndefined();
    act(() => void ui().newTab({ url: BANK, container: 'personal' }));
    expect(ui().tabs.filter((t) => t.container === 'personal')).toHaveLength(1);
    expect(buildSpecs().find((s) => s.private)!.space).toBeUndefined();
  });

  it('keeps the tunnel of the tab the address came from', async () => {
    await boot([rule({ space: 'work' })]);
    act(() => void ui().newTab({ url: 'https://news.example/', tunnel: 't1' }));
    const from = ui().activeTabId!;
    act(() => void ui().newTab({ url: BANK, from, after: from }));
    expect(ui().tabs).toMatchObject([{ url: BANK, tunnel: 't1' }]);
  });

  it('answers a redirect the shell stopped: the tab says what it still shows', async () => {
    await boot([rule({ container: 'personal' })]);
    act(() => void ui().newTab({ url: 'https://short.example/a' }));
    const id = ui().activeTabId!;
    act(() => ui().applyPaneEvent({ kind: 'elsewhere', id, url: BANK, current: 'https://short.example/a' }));
    expect(ui().tabs.find((t) => t.id === id)!.url).toBe('https://short.example/a');
    expect(ui().tabs.at(-1)).toMatchObject({ url: BANK, container: 'personal' });
  });

  it('a tab that only existed for the redirect goes away', async () => {
    await boot([rule({ container: 'personal' })]);
    act(() => void ui().newTab({ url: 'https://news.example/' }));
    act(() => void ui().newTab({ url: 'https://short.example/a' }));
    const id = ui().activeTabId!;
    act(() => ui().applyPaneEvent({ kind: 'elsewhere', id, url: BANK, current: '' }));
    expect(ui().tabs.some((t) => t.id === id)).toBe(false);
    expect(ui().tabs.filter((t) => t.url === BANK)).toHaveLength(1);
  });

  it('can be kept here for once from the notice', async () => {
    await boot([rule({ space: 'work' })]);
    act(() => void ui().newTab({ url: 'https://news.example/' }));
    const asked = ui().activeTabId!;
    await act(() => ui().navigate(asked, BANK));
    expect(ui().space).toBe('work');
    await userEvent.click(screen.getByRole('button', { name: 'Bu kez taşıma' }));
    expect(ui().space).toBe('daily');
    await waitFor(() => expect(ui().tabs.find((t) => t.id === asked)!.url).toBe(BANK));
    expect(b.ruleStayHere).toHaveBeenCalledWith(asked, BANK);
    // The same tab may go on inside the site; another tab still follows the rule.
    await act(() => ui().navigate(asked, 'https://bank.example/hesap'));
    expect(ui().space).toBe('daily');
    act(() => void ui().newTab({ url: BANK }));
    expect(ui().space).toBe('work');
  });
});

describe('an address that is already open', () => {
  it('is pointed out, and the tab opened for nothing goes', async () => {
    await boot([]);
    act(() => void ui().newTab({ url: 'https://a.example/x?y=1#z' }));
    const first = ui().activeTabId!;
    act(() => void ui().newTab({ url: 'https://a.example/x?y=1' }));
    expect(screen.queryByRole('button', { name: 'O sekmeye geç' })).toBeNull();
    act(() => void ui().newTab({ url: 'https://a.example/x?y=1#z' }));
    const count = ui().tabs.length;
    await userEvent.click(screen.getByRole('button', { name: 'O sekmeye geç' }));
    expect(ui().activeTabId).toBe(first);
    expect(ui().tabs).toHaveLength(count - 1);
  });

  it('is not pointed out across accounts, for private tabs, or when switched off', async () => {
    await boot([]);
    const url = 'https://a.example/';
    act(() => void ui().newTab({ url }));
    act(() => void ui().newTab({ url, container: 'work' }));
    act(() => void ui().newTab({ url, isPrivate: true }));
    act(() => useUI.setState({ vault: makeVault({ settings: { ...makeVault().data.settings, duplicate_hint: false } }) }));
    act(() => void ui().newTab({ url }));
    expect(ui().offer).toBeNull();
  });
});

describe('the list of rules', () => {
  it('adds, says where, and removes', async () => {
    useUI.setState({ vault: vault([]), phase: 'unlocked' });
    const user = userEvent.setup();
    render(<SiteRules />);
    await user.type(screen.getByRole('textbox', { name: 'Site' }), 'banka');
    await user.click(screen.getByRole('button', { name: 'Kural ekle' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Bir site adresi yazın');
    await user.clear(screen.getByRole('textbox', { name: 'Site' }));
    await user.type(screen.getByRole('textbox', { name: 'Site' }), 'https://www.bank.example/giris');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Nerede açılsın' }), 'account:personal');
    await user.click(screen.getByRole('checkbox', { name: 'Alt adresleriyle' }));
    await user.click(screen.getByRole('button', { name: 'Kural ekle' }));
    expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ site_rules: [rule({ container: 'personal' })] }));
    const list = await screen.findByRole('list', { name: 'Site kuralları' });
    expect(within(list).getByText('Kişisel hesabı')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'bank.example kuralını kaldır' }));
    expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ site_rules: [] }));
  });

  it('is written from a tab, and taken back', async () => {
    useUI.setState({ vault: vault([]), phase: 'unlocked', space: 'work' });
    ui().newTab({ url: BANK, container: 'personal' });
    act(() => toggleRule(ui().tabs.at(-1)!));
    await waitFor(() => expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ site_rules: [rule({ subdomains: false, space: 'work', container: 'personal' })] })));
    await waitFor(() => expect(ui().offer).not.toBeNull());
    act(() => ui().offer!.run());
    await waitFor(() => expect(b.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ site_rules: [] })));
  });
});
