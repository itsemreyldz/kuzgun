import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MoreButton } from '../../components/MoreMenu';
import { StartPage } from '../../components/StartPage';
import { bridge } from '../../lib/bridge';
import type { UpdateStatus } from '../../lib/types';
import { resetUIForTests, useUI } from '../../store';
import { makeTab } from '../../store/model';
import { makeVault, NO_UPDATE, resetBridgeMock } from '../../test/bridgeMock';
import { useRecording } from '../studio/capture';
import { fixesSecurity, grouped, spoken, summary } from './notes';
import { UpdateCard } from './UpdateCard';
import { Channel, UpdatePage, WayBack } from './UpdatePage';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const NOTES = '# Türkçe\n## Yenilikler\n- **Kuzgun** çubuğu\n- Yedekler\n- Daha hızlı\n## Güvenlik\n- Bir düzeltme\n# English\n## New\n- The bar\n';
const be = (patch: Partial<UpdateStatus>) => act(() => useUI.setState({ updater: { ...NO_UPDATE, ...patch } }));
const ready = { stage: 'ready', version: '3.1.0', notes: NOTES, date: '2026-12-24T09:00:00Z', size: 31_457_280 } as const;
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
  useRecording.setState({ since: null });
  useUI.setState({ phase: 'unlocked', vault: makeVault() });
});

describe('release notes', () => {
  it('are read in the reader’s language, as plain words', () => {
    expect(summary(spoken(NOTES, 'tr'))).toEqual(['Kuzgun çubuğu', 'Yedekler', 'Daha hızlı']);
    expect(summary(spoken(NOTES, 'de'))).toEqual(['The bar']);
    expect(spoken('- yalnız bu', 'en')).toBe('- yalnız bu');
    expect(spoken(null, 'tr')).toBe('');
    expect(grouped('<img src=x onerror=alert(1)>')[0]!.points).toEqual(['<img src=x onerror=alert(1)>']);
    expect(grouped(Array(500).fill('- a').join('\n'))[0]!.points).toHaveLength(60);
  });

  it('name a security fix only under its own heading', () => {
    expect(fixesSecurity(NOTES)).toBe(true);
    expect(fixesSecurity('- güvenlik sözcüğü geçen bir madde')).toBe(false);
  });
});

