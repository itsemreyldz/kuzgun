// The password, device sync and extension panels, and the ways to open them.

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { CredentialMeta, ExtensionInfo, SyncEvent, SyncReport, Tab, VaultData } from '../lib/types';
import { TopBar } from './Chrome';
import { paletteItems } from './CommandPalette';
import ExtensionsDrawer from './ExtensionsDrawer';
import PasswordsDrawer from './PasswordsDrawer';
import SyncDrawer from './SyncDrawer';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
// The camera itself is covered by ScanQr.test: here it just hands over what it read.
vi.mock('./ScanQr', () => ({
  default: ({ onText }: { onText: (text: string) => void }) => (
    <>
      <button type="button" onClick={() => onText('kuzgun-sync://192.168.1.9:4000#SCANNED')}>okunan: eşleştirme</button>
      <button type="button" onClick={() => onText('https://example.com/')}>okunan: başka</button>
    </>
  ),
}));

const b = vi.mocked(bridge);
const s = () => useUI.getState();

const meta = (over: Partial<CredentialMeta> = {}): CredentialMeta => ({
  id: 'p1',
  title: 'Posta',
  url: 'https://posta.example/giris',
  origin: 'https://posta.example',
  username: 'ada',
  has_totp: false,
  has_notes: false,
  created_at: 1,
  updated_at: 1,
  ...over,
});

const report = (over: Partial<SyncReport> = {}): SyncReport => ({
  tabs: [],
  bookmarks_added: 0,
  bookmarks_updated: 0,
  bookmarks_removed: 0,
  passwords_added: 0,
  passwords_updated: 0,
  passwords_removed: 0,
  folders_changed: false,
  exceptions_changed: false,
  settings_changed: false,
  theme_changed: false,
  ...over,
});

const extension = (over: Partial<ExtensionInfo> = {}): ExtensionInfo => ({
  id: 'abc123',
  name: 'Not Alıcı',
  version: '1.2.0',
  description: 'Sayfaya not ekler',
  permissions: ['storage', 'scripting'],
  hosts: ['<all_urls>'],
  all_sites: true,
  popup: 'popup.html',
  options: null,
  enabled: true,
  engine_id: null,
  ...over,
});

