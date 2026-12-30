// Only the page, groups of tabs, pasted text and the toolbar's tone.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { bridge } from '../../lib/bridge';
import { gathered, relatedTo } from '../../lib/groups';
import { panes } from '../../lib/panes';
import { pasteChoices } from '../../lib/pasted';
import { muted } from '../../lib/tint';
import type { Settings, Tab, Theme } from '../../lib/types';
import { resetUIForTests, useUI } from '../../store';
import { wholeSession } from '../../store/model';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const PAGE = 'https://www.news.example/a?b=1';

async function boot(settings: Partial<Settings> = {}, theme: Partial<Theme> = {}) {
  const base = makeVault().data;
  b.vaultSnapshot.mockResolvedValue(makeVault({ settings: { ...base.settings, ...settings }, theme: { ...base.theme, ...theme } }));
  render(<App />);
  await screen.findByTestId('browser');
}
const open = (url: string, over: Parameters<ReturnType<typeof ui>['newTab']>[0] = {}) => {
  let id = '';
  act(() => void (id = ui().newTab({ url, ...over })));
  return id;
};
const named = () => ui().tabs.filter((t) => t.url).map((t) => `${new URL(t.url).pathname.slice(1)}:${t.group ?? ''}`);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '2.0.1', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
  b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
  b.updateTheme.mockImplementation(async (theme) => makeVault({ theme }));
  b.shieldCheck.mockResolvedValue({ action: 'allow' } as never);
  b.clipboardWrite.mockResolvedValue(undefined);
  b.cleanLink.mockImplementation(async (url) => [url, 'plain', []]);
});

describe('only the page', () => {
  it('leaves a bar that names the real site and its shield, and brings everything back', async () => {
    await boot({ vertical_tabs: true });
    open(PAGE);
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true, shiftKey: true });
    const bar = await screen.findByTestId('calm-bar');
    expect(within(bar).getByRole('button', { name: /^www\.news\.example, Şifreli bağlantı/ })).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Kalkan denetimi' })).toBeInTheDocument();
    expect(within(bar).getByRole('group', { name: 'Pencere denetimleri' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByLabelText('Adres çubuğu')).toBeNull();
    await userEvent.click(within(bar).getByRole('button', { name: /Araçları göster/ }));
    expect(screen.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
    expect(b.updateSettings).not.toHaveBeenCalled();
  });

  it('says when the connection is not encrypted, and Ctrl+L comes back to the address', async () => {
    await boot();
    open('http://plain.example/');
    act(() => ui().setCalm(true));
    expect(screen.getByRole('button', { name: /plain\.example, Şifresiz bağlantı/ })).toBeInTheDocument();
    act(() => ui().runShortcut('focus_address'));
    expect(ui().calm).toBe(false);
    await waitFor(() => expect(screen.getByLabelText('Adres çubuğu')).toHaveFocus());
  });

  it('ends with the vault', async () => {
    await boot();
    act(() => ui().setCalm(true));
    b.vaultLock.mockResolvedValue(undefined);
    await act(() => ui().lock());
    expect(ui().calm).toBe(false);
  });
});

describe('groups', () => {
  it('stand together, survive the session and are taken apart again', async () => {
    await boot();
    const [one, , three] = [open('https://a.example/1'), open('https://b.example/2'), open('https://c.example/3')];
    act(() => ui().groupThem([one, three], 'Tez'));
    expect(named()).toEqual(['1:Tez', '3:Tez', '2:']);
    expect(wholeSession(ui()).map((t) => t.group ?? '')).toEqual(['Tez', 'Tez', '']);
    const head = screen.getByRole('button', { name: 'Tez grubu, 2 sekme' });
    await userEvent.click(head);
    // Folded: the tab on screen is still there, the other one is not.
    expect(screen.getAllByRole('tab').map((t) => t.getAttribute('data-tab'))).not.toContain(one);
    act(() => ui().offer?.run());
    expect(named().every((n) => n.endsWith(':'))).toBe(true);
  });

  it('are renamed in place, and two never get one name', async () => {
    await boot();
    const [one, two] = [open('https://a.example/1'), open('https://b.example/2')];
    act(() => ui().groupThem([one], 'Tez'));
    act(() => ui().groupThem([two], 'Ev'));
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Tez grubu, 1 sekme' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Adını değiştir' }));
    await userEvent.clear(screen.getByRole('textbox', { name: 'Grubun adı' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Grubun adı' }), 'Makale{Enter}');
    expect(named()).toEqual(['1:Makale', '2:Ev']);
    act(() => ui().renameGroup('Makale', 'Ev'));
    expect(named()).toEqual(['1:Makale', '2:Ev']);
  });

  it('a link joins its page’s group; dragging joins and leaves; a pinned tab is in none', async () => {
    await boot();
    const one = open('https://a.example/1');
    act(() => ui().groupThem([one], 'Tez'));
    const two = open('https://b.example/2', { from: one, after: one });
    const three = open('https://c.example/3');
    expect(named()).toEqual(['1:Tez', '2:Tez', '3:']);
    act(() => ui().moveTab(three, one));
    expect(named()).toEqual(['3:Tez', '1:Tez', '2:Tez']);
    const four = open('https://d.example/4');
    act(() => ui().moveTab(two, four));
    expect(named()).toEqual(['3:Tez', '1:Tez', '4:', '2:']);
    act(() => ui().togglePin(one));
    expect(ui().tabs.find((t) => t.id === one)!.group).toBeUndefined();
  });

  it('are suggested only when asked for, once, and never touch the user’s own', async () => {
    await boot({ tab_islands: true });
    const root = open('https://a.example/kok');
    const mine = open('https://z.example/benim');
    act(() => ui().groupThem([mine], 'Benim'));
    open('https://b.example/1', { from: root, after: root });
    expect(ui().offer).toBeNull();
    open('https://c.example/2', { from: root, after: root });
    expect(ui().toast).toBe('3 ilgili sekme açık.');
    act(() => ui().offer!.run());
    expect(ui().tabs.filter((t) => t.group === 'a.example')).toHaveLength(3);
    expect(ui().tabs.find((t) => t.id === mine)!.group).toBe('Benim');
  });

  it('keeps private and everyday tabs apart', () => {
    const t = (id: string, over: Partial<Tab> = {}) => ({ id, url: `https://a.example/${id}`, pinned: false, isPrivate: false, ...over }) as Tab;
    const tabs = [t('a'), t('b', { isPrivate: true }), t('c', { from: 'a' }), t('d', { pinned: true })];
    expect(relatedTo(tabs, tabs[2]!).map((x) => x.id)).toEqual(['a', 'c']);
    expect(gathered([t('a', { group: 'x' }), t('b'), t('c', { group: 'x' })]).map((x) => x.id)).toEqual(['a', 'c', 'b']);
  });
});

describe('pasted text', () => {
  it('is an address to open, words to search or a link to copy clean', () => {
    const link = 'https://shop.example/p?utm_source=x';
    expect(pasteChoices(link, true).map((c) => [c.kind, c.url])).toEqual([
      ['open', link],
      ['search', `https://www.google.com/search?udm=14&q=${encodeURIComponent(link)}`],
      ['clean', link],
    ]);
    expect(pasteChoices(`şuna bak: ${link}).`, false)[0]).toMatchObject({ kind: 'open', url: link });
    expect(pasteChoices('iki kelime', false).map((c) => c.kind)).toEqual(['search']);
    expect(pasteChoices('javascript:alert(1)', false).map((c) => c.kind)).toEqual(['search']);
  });

  it('is offered after a paste only, and forgotten when the field is left', async () => {
    // The other feature, which looks at the clipboard when the window comes forward, is off.
    await boot({ clipboard_links: false });
    open(PAGE);
    const user = userEvent.setup();
    const field = screen.getByLabelText('Adres çubuğu');
    await user.clear(field);
    await user.paste('https://shop.example/p');
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('option', { name: /Temiz bağlantıyı kopyala/ })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(b.clipboardWrite).toHaveBeenCalledWith('https://shop.example/p'));
    expect(ui().tabs.at(-1)!.url).toBe(PAGE);
    expect(b.clipboardRead).not.toHaveBeenCalled();
    await user.clear(field);
    await user.type(field, 'shop.example');
    expect(screen.queryByText('Yapıştırılan')).toBeNull();
  });
});

