// A link looked at above its page, and links copied without their tracking parts.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { bridge } from '../../lib/bridge';
import { buildSpecs, panes } from '../../lib/panes';
import { resetUIForTests, useUI } from '../../store';
import { makeTab } from '../../store/model';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const PAGE = 'https://news.example/';
const LINK = 'https://shop.example/urun?id=7';
const spec = (id: string) => buildSpecs().find((s) => s.id === id);

async function look(over: { isPrivate?: boolean; container?: 'personal' } = {}) {
  render(<App />);
  await screen.findByTestId('browser');
  act(() => void ui().newTab({ url: PAGE, ...over }));
  const from = ui().activeTabId!;
  act(() => ui().applyPaneEvent({ kind: 'menu', id: from, action: 'glance', value: LINK }));
  return { from, id: ui().peek!.id, box: await screen.findByTestId('peek') };
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  panes.reset();
  b.appInfo.mockResolvedValue({ name: 'KUZGUN', version: '2.0.1', portable: false, data_dir: 'C:/d', target: 'windows-x86_64', vault_exists: true, unlocked: true, lang: 'tr' });
  b.vaultSnapshot.mockResolvedValue(makeVault());
  b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
  b.shieldCheck.mockResolvedValue({ action: 'allow' } as never);
  b.clipboardWrite.mockResolvedValue(undefined);
  b.paneFocus.mockResolvedValue(undefined);
});

describe('a link above its page', () => {
  it('names the host, stays out of the tab strip and closes with Escape', async () => {
    const { from, id, box } = await look();
    expect(within(box).getByTestId('peek-address')).toHaveTextContent('shop.example/urun?id=7');
    expect(ui().tabs.some((t) => t.id === id)).toBe(false);
    await waitFor(() => expect(spec(id)).toMatchObject({ url: LINK }));
    await userEvent.keyboard('{Escape}');
    expect(ui().peek).toBeNull();
    await waitFor(() => expect(spec(id)).toBeUndefined());
    expect(b.paneFocus).toHaveBeenCalledWith(from);
  });

  it('is drawn while the page under it is covered', async () => {
    const { from, id } = await look();
    panes.setRect(from, { x: 0, y: 0, w: 800, h: 600 });
    panes.setRect(id, { x: 40, y: 60, w: 700, h: 500 });
    await waitFor(() => expect(spec(from)!.rect).toBeNull());
    expect(spec(id)!.rect).toMatchObject({ x: 40, w: 700 });
    // A dialog opened over both covers both.
    act(() => panes.suspend('palette', true));
    expect(spec(id)!.rect).toBeNull();
  });

  it('becomes a tab without being loaded again', async () => {
    const { from, id } = await look();
    act(() => ui().applyPaneEvent({ kind: 'location', id, url: `${LINK}&renk=2` }));
    await userEvent.click(screen.getByRole('button', { name: 'Sekmeye taşı' }));
    expect(ui().peek).toBeNull();
    expect(ui().activeTabId).toBe(id);
    expect(ui().tabs.map((t) => t.id).slice(-2)).toEqual([from, id]);
    await waitFor(() => expect(spec(id)).toMatchObject({ id, url: `${LINK}&renk=2` }));
    expect(b.shieldCheck).not.toHaveBeenCalledWith(expect.stringContaining('renk'), expect.anything());
  });

  it('opens beside its page', async () => {
    const { from, id } = await look();
    await userEvent.click(screen.getByRole('button', { name: 'Yan yana aç' }));
    expect(ui().split).toMatchObject({ enabled: true, left: from, right: id });
  });

  it('keeps the account and the privacy of its page', async () => {
    const { id } = await look({ container: 'personal' });
    await waitFor(() => expect(spec(id)).toMatchObject({ container: 'personal' }));
    act(() => ui().closePeek());
    act(() => void ui().newTab({ url: PAGE, isPrivate: true }));
    act(() => ui().openPeek(ui().activeTabId!, LINK));
    expect(ui().peek).toMatchObject({ isPrivate: true });
    expect(screen.getByText('Gizli', { exact: true })).toBeInTheDocument();
  });

  it('leaves warnings to a tab, and goes when its page does', async () => {
    const { from, id } = await look();
    act(() => ui().applyPaneEvent({ kind: 'lookalike', id, url: 'https://paypaI.example/', shown: 'paypai.example', imitates: 'paypal.com' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu adres önizlemede açılamadı');
    expect(ui().tabs.at(-1)!.error).toBeNull();
    act(() => ui().openPeek(from, LINK));
    act(() => ui().closeTab(from));
    expect(ui().peek).toBeNull();
  });

  it('opens nothing but web addresses', async () => {
    const { from } = await look();
    act(() => ui().closePeek());
    act(() => ui().openPeek(from, 'file:///C:/gizli.txt'));
    act(() => ui().openPeek(from, 'javascript:alert(1)'));
    expect(ui().peek).toBeNull();
  });
});

describe('a clean link', () => {
  it.each([
    ['plain', 'https://a.example/', 'Bağlantı kopyalandı; takip eki yoktu.'],
    ['kept', 'https://a.example/odeme?utm_source=1', 'Bağlantı olduğu gibi kopyalandı: eki çıkarmak bu adresi bozabilir.'],
  ] as const)('says what was copied (%s)', async (state, copied, notice) => {
    b.cleanLink.mockResolvedValue([copied, state, []]);
    act(() => useUI.setState({ tabs: [makeTab({ id: 'a', url: 'https://a.example/' })] }));
    act(() => ui().applyPaneEvent({ kind: 'menu', id: 'a', action: 'clean', value: 'https://a.example/odeme?utm_source=1' }));
    await waitFor(() => expect(b.clipboardWrite).toHaveBeenCalledWith(copied));
    await waitFor(() => expect(ui().toast).toBe(notice));
  });
});
