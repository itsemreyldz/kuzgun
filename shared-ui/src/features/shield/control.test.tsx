import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AddressBar } from '../../components/AddressBar';
import { ShieldPopover } from '../../components/ShieldPopover';
import { bridge } from '../../lib/bridge';
import { panes } from '../../lib/panes';
import { sizeText } from '../../lib/permits';
import type { Grant } from '../../lib/types/sites';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const URL_A = 'https://call.example/room';
const grant = (over: Partial<Grant> = {}): Grant => ({ id: 1, origin: 'https://call.example', what: 'camera', until: null, used: null, scope: 'false//', ...over });
const ui = () => useUI.getState();
const chip = () => screen.queryByTestId('permission-chip');

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  vi.mocked(bridge.siteKept).mockResolvedValue({ cookies: 3, bytes: 1536 });
  vi.mocked(bridge.siteGrant).mockResolvedValue(undefined);
  vi.mocked(bridge.siteGrantEnd).mockResolvedValue(undefined);
  vi.mocked(bridge.siteWipe).mockResolvedValue(['a']);
  useUI.setState({ phase: 'unlocked', vault: makeVault({}), activeTabId: 'a', tabs: [makeTab({ id: 'a', url: URL_A }), makeTab({ id: 'b', url: 'https://call.example/two' }), makeTab({ id: 'p', url: URL_A, isPrivate: true })] });
});

describe('what a site may use', () => {
  it('says beside the address that the page was refused something, once', () => {
    render(<AddressBar />);
    expect(chip()).toBeNull();
    act(() => {
      ui().applyPaneEvent({ kind: 'asked', id: 'a', url: URL_A, what: 'camera' });
      ui().applyPaneEvent({ kind: 'asked', id: 'a', url: URL_A, what: 'camera' });
    });
    expect(ui().asked.a).toHaveLength(1);
    expect(chip()!.getAttribute('aria-label')).toBe('Kamera istendi ve engellendi');
    fireEvent.click(chip()!);
    expect(ui().shieldOpen).toBe(true);
    // Another site in the same tab did not ask.
    act(() => useUI.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === 'a' ? { ...t, url: 'https://news.test/' } : t)) })));
    expect(chip()).toBeNull();
  });

  it('is given for a time that is chosen, and only then', async () => {
    render(<ShieldPopover />);
    fireEvent.click(screen.getByRole('button', { name: 'Site izinleri' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kamera izni ver' }));
    expect(bridge.siteGrant).not.toHaveBeenCalled();
    const times = within(screen.getByRole('group', { name: 'Kamera izninin süresi' }));
    expect(times.getAllByRole('button').map((b) => b.textContent)).toEqual(['10 dakika', '1 saat', 'Kasa kilitlenene kadar']);
    fireEvent.click(times.getByRole('button', { name: '10 dakika' }));
    await waitFor(() => expect(bridge.siteGrant).toHaveBeenCalledWith('a', 'https://call.example', 'camera', 10));
  });

  it('shows a permission only in the account it was given in, with its end and last use, and takes it back', () => {
    const at = new Date(2026, 0, 1, 14, 5).getTime();
    useUI.setState({ grants: [grant({ id: 7, until: at, used: at })] });
    const view = render(<ShieldPopover />);
    expect(screen.getByText('14:05 saatine kadar • son kullanım 14:05')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kamera iznini geri al' }));
    expect(bridge.siteGrantEnd).toHaveBeenCalledWith(7);
    view.unmount();
    useUI.setState({ activeTabId: 'p' });
    render(<ShieldPopover />);
    expect(screen.queryByRole('button', { name: 'Kamera iznini geri al' })).toBeNull();
  });

  it('opens the pages again that closed with a permission, and says so', () => {
    const again = vi.spyOn(panes, 'invalidate');
    act(() => ui().hearGrants({ grants: [grant()], closed: [] }));
    expect([again.mock.calls.length, ui().toast]).toEqual([0, null]);
    act(() => ui().hearGrants({ grants: [], closed: ['a'] }));
    expect(again).toHaveBeenCalledTimes(1);
    expect(ui().toast).toBe('Kamera izni bitti; sayfa yeniden açıldı.');
    again.mockRestore();
  });

  it('is all forgotten when the vault locks', async () => {
    useUI.setState({ grants: [grant()], asked: { a: [{ origin: 'https://call.example', what: 'camera' }] }, shieldPauses: { 'call.example': Date.now() + 1000 } });
    await act(() => ui().lock());
    expect([ui().grants, ui().asked, ui().shieldPauses]).toEqual([[], {}, {}]);
  });
});

describe('the Shield off for a while', () => {
  it('says until when, looks unprotected meanwhile, and can come back at once', async () => {
    const until = new Date(2030, 0, 1, 9, 30).getTime();
    vi.mocked(bridge.shieldPause).mockResolvedValueOnce(until).mockResolvedValueOnce(null);
    render(
      <>
        <AddressBar />
        <ShieldPopover />
      </>,
    );
    const row = screen.getByText('Kısa süreliğine kapat').parentElement!;
    fireEvent.click(within(row).getByRole('button', { name: '10 dakika' }));
    expect(await screen.findByText('Bu sitede 09:30 saatine kadar kapalı')).toBeTruthy();
    expect(bridge.shieldPause).toHaveBeenCalledWith(URL_A, 10);
    expect(bridge.panesReset).toHaveBeenCalledWith(['a', 'b', 'p']);
    expect(screen.getByText('Bu sitede koruma gevşetildi.')).toBeTruthy();
    expect(document.querySelector('[data-protecting]')!.getAttribute('data-protecting')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Şimdi aç' }));
    await waitFor(() => expect(ui().shieldPauses).toEqual({}));
    expect(bridge.shieldPause).toHaveBeenLastCalledWith(URL_A, 0);
  });
});

describe('what a site keeps', () => {
  it('is erased only after its effect was read and accepted', async () => {
    render(<ShieldPopover />);
    expect(bridge.siteKept).not.toHaveBeenCalled(); // measured only for whoever looks
    fireEvent.click(screen.getByRole('button', { name: 'Site verisi' }));
    expect(await screen.findByText('3 çerez, 1,5 KB yerel veri')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Site verisini sil' }));
    const ask = within(screen.getByRole('group', { name: 'Site verisini sil' }));
    expect(ask.getByText(/oturumunuz kapanır, açık 2 sekme yeniden yüklenir/)).toBeTruthy();
    expect(bridge.siteWipe).not.toHaveBeenCalled();
    fireEvent.click(ask.getByRole('button', { name: 'Sil' }));
    await waitFor(() => expect(bridge.siteWipe).toHaveBeenCalledWith('a'));
  });

  it('has nothing to erase in a private tab', () => {
    useUI.setState({ activeTabId: 'p' });
    render(<ShieldPopover />);
    fireEvent.click(screen.getByRole('button', { name: 'Site verisi' }));
    expect(screen.queryByRole('button', { name: 'Site verisini sil' })).toBeNull();
    expect(bridge.siteKept).not.toHaveBeenCalled();
  });

  it('writes sizes for people', () => {
    expect([sizeText(0), sizeText(900), sizeText(1536), sizeText(20 * 1024 * 1024)]).toEqual(['0 B', '900 B', '1,5 KB', '20 MB']);
  });
});