function unlocked(tabs: Tab[] = [makeTab({ id: 'a', url: 'https://posta.example/giris' })], data: Partial<VaultData> = {}) {
  useUI.setState({ vault: makeVault(data), phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('opening the panels', () => {
  it('is possible from the toolbar, the menu and the palette', async () => {
    unlocked();
    const user = userEvent.setup();
    render(<TopBar />);
    await user.click(screen.getByRole('button', { name: 'Parolalar' }));
    expect(s().panel).toBe('passwords');
    for (const [path, panel] of [
      [['Araçlar', 'Cihaz Eşitleme'], 'sync'],
      [['Eklentiler'], 'extensions'],
    ] as const) {
      await user.click(screen.getByRole('button', { name: 'Diğer araçlar' }));
      for (const item of path) await user.click(screen.getByRole('menuitem', { name: item }));
      expect(s().panel).toBe(panel);
    }
    const titles = paletteItems().map((i) => i.title);
    expect(titles).toEqual(expect.arrayContaining(['Parolalar', 'Cihaz Eşitleme', 'Eklentiler']));
  });
});

describe('passwords', () => {
  beforeEach(() => {
    b.passwordsList.mockResolvedValue([meta(), meta({ id: 'p2', title: 'Banka', username: 'ada.b', origin: 'https://banka.example', has_totp: true })]);
    b.passwordsForUrl.mockResolvedValue([meta()]);
  });

  const list = () => screen.findByRole('list', { name: 'Kayıtlı parolalar' });

  it('searches the vault and copies without showing the password', async () => {
    unlocked();
    const user = userEvent.setup();
    b.passwordsCopy.mockResolvedValue({ clears_in: 30, valid_for: null });
    render(<PasswordsDrawer />);
    expect(within(await list()).getAllByRole('listitem')).toHaveLength(2);
    await user.type(screen.getByRole('searchbox', { name: 'Parolalarda ara' }), 'ban');
    await waitFor(() => expect(b.passwordsList).toHaveBeenLastCalledWith('ban'));

    await user.click(within(await list()).getByRole('button', { name: 'Parolayı kopyala: Posta' }));
    expect(b.passwordsCopy).toHaveBeenCalledWith('p1', 'password');
    expect(s().toast).toContain('30 sn');
    await user.click(within(await list()).getByRole('button', { name: 'Kullanıcı adını kopyala: Posta' }));
    expect(b.passwordsCopy).toHaveBeenLastCalledWith('p1', 'username');
    expect(b.passwordsReveal).not.toHaveBeenCalled();
  });

  it('copies a one-time code only for entries that have one', async () => {
    unlocked();
    const user = userEvent.setup();
    b.passwordsCopy.mockResolvedValue({ clears_in: 30, valid_for: 12 });
    render(<PasswordsDrawer />);
    const rows = within(await list()).getAllByRole('listitem');
    expect(within(rows[0]!).queryByRole('button', { name: /Doğrulama kodunu kopyala/ })).toBeNull();
    await user.click(within(rows[1]!).getByRole('button', { name: 'Doğrulama kodunu kopyala: Banka' }));
    expect(b.passwordsCopy).toHaveBeenCalledWith('p2', 'totp');
    expect(s().toast).toContain('12 sn');
  });

  it('adds an entry with a generated password', async () => {
    unlocked();
    const user = userEvent.setup();
    b.passwordsGenerate.mockResolvedValue('Xk7#-uretilmis');
    b.passwordsAdd.mockResolvedValue('p3');
    render(<PasswordsDrawer />);
    await user.click(screen.getByRole('button', { name: 'Yeni kayıt' }));
    // The open page is proposed as the address.
    expect(screen.getByRole('textbox', { name: 'Adres' })).toHaveValue('https://posta.example');
    await user.type(screen.getByRole('textbox', { name: 'Ad' }), 'Yeni');
    await user.type(screen.getByRole('textbox', { name: 'Kullanıcı adı' }), 'ada');
    await user.click(screen.getByRole('button', { name: 'Güçlü parola üret' }));
    await waitFor(() => expect(screen.getByLabelText('Parola')).toHaveValue('Xk7#-uretilmis'));
    expect(b.passwordsGenerate).toHaveBeenCalledWith({
      length: 20,
      lowercase: true,
      uppercase: true,
      digits: true,
      symbols: true,
      exclude_ambiguous: true,
    });
    await user.click(screen.getByRole('checkbox', { name: 'Semboller' }));
    await waitFor(() => expect(b.passwordsGenerate).toHaveBeenLastCalledWith(expect.objectContaining({ symbols: false })));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(b.passwordsAdd).toHaveBeenCalledWith({
      title: 'Yeni',
      url: 'https://posta.example',
      username: 'ada',
      password: 'Xk7#-uretilmis',
      totp_secret: null,
      notes: '',
    });
  });

  it('edits an entry after fetching its secrets, and explains a refusal', async () => {
    unlocked();
    const user = userEvent.setup();
    b.passwordsReveal.mockResolvedValue({ password: 'eski', totp_secret: null, notes: 'not' });
    b.passwordsUpdate.mockRejectedValueOnce({ code: 'invalid_input', message: 'bad' }).mockResolvedValue(undefined);
    render(<PasswordsDrawer />);
    await user.click(within(await list()).getByRole('button', { name: 'Düzenle: Posta' }));
    const password = await screen.findByLabelText('Parola');
    expect(password).toHaveValue('eski');
    expect(password).toHaveAttribute('type', 'password');
    await user.clear(password);
    await user.type(password, 'yeni');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Kayıt geçersiz');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(b.passwordsUpdate).toHaveBeenLastCalledWith('p1', expect.objectContaining({ password: 'yeni', notes: 'not' }));
    expect(await list()).toBeInTheDocument();
  });

  it('deletes only after a second press', async () => {
    unlocked();
    const user = userEvent.setup();
    b.passwordsRemove.mockResolvedValue(undefined);
    render(<PasswordsDrawer />);
    await user.click(within(await list()).getByRole('button', { name: 'Sil: Posta' }));
    expect(b.passwordsRemove).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Silmeyi onayla: Posta' }));
    expect(b.passwordsRemove).toHaveBeenCalledWith('p1');
  });

  it('fills the open page when asked and gets out of the way', async () => {
    unlocked();
    s().setPanel('passwords');
    const user = userEvent.setup();
    b.passwordsFill.mockResolvedValue('ok');
    render(<PasswordsDrawer />);
    await user.click(await screen.findByRole('button', { name: 'Doldur: ada' }));
    expect(b.passwordsForUrl).toHaveBeenCalledWith('https://posta.example/giris');
    expect(b.passwordsFill).toHaveBeenCalledWith('a', 'p1');
    expect(s().panel).toBeNull();
  });

  it('offers to save what was typed and stores it only on a yes', async () => {
    unlocked();
    const user = userEvent.setup();
    b.passwordsCapture.mockResolvedValue({ origin: 'https://posta.example', username: 'yeni@kisi', updates: null });
    b.passwordsCaptureSave.mockResolvedValue(undefined);
    b.passwordsCaptureDiscard.mockResolvedValue(undefined);
    render(<PasswordsDrawer />);
    await user.click(await screen.findByRole('button', { name: 'Bu sayfadaki girişi kaydet' }));
    expect(await screen.findByText(/yeni@kisi/)).toBeInTheDocument();
    expect(b.passwordsCaptureSave).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(b.passwordsCaptureDiscard).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Bu sayfadaki girişi kaydet' }));
    await user.click(await screen.findByRole('button', { name: 'Kasaya kaydet' }));
    expect(b.passwordsCaptureSave).toHaveBeenCalledTimes(1);
  });

  it('has nothing to fill on the start page', async () => {
    unlocked([makeTab({ id: 'a' })]);
    render(<PasswordsDrawer />);
    await list();
    expect(screen.queryByRole('button', { name: 'Bu sayfadaki girişi kaydet' })).toBeNull();
    expect(b.passwordsForUrl).not.toHaveBeenCalled();
  });
});

describe('device sync', () => {
  let hear: (e: SyncEvent) => void = () => {};
  beforeEach(() => {
    b.onSync.mockImplementation(async (cb) => {
      hear = cb;
      return () => {};
    });
    b.syncHostStop.mockResolvedValue(undefined);
    b.syncHostStart.mockResolvedValue({
      name: 'KUZGUN-7F3A',
      address: '192.168.1.20:50123',
      code: 'ABCDE-FGHJK-MNPQR-STVWX',
      link: 'kuzgun-sync://192.168.1.20:50123#ABCDE-FGHJK-MNPQR-STVWX',
      qr: { size: 1, rows: ['1'] },
      expires_in: 300,
    });
  });

  it('shows a one-time code and closes the door with the panel', async () => {
    unlocked();
    const user = userEvent.setup();
    const panel = render(<SyncDrawer />);
    await user.click(screen.getByRole('button', { name: 'Eşleştirme kodu oluştur' }));
    expect(await screen.findByText('ABCDE-FGHJK-MNPQR-STVWX')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Eşleştirme QR kodu' })).toBeInTheDocument();
    expect(screen.getByText('192.168.1.20:50123')).toBeInTheDocument();
    panel.unmount();
    expect(b.syncHostStop).toHaveBeenCalled();
  });

  it('refreshes the vault when the other device has finished', async () => {
    unlocked();
    const user = userEvent.setup();
    b.vaultSnapshot.mockResolvedValue(makeVault({ folders: ['Gelen'] }));
    render(<SyncDrawer />);
    await user.click(screen.getByRole('button', { name: 'Eşleştirme kodu oluştur' }));
    await screen.findByText('ABCDE-FGHJK-MNPQR-STVWX');
    await act(async () => hear({ state: 'done', report: report({ passwords_added: 2 }) }));
    expect(await screen.findByRole('status')).toHaveTextContent('2 parola eklendi');
    expect(s().vault?.data.folders).toEqual(['Gelen']);
    expect(screen.queryByText('ABCDE-FGHJK-MNPQR-STVWX')).toBeNull();
  });

  it('says why the pairing window closed', async () => {
    unlocked();
    render(<SyncDrawer />);
    await act(async () => hear({ state: 'expired', report: null }));
    expect(await screen.findByRole('alert')).toHaveTextContent('süresi doldu');
  });

  it('picks a nearby device and brings its open pages along unloaded', async () => {
    unlocked();
    const user = userEvent.setup();
    b.syncDiscover.mockResolvedValue([{ name: 'KUZGUN-7F3A', address: '192.168.1.20:50123' }]);
    b.syncConnect.mockResolvedValue({ report: report({ tabs: [{ url: 'https://oteki.example/', title: 'Öteki' }] }), view: makeVault() });
    render(<SyncDrawer />);
    await user.click(screen.getByRole('button', { name: 'Yakındaki cihazları bul' }));
    await user.click(await screen.findByRole('button', { name: 'Seç' }));
    await user.type(screen.getByRole('textbox', { name: /Kod/ }), 'ABCDE');
    await user.click(screen.getByRole('button', { name: 'Bağlan ve eşitle' }));
    expect(b.syncConnect).toHaveBeenCalledWith('192.168.1.20:50123', 'ABCDE');
    expect(await screen.findByRole('status')).toHaveTextContent('1 açık sekme alındı');
    expect(s().tabs.some((t) => t.url === 'https://oteki.example/' && t.asleep)).toBe(true);
  });

  it('connects to another device and reports what changed', async () => {
    unlocked();
    const user = userEvent.setup();
    b.syncConnect
      .mockRejectedValueOnce({ code: 'sync_refused', message: 'x' })
      .mockResolvedValue({ report: report({ bookmarks_added: 3, theme_changed: true }), view: makeVault({ folders: ['F'] }) });
    render(<SyncDrawer />);
    await user.type(screen.getByRole('textbox', { name: 'Bağlantı veya adres' }), 'kuzgun-sync://192.168.1.9:4000#CODE');
    await user.click(screen.getByRole('button', { name: 'Bağlan ve eşitle' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Diğer cihaz kodu kabul etmedi');
    await user.click(screen.getByRole('button', { name: 'Bağlan ve eşitle' }));
    expect(b.syncConnect).toHaveBeenLastCalledWith('kuzgun-sync://192.168.1.9:4000#CODE', '');
    expect(await screen.findByRole('status')).toHaveTextContent('3 yer imi eklendi');
    expect(screen.getByRole('status')).toHaveTextContent('tema güncellendi');
    expect(s().vault?.data.folders).toEqual(['F']);
  });

  it('connects with the QR code read by the camera, without typing anything', async () => {
    unlocked();
    const user = userEvent.setup();
    b.syncConnect.mockResolvedValue({ report: report({ bookmarks_added: 1 }), view: makeVault({ folders: ['Q'] }) });
    render(<SyncDrawer />);
    await user.click(screen.getByRole('button', { name: 'QR kodu okut' }));
    await user.click(await screen.findByRole('button', { name: 'okunan: eşleştirme' }));
    expect(b.syncConnect).toHaveBeenCalledExactlyOnceWith('kuzgun-sync://192.168.1.9:4000#SCANNED', '');
    expect(await screen.findByRole('status')).toHaveTextContent('1 yer imi eklendi');
    expect(screen.queryByRole('button', { name: 'okunan: eşleştirme' })).toBeNull(); // the camera is closed
  });

  it('does not connect to a QR code that is not a pairing link', async () => {
    unlocked();
    const user = userEvent.setup();
    render(<SyncDrawer />);
    await user.click(screen.getByRole('button', { name: 'QR kodu okut' }));
    await user.click(await screen.findByRole('button', { name: 'okunan: başka' }));
    expect(b.syncConnect).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('KUZGUN eşleştirme kodu değil');
  });

  it('exports a package and imports one with its code', async () => {
    unlocked();
    const user = userEvent.setup();
    b.syncExport.mockResolvedValue({ path: 'C:\\yedek\\kuzgun.kuzgun-sync', code: 'KODAA-KODBB-KODCC-KODDD' });
    b.syncPickPackage.mockResolvedValue('C:\\gelen\\kuzgun.kuzgun-sync');
    b.syncImport
      .mockRejectedValueOnce({ code: 'wrong_code', message: 'x' })
      .mockResolvedValue({ report: report(), view: makeVault() });
    render(<SyncDrawer />);
    await user.click(screen.getByRole('checkbox', { name: 'Yalnız son dışa aktarımdan sonrakiler' }));
    await user.click(screen.getByRole('button', { name: 'Paketi dışa aktar' }));
    expect(b.syncExport).toHaveBeenCalledWith(true);
    expect(await screen.findByText('KODAA-KODBB-KODCC-KODDD')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Paket seç' }));
    await user.type(await screen.findByRole('textbox', { name: 'Paketin kodu' }), 'abc');
    await user.click(screen.getByRole('button', { name: 'İçe aktar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Kod bu paketi açmıyor');
    await user.click(screen.getByRole('button', { name: 'İçe aktar' }));
    expect(b.syncImport).toHaveBeenLastCalledWith('C:\\gelen\\kuzgun.kuzgun-sync', 'abc');
    expect(await screen.findByRole('status')).toHaveTextContent('Her şey zaten eşit');
  });
});

describe('extensions', () => {
  const on = () => unlocked(undefined, { settings: { ...makeVault().data.settings, extensions_enabled: true } });

  it('is off until switched on, and asks for the restart it needs', async () => {
    unlocked();
    const user = userEvent.setup();
    b.extensionsList.mockResolvedValue({ running: false, items: [] });
    b.updateSettings.mockImplementation(async (settings) => makeVault({ settings }));
    render(<ExtensionsDrawer />);
    expect(screen.getByRole('button', { name: 'Klasörden yükle' })).toBeDisabled();
    await user.click(screen.getByRole('switch', { name: 'Eklenti desteği' }));
    expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ extensions_enabled: true }));
    await user.click(await screen.findByRole('button', { name: 'Şimdi yeniden başlat' }));
    expect(b.appRelaunch).toHaveBeenCalled();
  });

  it('shows what an extension asks for before installing it', async () => {
    on();
    const user = userEvent.setup();
    b.extensionsList.mockResolvedValue({ running: true, items: [] });
    b.extensionsPick.mockResolvedValue(extension());
    b.extensionsDiscard.mockResolvedValue(undefined);
    b.extensionsInstall.mockResolvedValue({ running: true, items: [extension()] });
    render(<ExtensionsDrawer />);
    await user.click(screen.getByRole('button', { name: 'Klasörden yükle' }));
    const review = await screen.findByRole('dialog', { name: /Not Alıcı/ });
    expect(review).toHaveTextContent('Ziyaret ettiğiniz her sayfayı');
    expect(review).toHaveTextContent('parolalar');
    expect(review).toHaveTextContent('storage');
    expect(review).toHaveTextContent('scripting');
    await user.click(within(review).getByRole('button', { name: 'Vazgeç' }));
    expect(b.extensionsDiscard).toHaveBeenCalled();
    expect(b.extensionsInstall).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Arşivden yükle' }));
    expect(b.extensionsPick).toHaveBeenLastCalledWith('archive');
    await user.click(await screen.findByRole('button', { name: 'Eklentiyi yükle' }));
    expect(b.extensionsInstall).toHaveBeenCalledWith('abc123');
    expect(await screen.findByRole('list', { name: 'Yüklü eklentiler' })).toHaveTextContent('Not Alıcı');
  });

  it('disables, opens and removes an installed extension', async () => {
    on();
    const user = userEvent.setup();
    b.extensionsList.mockResolvedValue({ running: true, items: [extension()] });
    b.extensionsSetEnabled.mockResolvedValue({ running: true, items: [extension({ enabled: false })] });
    b.extensionsOpen.mockResolvedValue(undefined);
    b.extensionsRemove.mockResolvedValue({ running: true, items: [] });
    render(<ExtensionsDrawer />);
    await user.click(await screen.findByRole('button', { name: 'Aç: Not Alıcı' }));
    expect(b.extensionsOpen).toHaveBeenCalledWith('abc123', 'popup');
    await user.click(screen.getByRole('switch', { name: 'Not Alıcı' }));
    expect(b.extensionsSetEnabled).toHaveBeenCalledWith('abc123', false);
    expect(await screen.findByRole('button', { name: 'Aç: Not Alıcı' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Kaldır: Not Alıcı' }));
    await user.click(screen.getByRole('button', { name: 'Kaldırmayı onayla: Not Alıcı' }));
    expect(b.extensionsRemove).toHaveBeenCalledWith('abc123');
  });
});
