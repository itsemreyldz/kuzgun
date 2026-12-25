import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DownloadsPage from './DownloadsPage';
import { bridge } from '../../lib/bridge';
import { kindOf } from '../../lib/downloadKinds';
import type { DownloadItem } from '../../lib/types';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const file = (id: number, file_name: string, over: Partial<DownloadItem> = {}): DownloadItem => ({
  id,
  pane: 'a',
  file_name,
  host: 'a.example',
  received: 10,
  total: 10,
  state: 'ready',
  parts: 0,
  ...over,
});

const show = (...downloads: DownloadItem[]) => {
  useUI.setState({ downloads });
  render(<DownloadsPage />);
};
const names = () => within(screen.getByRole('list', { name: 'İndirme listesi' })).getAllByRole('listitem').map((li) => li.querySelector('p')!.textContent);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a' })], activeTabId: 'a' });
});

describe('download kinds', () => {
  it('are told by the extension', () => {
    const kinds = ['a.PDF', 'b.jpg', 'c.mkv', 'd.flac', 'e.7z', 'setup.exe', 'f.xyz', 'adsız'].map(kindOf);
    expect(kinds).toEqual(['document', 'image', 'video', 'audio', 'archive', 'program', 'other', 'other']);
  });
});

describe('download centre', () => {
  it('opens a saved file that is looked at, and only shows the folder of one that runs', async () => {
    const user = userEvent.setup();
    const list = [file(1, 'fatura.pdf', { state: 'saved' }), file(2, 'kurulum.exe', { state: 'saved' }), file(3, 'sayfa.html', { state: 'saved' })];
    vi.mocked(bridge).downloadsList.mockResolvedValue(list);
    show(...list);
    expect(screen.getAllByRole('button', { name: /dosyasını aç$/ }).map((x) => x.getAttribute('aria-label'))).toEqual(['fatura.pdf dosyasını aç']);
    await user.click(screen.getByRole('button', { name: 'fatura.pdf dosyasını aç' }));
    expect(bridge.downloadOpen).toHaveBeenCalledWith(1);
    vi.mocked(bridge).downloadOpen.mockResolvedValue(false);
    await user.click(screen.getByRole('button', { name: 'fatura.pdf dosyasını aç' }));
    expect(useUI.getState().toast).toMatch(/klasöründe gösterildi/);
  });

  it('keeps several files with one press', async () => {
    const user = userEvent.setup();
    const list = [file(1, 'a.pdf'), file(2, 'b.jpg'), file(3, 'c.mp4', { state: 'active', received: 3 })];
    vi.mocked(bridge).downloadsList.mockResolvedValue([]);
    show(...list);
    await user.click(screen.getByRole('button', { name: 'Hepsini kaydet' }));
    expect(vi.mocked(bridge).downloadSave.mock.calls).toEqual([[1], [2]]);
    expect(useUI.getState().toast).toBe('2 dosya kaydedildi.');
  });

  it('offers to open what was just saved', async () => {
    useUI.setState({ downloads: [file(1, 'a.pdf')] });
    vi.mocked(bridge).downloadSave.mockResolvedValue('C:/İndirilenler/a.pdf');
    await useUI.getState().downloadAction(1, 'save');
    expect(useUI.getState().offer?.label).toBe('Aç');
    useUI.getState().offer?.run();
    expect(bridge.downloadOpen).toHaveBeenCalledWith(1);
  });

  it('offers to go on with a download that broke off', async () => {
    const user = userEvent.setup();
    const cut = file(1, 'film.mp4', { state: 'interrupted', received: 4 });
    // The list is read again after every action.
    vi.mocked(bridge).downloadsList.mockResolvedValue([cut]);
    show(cut);
    expect(screen.getByText('Yarıda kaldı')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sürdür' }));
    expect(bridge.downloadResume).toHaveBeenCalledWith(1);
    await user.click(screen.getByRole('button', { name: 'İptal' }));
    expect(bridge.downloadCancel).toHaveBeenCalledWith(1);
  });

  it('can be narrowed to one kind of file', async () => {
    const user = userEvent.setup();
    show(file(1, 'rapor.pdf'), file(2, 'foto.jpg'), file(3, 'ek.docx'));
    await user.click(screen.getByRole('button', { name: 'Belge' }));
    expect(names()).toEqual(['rapor.pdf', 'ek.docx']);
    await user.click(screen.getByRole('button', { name: 'Tümü' }));
    expect(names()).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Video' })).toBeNull();
  });

  it('shows the SHA-256 of a finished file and says whether it is the expected one', async () => {
    const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    vi.mocked(bridge).downloadHash.mockResolvedValue(hash);
    const user = userEvent.setup();
    show(file(7, 'paket.zip'));
    await user.click(screen.getByRole('button', { name: 'SHA-256' }));
    expect(await screen.findByText(hash)).toBeInTheDocument();
    const expected = screen.getByRole('textbox', { name: 'Beklenen SHA-256' });
    await user.type(expected, `  ${hash.toUpperCase()}  `);
    expect(screen.getByText('Eşleşiyor.')).toBeInTheDocument();
    await user.clear(expected);
    await user.type(expected, 'abc123');
    expect(screen.getByText('Eşleşmiyor: dosya beklenenden farklı.')).toBeInTheDocument();
  });

  it("downloads an address the user pastes", async () => {
    vi.mocked(bridge).downloadUrl.mockResolvedValue(5);
    const user = userEvent.setup();
    show();
    const field = screen.getByRole("textbox", { name: "Bağlantıdan indir" });
    await user.type(field, "  https://a.example/film.mp4  {Enter}");
    expect(bridge.downloadUrl).toHaveBeenCalledWith("https://a.example/film.mp4");
    expect(field).toHaveValue("");
  });

  it("keeps the address and says why when it cannot be downloaded", async () => {
    vi.mocked(bridge).downloadUrl.mockRejectedValue({ code: "blocked", message: "no" });
    const user = userEvent.setup();
    show();
    const field = screen.getByRole("textbox", { name: "Bağlantıdan indir" });
    await user.type(field, "https://ads.example/x{Enter}");
    expect(useUI.getState().toast).toBe("Bu adres Kalkan tarafından engellendi.");
    expect(field).toHaveValue("https://ads.example/x");
  });

  it("offers to fetch a large page download in pieces, and shows how many connections one uses", async () => {
    const big = 64 * 1024 * 1024;
    const running = [
      file(1, "iso.iso", { state: "active", total: big }),
      file(2, "kucuk.zip", { state: "active", total: 1024 }),
      file(3, "bizim.bin", { state: "active", total: big, parts: 4, pane: "" }),
    ];
    vi.mocked(bridge).downloadsList.mockResolvedValue(running);
    vi.mocked(bridge).downloadSplit.mockResolvedValue(9);
    const user = userEvent.setup();
    show(...running);
    expect(screen.getByText(/4 bağlantı/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Parçalı indir" }));
    expect(bridge.downloadSplit).toHaveBeenCalledWith(1);
  });

  it('keeps the speed limit in the settings', async () => {
    const user = userEvent.setup();
    show();
    await user.selectOptions(screen.getByRole('combobox', { name: 'İndirme başına hız sınırı' }), '1024');
    expect(bridge.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({ download_limit_kbps: 1024 }));
  });
});