describe('the toolbar’s tone', () => {
  const surface = (el: HTMLElement) => el.style.getPropertyValue('--kz-bg').toLowerCase();

  it('never colours the address, whoever chose it', async () => {
    await boot();
    const id = open(PAGE);
    act(() => ui().applyPaneEvent({ kind: 'tint', id, color: '#FF0000' }));
    const header = document.querySelector<HTMLElement>('header.kz-chrome')!;
    const ground = getComputedStyle(document.documentElement).getPropertyValue('--kz-bg').trim().toLowerCase();
    expect(surface(header)).toMatch(/^#/);
    expect(surface(header)).not.toBe(ground);
    expect(surface(screen.getByTestId('address'))).toBe(ground);
  });

  it('comes from the work space or the wallpaper when the user says so, and not from the site', async () => {
    await boot({}, { tone: 'space' });
    const id = open(PAGE);
    act(() => ui().applyPaneEvent({ kind: 'tint', id, color: '#FF0000' }));
    const header = () => document.querySelector<HTMLElement>('header.kz-chrome')!;
    expect(surface(header())).toBe('');
    act(() => ui().switchSpace('work'));
    expect(surface(header())).toMatch(/^#/);
  });

  it('takes the shout out of a colour and keeps grey grey', () => {
    expect(muted('#808080')).toBe('#808080');
    const [r, g] = [parseInt(muted('#ff0000').slice(1, 3), 16), parseInt(muted('#ff0000').slice(3, 5), 16)];
    expect(r - g).toBeLessThan(160);
  });

  it('can be switched off for good', async () => {
    await boot();
    act(() => ui().setThemeOpen(true));
    const tone = within(await screen.findByRole('group', { name: 'Araç çubuğu tonu' }));
    await userEvent.click(tone.getByRole('radio', { name: 'Kapalı' }));
    await userEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(b.updateTheme).toHaveBeenCalledWith(expect.objectContaining({ site_tint: false })));
  });
});
