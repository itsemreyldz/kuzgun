import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Documents, MAX_DOCUMENT_BYTES } from './Documents';
import { HelloSetting } from './HelloSetting';
import { UnlockScreen } from './UnlockScreen';
import PasswordsDrawer from './PasswordsDrawer';
import { TopBar } from './Chrome';
import DownloadsPage from '../features/downloads/DownloadsPage';
import { RecoverySetting } from './RecoverySetting';
import { RestorePackage } from './RestorePackage';
import { StartPage } from './StartPage';
import { bridge } from '../lib/bridge';
import { pastSignIn } from '../lib/accounts';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { CredentialMeta, DocumentMeta, Tab } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const tab = (id: string, over: Partial<Tab> = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });

function unlocked(tabs: Tab[], history: { url: string; title: string; last_visit_ms: number; visits: number }[] = []) {
  const vault = makeVault();
  vault.data.history = history;
  useUI.setState({ vault, phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
}

const login: CredentialMeta = {
  id: 'p1',
  title: 'Örnek',
  url: 'https://a.example',
  origin: 'https://a.example',
  username: 'deniz',
  has_totp: true,
  has_notes: false,
  created_at: 1,
  updated_at: 1,
};

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('document vault', () => {
  const doc: DocumentMeta = { id: 'd1', name: 'kimlik.pdf', mime: 'application/pdf', size: 2048, added_ms: 1 };

  it('adds chosen files and refuses one that is too large', async () => {
    unlocked([tab('a')]);
    render(<Documents />);
    const input = screen.getByLabelText('Belge seç');
    await userEvent.upload(input, new File(['merhaba'], 'not.txt', { type: 'text/plain' }));
    await waitFor(() => expect(b.documentsAdd).toHaveBeenCalledWith('not.txt', 'text/plain', btoa('merhaba')));

    const huge = new File(['x'], 'buyuk.bin');
    Object.defineProperty(huge, 'size', { value: MAX_DOCUMENT_BYTES + 1 });
    await userEvent.upload(input, huge);
    await waitFor(() => expect(ui().toast).toContain('en fazla 50 MB'));
    expect(b.documentsAdd).toHaveBeenCalledTimes(1);
  });

  it('shows pages of a PDF from memory and deletes only after a second click', async () => {
    unlocked([tab('a')]);
    b.documentsList.mockResolvedValue([doc]);
    b.documentsOpen.mockImplementation(async (_id, page) => ({ name: doc.name, mime: 'image/png', data: `sayfa${page}`, pages: 2 }));
    render(<Documents />);
    await userEvent.click(await screen.findByRole('button', { name: 'kimlik.pdf belgesini görüntüle' }));
    expect(await screen.findByRole('img', { name: 'kimlik.pdf, sayfa 1' })).toHaveAttribute('src', 'data:image/png;base64,sayfa0');
    await userEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => expect(b.documentsOpen).toHaveBeenLastCalledWith('d1', 1));
    await userEvent.click(screen.getByRole('button', { name: 'Kapat' }));

    await userEvent.click(screen.getByRole('button', { name: 'kimlik.pdf belgesini sil' }));
    expect(b.documentsRemove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Kalıcı sil' }));
    expect(b.documentsRemove).toHaveBeenCalledWith('d1');
  });
});

describe('fingerprint unlock', () => {
  it('asks for the master password before turning on', async () => {
    unlocked([tab('a')]);
    b.helloStatus.mockResolvedValue({ supported: true, enabled: false });
    render(<HelloSetting />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Parmak iziyle aç' }));
    expect(b.helloEnable).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('Onay için ana parolanız'), 'gizli parola');
    await userEvent.click(screen.getByRole('button', { name: "Parmak iziyle açmayı etkinleştir" }));
    expect(b.helloEnable).toHaveBeenCalledWith('gizli parola');
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Parmak iziyle aç' })).toBeChecked());
  });

  it('explains what to do when the computer has no such sign-in', async () => {
    unlocked([tab('a')]);
    render(<HelloSetting />);
    expect(await screen.findByText(/Parmak izi okuyucu bulunamadı/)).toBeInTheDocument();
  });

  it('can still be turned off after the reader is gone', async () => {
    unlocked([tab('a')]);
    b.helloStatus.mockResolvedValue({ supported: false, enabled: true });
    render(<HelloSetting />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Parmak iziyle aç' }));
    expect(b.helloDisable).toHaveBeenCalled();
  });

  it('keeps the password usable while the reader waits, and drops its late answer', async () => {
    b.helloStatus.mockResolvedValue({ supported: true, enabled: true });
    let refuse = (_: unknown) => {};
    b.helloUnlock.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    b.vaultUnlock.mockResolvedValue(makeVault());
    useUI.setState({ phase: 'locked' });
    render(<UnlockScreen />);
    await userEvent.click(await screen.findByRole('button', { name: 'Parmak iziyle aç' }));
    expect(screen.getByRole('status')).toHaveTextContent('Parmak izinizi okuyucuya dokundurun');

    await userEvent.type(screen.getByLabelText('Ana parola'), 'gizli parola');
    await userEvent.click(screen.getByRole('button', { name: 'Kasayı aç' }));
    await waitFor(() => expect(ui().phase).toBe('unlocked'));
    refuse({ code: 'hello_refused', message: '' });
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(ui().error).toBeNull();
  });

  it('offers it on the lock screen only when it was turned on', async () => {
    const first = render(<UnlockScreen />);
    await waitFor(() => expect(b.helloStatus).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Parmak iziyle aç' })).toBeNull();
    first.unmount();

    b.helloStatus.mockResolvedValue({ supported: true, enabled: true });
    b.helloUnlock.mockResolvedValue(makeVault());
    render(<UnlockScreen />);
    await userEvent.click(await screen.findByRole('button', { name: 'Parmak iziyle aç' }));
    await waitFor(() => expect(ui().phase).toBe('unlocked'));
  });
});

describe('accounts on this site', () => {
  it('notices an earlier sign-in page in the history', () => {
    const history = [
      { url: 'https://a.example/haber/giriste-yeni-donem', title: '', last_visit_ms: 3, visits: 1 },
      { url: 'https://a.example/uye/giris', title: '', last_visit_ms: 2, visits: 1 },
    ];
    expect(pastSignIn('https://a.example/', history)).toBe(2);
    expect(pastSignIn('https://b.example/', history)).toBeNull();
    expect(pastSignIn('https://a.example/', history.slice(0, 1))).toBeNull();
  });

  it('fills the one saved account from the toolbar when pressed', async () => {
    unlocked([tab('a')]);
    b.passwordsForUrl.mockResolvedValue([login]);
    b.passwordsFill.mockResolvedValue('ok');
    render(<TopBar />);
    await userEvent.click(await screen.findByRole('button', { name: /^Kayıtlı hesapla doldur:/ }));
    expect(b.passwordsFill).toHaveBeenCalledWith('a', login.id);
    expect(ui().panel).toBeNull();
  });

  it('fills the code, a made-up identity, and opens the closing page', async () => {
    unlocked([tab('a')]);
    b.passwordsForUrl.mockResolvedValue([login]);
    b.passwordsList.mockResolvedValue([login]);
    b.accountClosingPage.mockResolvedValue('https://a.example/hesabi-kapat');
    render(<PasswordsDrawer />);

    await userEvent.click(await screen.findByRole('button', { name: 'Sahte kimlikle doldur' }));
    expect(b.personaFill).toHaveBeenCalledWith('a');
    await waitFor(() => expect(ui().toast).toContain('3 alan'));

    await userEvent.click(screen.getByRole('button', { name: 'Doğrulama kodunu doldur: deniz' }));
    expect(b.passwordsFillCode).toHaveBeenCalledWith('a', 'p1');

    await userEvent.click(screen.getByRole('button', { name: 'Hesabı kapatma veya iptal sayfasını aç' }));
    expect(ui().tabs.some((t) => t.url === 'https://a.example/hesabi-kapat')).toBe(true);
  });
});

describe('download shelf and recovery', () => {
  const item = { id: 4, pane: 'a', file_name: 'rapor.pdf', host: 'a.example', received: 10, total: 10, state: 'ready' as const };

  it('drags a finished file and hands it to the upload box', async () => {
    unlocked([tab('a')]);
    useUI.setState({ downloads: [item] });
    render(<DownloadsPage />);
    const row = screen.getByRole('listitem');
    expect(row).toHaveAttribute('draggable', 'true');
    fireEvent.dragStart(row);
    expect(b.shelfDrag).toHaveBeenCalledWith(4);
    await userEvent.click(screen.getByRole('button', { name: 'rapor.pdf dosyasını sayfaya yükle' }));
    expect(b.shelfUpload).toHaveBeenCalledWith('a', 4);
  });

  it('needs a long enough password for a recovery package', async () => {
    unlocked([tab('a')]);
    b.recoverySave.mockResolvedValue('E:\KUZGUN-kurtarma.kzr');
    render(<RecoverySetting />);
    const save = screen.getByRole('button', { name: 'Tek dosya olarak kaydet' });
    await userEvent.type(screen.getByLabelText(/Paket parolası/), 'kisa');
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Paket parolası/), ' ama artık uzun');
    await userEvent.click(save);
    expect(b.recoverySave).toHaveBeenCalledWith('kisa ama artık uzun');
    await waitFor(() => expect(ui().toast).toContain('KUZGUN-kurtarma.kzr'));
  });

  it('restores a vault on first run', async () => {
    b.recoveryPick.mockResolvedValue('E:\yedek.kuzgun-vault');
    b.recoveryRestore.mockResolvedValue(makeVault());
    render(<RestorePackage />);
    await userEvent.click(screen.getByRole('button', { name: 'Kurtarma paketinden geri yükle' }));
    await userEvent.type(await screen.findByLabelText('Paket parolası'), 'uzun bir parola');
    await userEvent.click(screen.getByRole('button', { name: 'Kasayı geri yükle' }));
    await waitFor(() => expect(ui().phase).toBe('unlocked'));
    expect(b.recoveryRestore).toHaveBeenCalledWith('E:\yedek.kuzgun-vault', 'uzun bir parola');
  });
});

describe('a vault rebuilt from a snapshot', () => {
  it('says so, with the moment of the snapshot', () => {
    useUI.setState({ vault: { ...makeVault(), restored_from: Date.UTC(2026, 11, 1, 12, 0) } });
    render(<StartPage tabId="t1" />);
    expect(screen.getByText(/2026 .* tarihli yedekten açıldı/)).toBeInTheDocument();
  });
});
