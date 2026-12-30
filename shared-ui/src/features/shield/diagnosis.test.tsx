import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ShieldPopover } from '../../components/ShieldPopover';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const URL = 'https://shop.example/a';
const plain = { host: 'shop.example', hidden: [], font_scale: 0, font: '' as const, video_speed: 0, video_quality: '', volume_wheel: false, focus: false, dark: false, css: '', js: '' };

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.sitePrefs.mockResolvedValue(plain);
  b.sitePrefsSet.mockResolvedValue(makeVault());
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a', url: URL })], activeTabId: 'a', shieldOpen: true });
});

describe('the card of a page that did not open', () => {
  it('is open at once for a page that failed, and names the reason', async () => {
    useUI.setState((s) => ({ tabs: s.tabs.map((t) => ({ ...t, error: { code: 'dns' as const, url: URL } })) }));
    render(<ShieldPopover />);
    const card = await screen.findByRole('region', { name: 'Bu sayfa neden açılmadı?' });
    expect(card).toHaveTextContent('Bu adın bir sunucusu bulunamadı');
    expect(card).not.toHaveTextContent('Bu siteye özel ayarlarımı geri al');
  });

  it('stays closed for a page that opened, and admits that it knows no reason', async () => {
    render(<ShieldPopover />);
    expect(screen.queryByRole('region', { name: 'Bu sayfa neden açılmadı?' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Bu sayfa neden düzgün çalışmıyor?' }));
    expect(await screen.findByRole('region', { name: 'Bu sayfa neden açılmadı?' })).toHaveTextContent('Kesin bir neden bulunamadı');
  });

  it('opens the address in another browser only when one is chosen, and says what a private tab gives away', async () => {
    b.otherBrowsers.mockResolvedValue(['Firefox', 'Microsoft Edge']);
    b.openElsewhere.mockResolvedValue(undefined);
    useUI.setState({ tabs: [makeTab({ id: 'a', url: URL, isPrivate: true })] });
    render(<ShieldPopover />);
    await userEvent.click(screen.getByRole('button', { name: 'Bu sayfa neden düzgün çalışmıyor?' }));
    expect(b.otherBrowsers).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Başka tarayıcıda aç…' }));
    expect(await screen.findByText(/geçmişinde kalabilir/)).toBeVisible();
    expect(b.openElsewhere).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Microsoft Edge ile aç' }));
    expect(b.openElsewhere).toHaveBeenCalledWith(URL, 'Microsoft Edge');
  });

  it('takes back what the user keeps for the site, and gives it back when asked', async () => {
    const own = { ...plain, hidden: ['.menu'], dark: true };
    b.sitePrefs.mockResolvedValue(own);
    render(<ShieldPopover />);
    await userEvent.click(screen.getByRole('button', { name: 'Bu sayfa neden düzgün çalışmıyor?' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Bu siteye özel ayarlarımı geri al' }));
    expect(b.sitePrefsSet).toHaveBeenLastCalledWith(URL, plain);
    expect(b.paneHistory).toHaveBeenCalledWith('a', 'reload');
    await act(async () => useUI.getState().offer?.run());
    expect(b.sitePrefsSet).toHaveBeenLastCalledWith(URL, own);
  });
});