describe('the update page', () => {
  it('says "up to date" only after a good answer', async () => {
    render(<UpdatePage />);
    expect(screen.getByRole('status')).toHaveTextContent('Henüz denetlenmedi.');
    expect(screen.queryByText('KUZGUN Lykia güncel.')).toBeNull();
    b.refreshFilters.mockResolvedValue(null);
    await userEvent.click(button('Şimdi denetle'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('KUZGUN Lykia güncel.'));
    expect(screen.getByRole('status')).toHaveTextContent('Son denetim:');
    be({ stage: 'offline', checked_ms: 1_700_000_000_000 });
    expect(screen.getByRole('status')).toHaveTextContent('Denetlenemedi: bağlantı yok.');
    expect(screen.queryByText('KUZGUN Lykia güncel.')).toBeNull();
    expect(button('Yeniden dene')).toBeInTheDocument();
  });

  it('shows a real share of the download, and none while there is none to show', async () => {
    render(<UpdatePage />);
    be({ ...ready, stage: 'downloading', received: 7_864_320 });
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    await userEvent.click(button('İndirmeyi durdur'));
    expect(b.updateCancel).toHaveBeenCalled();
    be({ ...ready, stage: 'verifying' });
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
    be(ready);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('fetches first, and installs only when asked again', async () => {
    be({ ...ready, stage: 'found' });
    b.updateDownload.mockResolvedValue({ ...NO_UPDATE, ...ready });
    render(<UpdatePage />);
    await userEvent.click(button('Şimdi güncelle'));
    expect(b.updateInstall).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Güncelleme hazır.');
    await userEvent.click(button('Yeniden başlat ve güncelle'));
    expect(b.updateInstall).toHaveBeenCalledWith('3.1.0');
  });

  it('keeps the version number in the details', async () => {
    be(ready);
    render(<UpdatePage />);
    const page = screen.getByTestId('update-page');
    expect(page).not.toHaveTextContent('3.1.0');
    await userEvent.click(button('Ayrıntıları göster'));
    expect(page).toHaveTextContent('3.1.0');
    expect(page).toHaveTextContent('30.0 MB');
  });

  it.each([
    ['signature', /İmza doğrulanamadı; dosya kullanılmadı/],
    ['integrity', /eksik veya bozuk; silindi/],
    ['disk', /yeterli yer yok/],
    ['network', /yarıda kaldı/],
    ['installer', /önceki sürüm çalışıyor/],
  ] as const)('explains a failure: %s', (reason, words) => {
    be({ ...ready, stage: 'failed', reason });
    render(<UpdatePage />);
    expect(screen.getByRole('status')).toHaveTextContent('Güncelleme tamamlanamadı.');
    expect(screen.getByRole('status')).toHaveTextContent(words);
    expect(button('Yeniden dene')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yeniden başlat ve güncelle' })).toBeNull();
  });

  it('names what the restart would lose, and leaves the choice', async () => {
    be(ready);
    useUI.setState({ downloads: [{ id: 1, state: 'active' }] as never });
    render(<UpdatePage />);
    await userEvent.click(button('Yeniden başlat ve güncelle'));
    expect(b.updateInstall).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveTextContent('Süren veya kaydedilmemiş indirme: 1');
    await userEvent.click(button('Yine de güncelle'));
    expect(b.updateInstall).toHaveBeenCalledWith('3.1.0');
  });

  it('a portable copy opens the download page', async () => {
    useUI.setState({ info: { portable: true } as never });
    be({ ...ready, stage: 'found' });
    render(<UpdatePage />);
    await userEvent.click(button('İndirme sayfasını aç'));
    expect(b.updateDownload).not.toHaveBeenCalled();
    expect(useUI.getState().tabs.at(-1)?.url).toMatch(/releases\/latest$/);
  });
});

describe('the update card', () => {
  it('says what is new and can be put off until tomorrow', async () => {
    be(ready);
    const view = render(<UpdateCard />);
    const card = screen.getByRole('region', { name: 'Güncelleme hazır.' });
    expect(card).toHaveTextContent('Güvenlik düzeltmesi içerir.');
    expect(card).not.toHaveTextContent('3.1.0');
    await userEvent.click(within(card).getByRole('button', { name: 'Daha sonra' }));
    expect(screen.queryByTestId('update-card')).toBeNull();
    act(() => useUI.setState({ updateHiddenUntil: Date.now() - 1 }));
    view.rerender(<UpdateCard />);
    expect(screen.getByTestId('update-card')).toBeInTheDocument();
  });

  it('stays out of a game and a recording', () => {
    be(ready);
    render(<UpdateCard />);
    act(() => useUI.setState({ pulse: { active: true, manual: false, detected: true } }));
    expect(screen.queryByTestId('update-card')).toBeNull();
    act(() => useUI.setState({ pulse: { active: false, manual: false, detected: false } }));
    act(() => useRecording.setState({ since: 1 }));
    expect(screen.queryByTestId('update-card')).toBeNull();
  });

  it('leaves a mark on the menu, which leads to the page', async () => {
    be(ready);
    useUI.setState({ updateHiddenUntil: Date.now() + 60_000, tabs: [makeTab({ id: 'a' })], activeTabId: 'a' });
    render(<MoreButton />);
    const more = button('Diğer araçlar');
    expect(more).toHaveAttribute('data-news');
    await userEvent.click(more);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Güncelleme hazır' }));
    expect(useUI.getState().settingsSection).toBe('updates');
    be({});
    expect(more).not.toHaveAttribute('data-news');
  });
});

describe('after an update', () => {
  const installed = { version: '3.1.0', date: '2026-12-24T09:00:00Z', notes: NOTES, at_ms: 1 };
  const page = () => {
    useUI.setState({ tabs: [makeTab({ id: 'a' })], activeTabId: 'a' });
    render(<StartPage tabId="a" />);
  };

  it('says so once, and shows the news when asked', async () => {
    be({ installed, news: true });
    page();
    await userEvent.click(within(screen.getByTestId('just-updated')).getByRole('button', { name: 'Yenilikleri göster' }));
    expect(screen.getByRole('dialog', { name: 'KUZGUN Lykia’da yenilikler' })).toHaveTextContent('Kuzgun çubuğu');
    await userEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    expect(b.updateNewsSeen).toHaveBeenCalled();
  });

  it('says nothing after a small correction', () => {
    be({ installed, news: false });
    page();
    expect(screen.queryByTestId('just-updated')).toBeNull();
  });
});

describe('how to update', () => {
  it('joins and leaves the beta channel', async () => {
    render(<Channel />);
    await userEvent.click(screen.getByRole('switch', { name: 'Beta sürümleri' }));
    expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ beta_channel: true }));
  });

  it('offers the way back only when there is one, and asks first', async () => {
    const none = render(<WayBack />);
    await waitFor(() => expect(none.container).toHaveTextContent('Bu kopyada dönülebilecek bir sürüm yok.'));
    expect(screen.queryByRole('button', { name: 'Geri dön…' })).toBeNull();
    none.unmount();
    b.appPreviousVersion.mockResolvedValue({ version: '2.0.0', restores_vault: true });
    render(<WayBack />);
    await userEvent.click(await screen.findByRole('button', { name: 'Geri dön…' }));
    expect(b.appRollback).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveTextContent('güncellemeden önceki haline döner');
    await userEvent.click(button('Dön ve yeniden başlat'));
    expect(b.appRollback).toHaveBeenCalledWith('2.0.0');
  });
});
